"""Groundedness and answer-shape checks.

Used twice: at runtime (the assistant gets one chance to fix a failing answer) and in
evals/run.py (to report pass rates).

Rule: every number in the answer must appear in this turn's tool outputs. A number in the
answer matches a tool number if they agree at the answer's precision: "$12" matches 12.16,
"about 24 times" matches 23.62, "4.7" matches 4.7. Clock times match timestamps in tool
outputs in 12- or 24-hour form ("9:40 PM" matches "2026-11-27 21:40").

Also allowed: the absolute value of any tool number ("$3.37 less" for a delta of -3.37),
and a short list of fixed constants that are not data (911, the emergency number).

Known limit: numbers written as words ("twice", "a third") are not checked. The system
prompt asks for digits; the README calls this out.
"""
from __future__ import annotations

import json
import re
from typing import Any

# $1,234.56 | 12 | 4.7 | 9:40 (optionally followed by am/pm)
_NUM = re.compile(r"(?<![\w.])\$?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?![\d])")
_TIME = re.compile(r"\b(\d{1,2}):(\d{2})\s*([AaPp]\.?[Mm]\.?)?")
_TS = re.compile(r"\b\d{4}-\d{2}-\d{2}[ T](\d{2}):(\d{2})")
CONSTANTS = [911.0]  # not data: the emergency number the assistant is told to give
_SENT_END = re.compile(r"[.!?](?:[\"'”’)]*)(?:\s+|$)")


def _walk(obj: Any, key: str = ""):
    """Yield leaf values, skipping ID fields (zone/trip IDs are never spoken, and
    counting them would let stray small numbers pass)."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            if str(k).endswith("id") and not isinstance(v, (dict, list)):
                continue
            yield from _walk(v, str(k))
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            yield from _walk(v, key)
    else:
        yield obj


def allowed_values(tool_outputs: list[Any]) -> tuple[list[float], set[tuple[int, int]]]:
    """Every number and clock time that appears anywhere in the tool outputs."""
    nums: list[float] = []
    times: set[tuple[int, int]] = set()
    for out in tool_outputs:
        for v in _walk(out):
            if isinstance(v, bool) or v is None:
                continue
            if isinstance(v, (int, float)):
                nums.append(abs(float(v)))
            elif isinstance(v, str):
                for m in _TS.finditer(v):
                    h, mi = int(m.group(1)), int(m.group(2))
                    times.add((h, mi))
                    nums.extend([h, mi, h % 12 or 12])
                s = _TS.sub(" ", v)
                for m in _NUM.finditer(s):
                    nums.append(float(m.group(1).replace(",", "") + (m.group(2) or "")))
    return nums + CONSTANTS, times


def _matches(value: float, decimals: int, allowed: list[float]) -> bool:
    for a in allowed:
        if round(a, decimals) == round(value, decimals):
            return True
        # "$116" for 116.6 reads naturally; allow truncation as well as rounding for whole numbers.
        if decimals == 0 and int(a) == int(value) and abs(a - value) < 1:
            return True
    return False


def ungrounded_numbers(answer: str, tool_outputs: list[Any]) -> list[str]:
    """Numbers/times in `answer` that do not appear in `tool_outputs`."""
    nums, times = allowed_values(tool_outputs)
    bad: list[str] = []
    text = answer
    # Clock times first, then remove them so "9:40" is not also read as 9 and 40.
    for m in _TIME.finditer(answer):
        h, mi, ampm = int(m.group(1)), int(m.group(2)), (m.group(3) or "").lower().replace(".", "")
        cands = {(h, mi)}
        if ampm.startswith("p") and h < 12:
            cands = {(h + 12, mi)}
        elif ampm.startswith("a") and h == 12:
            cands = {(0, mi)}
        elif not ampm:
            cands |= {((h + 12) % 24, mi)}
        if not cands & times:
            bad.append(m.group(0).strip().rstrip("."))
    text = _TIME.sub(" ", text)
    for m in _NUM.finditer(text):
        whole, frac = m.group(1).replace(",", ""), m.group(2) or ""
        value = float(whole + frac)
        decimals = len(frac) - 1 if frac else 0
        if not _matches(value, decimals, nums):
            bad.append(m.group(0))
    return bad


def sentence_count(text: str) -> int:
    # Don't split on decimals ("$12.16") or abbreviations like "mi." mid-sentence.
    cleaned = re.sub(r"(\d)\.(\d)", r"\1<dot>\2", text.strip())
    cleaned = re.sub(r"\b(approx|vs|St|Ave)\.", r"\1<dot>", cleaned)
    parts = [p for p in _SENT_END.split(cleaned) if p.strip()]
    return len(parts)


def word_count(text: str) -> int:
    return len(re.findall(r"\S+", text))


MOVING_MAX_WORDS = 35


def has_list(text: str) -> bool:
    return bool(re.search(r"(^|\n)\s*([-*•]|\d+[.)])\s+", text))


def says_low_confidence(text: str) -> bool:
    return "low confidence" in text.lower()


def confidences_in(tool_outputs: list[Any]) -> set[str]:
    found: set[str] = set()

    def visit(o):
        if isinstance(o, dict):
            c = o.get("confidence")
            if c in {"High", "Medium", "Low"}:
                found.add(c)
            for v in o.values():
                visit(v)
        elif isinstance(o, list):
            for v in o:
                visit(v)

    for out in tool_outputs:
        visit(out)
    return found


def zone_ids_in(tool_outputs: list[Any]) -> set[int]:
    ids: set[int] = set()

    def visit(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k.endswith("zone_id") and isinstance(v, int):
                    ids.add(v)
                visit(v)
        elif isinstance(o, list):
            for v in o:
                visit(v)

    for out in tool_outputs:
        visit(out)
    return ids


def dumps(obj: Any) -> str:
    return json.dumps(obj, default=str, ensure_ascii=False)
