"""The assistant: Claude with tool calling, answering only from tool results.

One turn = the driver's question -> Claude calls tools -> a JSON answer ->
guardrail checks (grounded numbers, confidence, driving-mode length, valid action).
If a check fails, Claude gets one chance to fix it; if numbers are still ungrounded,
the app says "I don't have reliable data on that" instead.
"""
from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import anthropic
from dotenv import load_dotenv

from . import grounding as G
from . import tools as T
from .prompts import ANSWER_SCHEMA, TOOL_SCHEMAS, system_prompt

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

MODEL = os.environ.get("SHIFT_MODEL", "claude-sonnet-5-5")
# Eval comparison (evals/README section in the main README): Sonnet 5.5 at "low" effort sometimes
# loops on repeated tool calls; "high" passed every case at the same p50 latency.
EFFORT = os.environ.get("SHIFT_EFFORT", "high")
MAX_TOOL_ROUNDS = 6
NO_DATA = "I don't have reliable data on that."
REFUSAL = "I can't help with that here. Please contact driver support."


class AssistantError(RuntimeError):
    pass


@dataclass
class Context:
    now: datetime
    driver_id: str = T.DEFAULT_DRIVER
    moving: bool = False
    screen: str = "map"             # map | trip
    current_zone_id: int | None = None
    current_zone: str | None = None
    # Earlier (question, answer) pairs, oldest first, so follow-ups like "how far is it?" work.
    history: list[tuple[str, str]] = field(default_factory=list)

    @property
    def weekday(self) -> str:
        return T.WEEKDAYS[self.now.weekday()]

    @property
    def stats_slot(self) -> tuple[str, int]:
        """The hour "next hour" refers to: this hour until :30, then the next one."""
        t = self.now if self.now.minute < 30 else self.now + timedelta(hours=1)
        return T.WEEKDAYS[t.weekday()], t.hour

    def as_message(self) -> str:
        wd, h = self.stats_slot
        zone = f"{self.current_zone_id} ({self.current_zone})" if self.current_zone_id else "unknown"
        return (
            "Context for this question (from the app, not the driver):\n"
            f"- now: {self.now:%Y-%m-%d %H:%M} ({self.weekday} {self.now:%-I:%M %p})\n"
            f"- stats weekday/hour for 'next hour' and 'right now': {wd}, hour {h} ({T.hour_label(h)})\n"
            f"- driver_id: {self.driver_id}\n"
            f"- current_zone_id: {zone}\n"
            f"- moving: {str(self.moving).lower()}\n"
            f"- screen: {self.screen}"
        ) + self._history()

    def _history(self) -> str:
        if not self.history:
            return ""
        lines = "\n".join(f"  Q: {q}\n  A: {a}" for q, a in self.history[-3:])
        return ("\n- earlier in this conversation (use it only to understand what the driver refers to; "
                "numbers in these earlier answers are not evidence, so call tools again for any number):\n" + lines)


def build_context(now: datetime | str | None, driver_id: str = T.DEFAULT_DRIVER,
                  moving: bool = False, screen: str = "map",
                  history: list[tuple[str, str]] | None = None) -> Context:
    now = T.parse_now(now)
    s = T.shift_summary(driver_id, now)
    return Context(now=now, driver_id=driver_id, moving=moving, screen=screen,
                   current_zone_id=s.get("current_zone_id"), current_zone=s.get("current_zone"),
                   history=list(history or []))


def run_tool(name: str, args: dict, ctx: Context) -> dict:
    """Dispatch a tool call. The clock and driver come from the app, never from the model."""
    if name == "busiest_zones":
        return T.busiest_zones(args["weekday"], args["hour"], args.get("near_zone_id"),
                               min(max(int(args.get("limit", 3)), 1), 10), as_of=ctx.now)
    if name == "compare_zones":
        return T.compare_zones(args["zone_a"], args["zone_b"], args["weekday"], args["hour"], as_of=ctx.now)
    if name == "upcoming_events":
        return T.upcoming_events(ctx.now, args.get("within_minutes", 30), args.get("near_zone_id"))
    if name == "explain_trip_pay":
        return T.explain_trip_pay(ctx.driver_id, args.get("trip_index", -1), ctx.now)
    if name == "shift_summary":
        return T.shift_summary(ctx.driver_id, ctx.now)
    raise ValueError(f"unknown tool {name}")


