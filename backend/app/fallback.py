"""Graceful degradation and demo reliability.

1. Rule-based answers: when the model is unavailable (outage, rate limit, no credit), the most
   common questions are still answered from the same tools with fixed templates. Every number
   is copied from a tool output, and the same grounding check runs on the result.
2. Replay cache: a model answer is saved by (question, demo clock, driver, mode, screen,
   history). The same question in the same situation replays it for free. The data is fixed,
   so the replay is exactly as grounded as the original. Turn off with SHIFT_CACHE=0.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from pathlib import Path

from . import grounding as G
from . import tools as T
from .assistant import NO_DATA, REFUSAL, Context, TurnResult, check_answer
from .proactive import _n, _times

# ---------------------------------------------------------------- rule-based answers

INTENTS: list[tuple[str, re.Pattern]] = [
    ("out_of_scope", re.compile(r"deactivat|dispute|appeal|accident|crash|police|injur|assault|harass|"
                                r"lawyer|legal|\bsue\b|medical|doctor|hospital|insurance", re.I)),
    ("trip", re.compile(r"\b(last|this|that|previous) (trip|ride|fare)\b|pa(id|y|ys) (me )?less|\bwhy\b.*\bless\b", re.I)),
    ("events", re.compile(r"\bevents?\b|concert|\bgames?\b|\bshow\b|lets? out|stadium|arena", re.I)),
    ("shift", re.compile(r"\bshift\b|earn|\bmade\b|so far|tonight|how am i doing|per hour|online", re.I)),
    ("busiest", re.compile(r"\bbusy|busiest|demand|where (should|to|can)|go next|hot ?spot|surge", re.I)),
]
CAPABILITIES = ("I can't reach the assistant right now. I can still tell you where it's busiest, "
                "events letting out, your shift so far, or your last trip.")


def intent_of(question: str) -> str | None:
    for name, rx in INTENTS:
        if rx.search(question):
            return name
    return None


def _short(zone: str) -> str:
    return zone.split("/")[0]


def _busiest(ctx: Context) -> tuple[dict, dict]:
    wd, h = ctx.stats_slot
    out = T.busiest_zones(wd, h, ctx.current_zone_id, limit=3, as_of=ctx.now)
    if not out["zones"]:
        return {"answer": NO_DATA, "confidence": "None", "action": None}, out
    top = out["zones"][0]
    first = f"{_short(top['zone'])} area."
    detail = f"On past {wd}s from {out['hour_label']} it averaged about {_n(top['avg_pickups'])} pickups an hour"
    if top.get("pickups_vs_current"):
        detail += f", {_times(top['pickups_vs_current'])} your zone"
    if top.get("est_drive_minutes") is not None:
        detail += f", {top['est_drive_minutes']} minutes away"
    text = f"{first} {detail}."
    if out["confidence"] == "Low":
        text += " Low confidence."
    return {"answer": text, "confidence": out["confidence"],
            "action": {"type": "navigate", "zone_id": top["zone_id"], "zone": top["zone"]}}, out


def _events(ctx: Context) -> tuple[dict, dict]:
    out = T.upcoming_events(ctx.now, 60, ctx.current_zone_id)
    evs = [e for e in out["events"] if e.get("avg_pickups_hour_after_past_events")]
    if not evs:
        return {"answer": "I don't see any events letting out in the next hour near you.",
                "confidence": "None", "action": None}, out
    e = max(evs, key=lambda x: x["avg_pickups_hour_after_past_events"])
    text = f"{e['venue']} lets out in about {e['minutes_until_end']} minutes"
    if e.get("est_drive_minutes") is not None:
        text += f", {e['est_drive_minutes']} minutes from you"
    text += (f". After past events there, pickups in the next hour averaged about "
             f"{_n(e['avg_pickups_hour_after_past_events'])}.")
    if e["confidence"] == "Low":
        text += " Low confidence."
    return {"answer": text, "confidence": e["confidence"],
            "action": {"type": "navigate", "zone_id": e["zone_id"], "zone": e["zone"]}}, out


def _shift(ctx: Context) -> tuple[dict, dict]:
    out = T.shift_summary(ctx.driver_id, ctx.now)
    if not out["trips"]:
        return {"answer": "I don't have any completed trips on record for this shift yet.",
                "confidence": "None", "action": None}, out
    text = f"You've made ${out['driver_pay']:.2f} on {out['trips']} trips in {out['online_time']} online"
    text += f", ${out['pay_per_online_hour']:.2f} per online hour." if out.get("pay_per_online_hour") else "."
    return {"answer": text, "confidence": "High", "action": None}, out


def _trip(ctx: Context) -> tuple[dict, dict]:
    out = T.explain_trip_pay(ctx.driver_id, -1, ctx.now)
    t, p = out.get("trip"), out.get("previous_trip")
    if not t:
        return {"answer": "There are no completed trips on this shift yet.", "confidence": "None", "action": None}, out
    text = f"Your last trip paid ${t['driver_pay']:.2f} for {t['minutes']} minutes and {t['miles']} miles."
    if p:
        text += (f" The trip before paid ${p['driver_pay']:.2f} for {p['minutes']} minutes and {p['miles']} miles,"
                 f" so ${t['pay_per_minute']:.2f} against ${p['pay_per_minute']:.2f} per minute.")
    return {"answer": text, "confidence": "High", "action": None}, out


HANDLERS = {"busiest": _busiest, "events": _events, "shift": _shift, "trip": _trip}


def rules_answer(question: str, ctx: Context, reason: str) -> dict:
    """Answer without the model. Same response shape as the assistant, plus mode='rules'."""
    intent = intent_of(question)
    calls: list[dict] = []
    if intent == "out_of_scope":
        parsed = {"answer": REFUSAL, "confidence": "None", "action": None}
    elif intent in HANDLERS:
        parsed, out = HANDLERS[intent](ctx)
        calls.append({"name": f"{intent} (rules)", "input": {}, "output": out})
    else:
        parsed = {"answer": CAPABILITIES, "confidence": "None", "action": None}
    outputs = [c["output"] for c in calls]
    problems = check_answer({**parsed, "out_of_scope": intent == "out_of_scope"}, outputs, ctx.moving, ctx.screen)
    if any(p.startswith("ungrounded") for p in problems):  # never ship an unchecked number
        parsed = {"answer": NO_DATA, "confidence": "None", "action": None}
    sources = [o.get("source") for o in outputs if o.get("source")]
    result = TurnResult(
        question=question, answer=parsed["answer"], confidence=parsed["confidence"],
        source=" · ".join(dict.fromkeys(sources)) or None, action=parsed["action"],
        out_of_scope=intent == "out_of_scope", grounded=not any(p.startswith("ungrounded") for p in problems),
        tool_calls=calls, problems_final=problems, model="rules (no model)",
    ).to_dict()
    return {**result, "mode": "rules", "intent": intent, "fallback_reason": reason}


# ---------------------------------------------------------------- replay cache

CACHE_PATH = Path(__file__).resolve().parents[1] / "var" / "ask-cache.json"
_lock = threading.Lock()


def cache_enabled() -> bool:
    return os.environ.get("SHIFT_CACHE", "1") != "0"


def cache_key(question: str, ctx: Context) -> str:
    raw = json.dumps([" ".join(question.lower().split()), f"{ctx.now:%Y-%m-%dT%H:%M}", ctx.driver_id,
                      ctx.moving, ctx.screen, ctx.history], ensure_ascii=False)
    return hashlib.sha256(raw.encode()).hexdigest()[:24]


def _load() -> dict:
    try:
        return json.loads(CACHE_PATH.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def cache_get(key: str) -> dict | None:
    if not cache_enabled():
        return None
    with _lock:
        hit = _load().get(key)
    return {**hit, "cached": True} if hit else None


def cache_put(key: str, result: dict) -> None:
    # Only clean model answers: never a fallback, so a bad turn isn't frozen in.
    if not cache_enabled() or result.get("fell_back") or result.get("mode") != "model":
        return
    with _lock:
        data = _load()
        data[key] = result
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        CACHE_PATH.write_text(G.dumps(data))
