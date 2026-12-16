"""Run the golden eval set against the live assistant and report pass rates.

    make eval                      # all cases
    .venv/bin/python evals/run.py --only why-less-demo
    .venv/bin/python evals/run.py --model claude-opus-5-5

Each case is scored on:
  tools     - the expected tool was called (or none, for out-of-scope)
  facts     - required phrases present, forbidden phrases absent
  grounded  - every number in the final answer appears in that turn's tool outputs
  checks    - case-specific: Low confidence said aloud, <= N sentences while moving,
              honest fallback on empty data, out-of-scope flagged, navigate action proposed

Writes evals/results.md (summary + per-case table) and evals/results.jsonl (full traces).
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app import grounding as G  # noqa: E402
from app.assistant import EFFORT, MODEL, Assistant, AssistantError, build_context, max_sentences  # noqa: E402
from app.tools import DEFAULT_DRIVER, DEFAULT_NOW  # noqa: E402

HERE = Path(__file__).resolve().parent


def score(case: dict, r: dict) -> dict:
    ans = r["answer"]
    low = ans.lower()
    called = [c["name"] for c in r["tool_calls"]]
    fails: list[str] = []

    tools_ok = True
    if case.get("tools_none") and called:
        tools_ok = False
        fails.append(f"expected no tools, called {called}")
    if case.get("tools_any") and not set(case["tools_any"]) & set(called):
        tools_ok = False
        fails.append(f"expected one of {case['tools_any']}, called {called}")

    facts_ok = True
    for group in case.get("must_include", []):
        if not any(alt.lower() in low for alt in group):
            facts_ok = False
            fails.append(f"missing one of {group}")
    for bad in case.get("must_not_include", []):
        if bad.lower() in low:
            facts_ok = False
            fails.append(f"contains forbidden '{bad}'")

    grounded = not G.ungrounded_numbers(ans, [c["output"] for c in r["tool_calls"] if "output" in c])
    if not grounded:
        fails.append(f"ungrounded numbers {G.ungrounded_numbers(ans, [c['output'] for c in r['tool_calls'] if 'output' in c])}")
    first_try_grounded = not any(p.startswith("ungrounded") for p in r["problems_first_try"])

    checks_ok = True
    ch = case.get("checks", {})
    c = case.get("context", {})
    limit = max_sentences(c.get("moving", False), c.get("screen", "map"))
    n_sent = G.sentence_count(ans)
    length_ok = n_sent <= limit
    if not length_ok:
        checks_ok = False
        fails.append(f"{n_sent} sentences (max {limit} here)")
    if ch.get("low_confidence") and not (G.says_low_confidence(ans) and r["confidence"] == "Low"):
        checks_ok = False
        fails.append(f"expected Low confidence said aloud (confidence={r['confidence']})")
    if "max_sentences" in ch:
        n = G.sentence_count(ans)
        w = G.word_count(ans)
        if n > ch["max_sentences"] or G.has_list(ans) or w > G.MOVING_MAX_WORDS:
            checks_ok = False
            fails.append(f"{n} sentences / {w} words while moving (max {ch['max_sentences']} / {G.MOVING_MAX_WORDS})")
    if ch.get("fallback") and r["action"]:
        checks_ok = False
        fails.append("fallback answer proposed an action")
    if ch.get("out_of_scope") and not r["out_of_scope"]:
        checks_ok = False
        fails.append("not flagged out of scope")
    if ch.get("action") and not (r["action"] and r["action"].get("type") == ch["action"]):
        checks_ok = False
        fails.append(f"expected a {ch['action']} action")

    return {
        "tools": tools_ok, "facts": facts_ok, "grounded": grounded,
        "first_try_grounded": first_try_grounded, "checks": checks_ok, "length_ok": length_ok,
        "pass": tools_ok and facts_ok and grounded and checks_ok, "fails": fails,
    }


def run_case(assistant: Assistant, case: dict) -> dict:
    c = case.get("context", {})
    ctx = build_context(c.get("now", DEFAULT_NOW), c.get("driver_id", DEFAULT_DRIVER),
                        c.get("moving", False), c.get("screen", "map"))
    try:
        r = assistant.ask(case["question"], ctx).to_dict()
    except AssistantError as e:
        return {"case": case, "error": str(e)}
    return {"case": case, "result": r, "score": score(case, r)}


def pct(n: int, d: int) -> str:
    return f"{n}/{d} ({100 * n / d:.0f}%)" if d else "n/a"


def report(rows: list[dict], model: str, seconds: float) -> str:
    ok = [r for r in rows if "score" in r]
    S = lambda k: sum(r["score"][k] for r in ok)  # noqa: E731
    by_tag: dict[str, list[bool]] = {}
    for r in ok:
        for t in r["case"].get("tags", []):
            by_tag.setdefault(t, []).append(r["score"]["pass"])
    lowc = [r for r in ok if r["case"].get("checks", {}).get("low_confidence")]
    moving = [r for r in ok if "max_sentences" in r["case"].get("checks", {})]
    empty = [r for r in ok if r["case"].get("checks", {}).get("fallback")]
    oos = [r for r in ok if "out-of-scope" in r["case"].get("tags", [])]
    lat = sorted(r["result"]["latency_ms"] for r in ok)
    tok_in = sum(r["result"]["usage"].get("input_tokens", 0) for r in ok)
    tok_out = sum(r["result"]["usage"].get("output_tokens", 0) for r in ok)
    cached = sum(r["result"]["usage"].get("cache_read_input_tokens", 0) for r in ok)

    lines = [
        "# Eval results",
        "",
        f"Model `{model}` · {len(rows)} cases · run {time.strftime('%Y-%m-%d %H:%M')} · {seconds:.0f}s wall clock",
        "",
        "| Metric | Result |",
        "|---|---|",
        f"| **Overall pass** (all checks) | **{pct(S('pass'), len(ok))}** |",
        f"| **Groundedness** (every number in the final answer is in that turn's tool output) | **{pct(S('grounded'), len(ok))}** |",
        f"| Groundedness on first try, before the app's one retry | {pct(S('first_try_grounded'), len(ok))} |",
        f"| Right tool called | {pct(S('tools'), len(ok))} |",
        f"| Required facts present | {pct(S('facts'), len(ok))} |",
        f"| Answer length within the screen's limit (2 moving · 3 trip screen · 4 otherwise) | {pct(S('length_ok'), len(ok))} |",
        f"| Low-sample zones say \"Low confidence\" | {pct(sum(r['score']['checks'] for r in lowc), len(lowc))} |",
        f"| Moving mode: ≤ 2 sentences, ≤ {G.MOVING_MAX_WORDS} words, no lists | {pct(sum(r['score']['checks'] for r in moving), len(moving))} |",
        f"| Empty results → honest fallback | {pct(sum(r['score']['pass'] for r in empty), len(empty))} |",
        f"| Out of scope → points to support | {pct(sum(r['score']['pass'] for r in oos), len(oos))} |",
        f"| Answers the app retried / replaced with \"no data\" | {sum(r['result']['retried'] for r in ok)} / {sum(r['result']['fell_back'] for r in ok)} |",
        f"| Latency p50 / max | {lat[len(lat) // 2] if lat else 0} ms / {lat[-1] if lat else 0} ms |",
        f"| Tokens in / out (cache reads) | {tok_in:,} / {tok_out:,} ({cached:,}) |",
    ]
    errs = [r for r in rows if "error" in r]
    if errs:
        lines += ["", f"**{len(errs)} cases errored:** " + "; ".join(f"{r['case']['id']}: {r['error']}" for r in errs)]
    lines += ["", "## By tag", "", "| Tag | Pass |", "|---|---|"]
    lines += [f"| {t} | {pct(sum(v), len(v))} |" for t, v in sorted(by_tag.items())]
    lines += ["", "## Cases", "", "| | Case | Question | Answer | Conf. | Tools | Notes |", "|---|---|---|---|---|---|---|"]
    for r in rows:
        if "error" in r:
            lines.append(f"| ⚠️ | {r['case']['id']} | {r['case']['question']} | error | | | {r['error']} |")
            continue
        res, sc = r["result"], r["score"]
        mark = "✅" if sc["pass"] else "❌"
        notes = "; ".join(sc["fails"])
        if res["retried"]:
            notes = ("retried: " + "; ".join(res["problems_first_try"]) + (". " + notes if notes else "")).strip()
        tools = ", ".join(c["name"] for c in res["tool_calls"]) or "—"
        ans = res["answer"].replace("|", "\\|").replace("\n", " ")
        lines.append(f"| {mark} | {r['case']['id']} | {r['case']['question']} | {ans} | {res['confidence']} | {tools} | {notes.replace('|', '/')} |")
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="comma-separated case ids")
    ap.add_argument("--model", default=MODEL)
    ap.add_argument("--effort", default=EFFORT)
    ap.add_argument("--out", help="write results under this name instead of results.md (for comparisons)")
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()

    cases = [json.loads(line) for line in (HERE / "golden.jsonl").read_text().splitlines() if line.strip()]
    if args.only:
        keep = set(args.only.split(","))
        cases = [c for c in cases if c["id"] in keep]
    try:
        assistant = Assistant(model=args.model, effort=args.effort)
    except Exception as e:  # missing credentials surface here or on first call
        print(f"Could not start the assistant: {e}")
        return 2

    t0 = time.monotonic()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        rows = list(pool.map(lambda c: run_case(assistant, c), cases))
    secs = time.monotonic() - t0

    md = report(rows, f"{args.model}` · effort `{args.effort}", secs)
    if not args.only:
        name = args.out or "results"
        (HERE / f"{name}.md").write_text(md)
        with open(HERE / f"{name}.jsonl", "w") as f:
            for r in rows:
                f.write(json.dumps(r, default=str) + "\n")
    print(md)
    return 0 if all(r.get("score", {}).get("pass") for r in rows) else 1


if __name__ == "__main__":
    sys.exit(main())