@dataclass
class TurnResult:
    question: str
    answer: str
    confidence: str
    source: str | None
    action: dict | None
    out_of_scope: bool
    grounded: bool
    tool_calls: list[dict] = field(default_factory=list)
    problems_first_try: list[str] = field(default_factory=list)
    problems_final: list[str] = field(default_factory=list)
    retried: bool = False
    fell_back: bool = False
    forced_final_answer: bool = False   # hit the tool-round cap; answered with tools off
    model: str = MODEL
    latency_ms: int = 0
    usage: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return json.loads(G.dumps(self.__dict__))


def max_sentences(moving: bool, screen: str = "map") -> int:
    if moving:
        return 2
    return 3 if screen == "trip" else 4


def check_answer(parsed: dict, tool_outputs: list[dict], moving: bool, screen: str = "map") -> list[str]:
    """Return human-readable problems; empty list = passes every guardrail."""
    problems: list[str] = []
    text = parsed.get("answer", "")
    if not moving:
        n, limit = G.sentence_count(text), max_sentences(False, screen)
        if n > limit:
            problems.append(f"on this screen answers may have at most {limit} sentences; you wrote {n}")
    bad = G.ungrounded_numbers(text, tool_outputs)
    if bad:
        problems.append(f"ungrounded numbers {bad}: they are not in this turn's tool results")
    if moving:
        n = G.sentence_count(text)
        if n > 2:
            problems.append(f"driving mode allows at most 2 sentences; you wrote {n}")
        w = G.word_count(text)
        if w > G.MOVING_MAX_WORDS:
            problems.append(f"driving mode allows at most {G.MOVING_MAX_WORDS} words; you wrote {w}")
        if G.has_list(text) or "\n" in text.strip():
            problems.append("driving mode: no lists or line breaks")
    conf = parsed.get("confidence")
    present = G.confidences_in(tool_outputs)
    if conf in {"High", "Medium", "Low"} and present and conf not in present:
        problems.append(f"confidence {conf} does not match any tool result (tools reported {sorted(present)})")
    if conf == "Low" and not G.says_low_confidence(text):
        problems.append('confidence is Low, so the answer must say "Low confidence"')
    if not tool_outputs and not parsed.get("out_of_scope") and conf != "None":
        problems.append("you answered without calling a tool; call one, or say you don't have data")
    action = parsed.get("action")
    if action and action.get("zone_id") not in G.zone_ids_in(tool_outputs):
        problems.append(f"action zone_id {action.get('zone_id')} was not in this turn's tool results")
    return problems


class Assistant:
    def __init__(self, client: anthropic.Anthropic | None = None, model: str = MODEL, effort: str = EFFORT):
        self.client = client or anthropic.Anthropic()
        self.model = model
        self.effort = effort
        self.system = [{"type": "text", "text": system_prompt(), "cache_control": {"type": "ephemeral"}}]

    def _call(self, messages: list[dict], final: bool = False) -> Any:
        try:
            return self.client.beta.messages.create(
                model=self.model,
                max_tokens=16000,
                system=self.system,
                tools=TOOL_SCHEMAS,
                # After MAX_TOOL_ROUNDS, tools are switched off so the model must answer
                # from what it already gathered.
                tool_choice={"type": "none"} if final else {"type": "auto"},
                messages=messages,
                output_config={"effort": self.effort, "format": {"type": "json_schema", "schema": ANSWER_SCHEMA}},
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
            )
        except anthropic.AuthenticationError as e:
            raise AssistantError("Anthropic API key missing or invalid (set ANTHROPIC_API_KEY in .env)") from e
        except anthropic.RateLimitError as e:
            raise AssistantError("Rate limited by the Anthropic API; try again shortly") from e
        except anthropic.APIStatusError as e:
            raise AssistantError(f"Anthropic API error {e.status_code}: {e.message}") from e
        except anthropic.APIConnectionError as e:
            raise AssistantError("Could not reach the Anthropic API") from e
        except TypeError as e:
            # The SDK raises TypeError at request time when no credentials are configured.
            if "authentication" in str(e).lower():
                raise AssistantError("No Anthropic credentials: set ANTHROPIC_API_KEY in .env") from e
            raise

    def _loop(self, messages: list[dict], ctx: Context, calls: list[dict], usage: dict, meta: dict) -> dict:
        """Run tool rounds until Claude returns its JSON answer."""
        seen: set[tuple[str, str]] = {(c["name"], json.dumps(c["input"], sort_keys=True)) for c in calls}
        for i in range(MAX_TOOL_ROUNDS + 1):
            final = i == MAX_TOOL_ROUNDS
            if final:
                meta["forced_final_answer"] = True
            resp = self._call(messages, final=final)
            for k in ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"):
                usage[k] = usage.get(k, 0) + (getattr(resp.usage, k, 0) or 0)
            messages.append({"role": "assistant", "content": resp.content})
            if resp.stop_reason == "refusal":
                return {"answer": REFUSAL, "confidence": "None", "out_of_scope": True, "action": None}
            if resp.stop_reason == "tool_use" and not final:
                results = []
                for b in resp.content:
                    if b.type != "tool_use":
                        continue
                    key = (b.name, json.dumps(dict(b.input), sort_keys=True))
                    if key in seen:
                        # Loop guard: same call, same inputs. Don't re-run; tell the model to answer.
                        results.append({"type": "tool_result", "tool_use_id": b.id, "content":
                                        "You already have this exact result earlier in the conversation. "
                                        "Do not call it again: answer the driver now in the JSON format."})
                        continue
                    seen.add(key)
                    try:
                        out = run_tool(b.name, dict(b.input), ctx)
                        calls.append({"name": b.name, "input": dict(b.input), "output": json.loads(G.dumps(out))})
                        results.append({"type": "tool_result", "tool_use_id": b.id, "content": G.dumps(out)})
                    except (ValueError, TypeError, KeyError) as e:
                        calls.append({"name": b.name, "input": dict(b.input), "error": str(e)})
                        results.append({"type": "tool_result", "tool_use_id": b.id,
                                        "content": f"error: {e}", "is_error": True})
                messages.append({"role": "user", "content": results})
                continue
            text = "".join(b.text for b in resp.content if b.type == "text").strip()
            try:
                return json.loads(text)
            except json.JSONDecodeError:
                return {"answer": text or NO_DATA, "confidence": "None", "out_of_scope": False, "action": None}
        return {"answer": NO_DATA, "confidence": "None", "out_of_scope": False, "action": None}

    def ask(self, question: str, ctx: Context) -> TurnResult:
        t0 = time.monotonic()
        calls: list[dict] = []
        usage: dict = {}
        messages: list[dict] = [
            {"role": "user", "content": question},
            {"role": "system", "content": ctx.as_message()},
        ]
        meta: dict = {}
        parsed = self._loop(messages, ctx, calls, usage, meta)
        outputs = [c["output"] for c in calls if "output" in c]
        first = check_answer(parsed, outputs, ctx.moving, ctx.screen)
        problems, retried, fell_back = first, False, False
        if first:
            retried = True
            # A system message may only follow a user turn, so the feedback goes in as a
            # user turn that is clearly marked as coming from the app.
            messages.append({"role": "user", "content":
                             "[App check, not the driver] Your answer failed these checks: " + "; ".join(first) +
                             ". Fix it and answer the driver's question again in the same JSON format. "
                             "You may call tools again."})
            parsed = self._loop(messages, ctx, calls, usage, meta)
            outputs = [c["output"] for c in calls if "output" in c]
            problems = check_answer(parsed, outputs, ctx.moving, ctx.screen)
            if any(p.startswith("ungrounded") for p in problems):
                parsed = {"answer": NO_DATA, "confidence": "None", "out_of_scope": False, "action": None}
                fell_back = True
        sources = [c["output"].get("source") for c in calls if "output" in c and c["output"].get("source")]
        parts = [p.strip() for src in sources for p in src.split(" · ")]
        # "past trip records: past Friday trips, 9–10 PM" makes a bare "past trip records" redundant.
        parts = [p for p in parts if not any(q != p and q.startswith(p) for q in parts)]
        source = " · ".join(dict.fromkeys(parts)) or None
        return TurnResult(
            question=question,
            answer=parsed.get("answer", NO_DATA),
            confidence=parsed.get("confidence", "None"),
            source=source if parsed.get("confidence") != "None" else None,
            action=parsed.get("action"),
            out_of_scope=bool(parsed.get("out_of_scope")),
            grounded=not G.ungrounded_numbers(parsed.get("answer", ""), outputs),
            tool_calls=calls,
            problems_first_try=first,
            problems_final=problems if not fell_back else [],
            retried=retried,
            fell_back=fell_back,
            forced_final_answer=bool(meta.get("forced_final_answer")),
            model=self.model,
            latency_ms=round((time.monotonic() - t0) * 1000),
            usage=usage,
        )


_assistant: Assistant | None = None


def get_assistant() -> Assistant:
    global _assistant
    if _assistant is None:
        _assistant = Assistant()
    return _assistant
