"""Proactive tips (screen 1). Deterministic: no LLM, so every number is a tool number.

Rule (decided 15 Dec 2026, "option A"; CLAUDE.md said "ends within 30 min"):
  1. Events ending within the next 60 minutes that the driver can reach within 40 minutes
     and arrive no later than 30 minutes after they let out (pickups stay high for about
     an hour). Pick the one whose past events had the most pickups in the hour after.
     Only suggest it if that is at least 1.5x the driver's current area at the same time.
  2. Otherwise, a nearby zone (<= 25 min) whose pickups at this hour on past weeks are at
     least 1.5x the current zone's.
The frontend hides a dismissed tip for 30 minutes of demo time.
"""
from __future__ import annotations

from datetime import datetime

from . import tools as T

EVENT_LOOKAHEAD_MIN = 60
MAX_DRIVE_MIN = 40
LATE_ARRIVAL_OK_MIN = 30
MIN_RATIO = 1.5


def _times(r: float) -> str:
    """1.8 -> 'about 1.8 times'; 23.6 -> 'about 24 times'; 2.0 -> 'about twice'."""
    if r >= 3:
        return f"about {round(r)} times"
    if 1.95 <= r < 2.05:
        return "about twice"
    return f"about {r:.1f} times"


def _n(x: float) -> str:
    """20.7 -> '20.7', 51.0 -> '51', 136.4 -> '136' (big numbers read better whole)."""
    if x >= 50 or float(x).is_integer():
        return str(round(x))
    return f"{x:.1f}"


def _article(word: str) -> str:
    return "An" if word[:1].lower() in "aeiou" else "A"


def event_tips(now: datetime, zone_id: int, weekday: str) -> list[dict]:
    res = T.upcoming_events(now, EVENT_LOOKAHEAD_MIN, zone_id)
    tips = []
    for e in res["events"]:
        drive, until = e.get("est_drive_minutes"), e["minutes_until_end"]
        ratio = e.get("event_vs_near_zone_ratio")
        if drive is None or drive > MAX_DRIVE_MIN or drive > until + LATE_ARRIVAL_OK_MIN:
            continue
        if not ratio or ratio < MIN_RATIO or not e["avg_pickups_hour_after_past_events"]:
            continue
        kind = e["event_type"].lower()
        end = datetime.fromisoformat(e["end_time"])
        tips.append({
            "key": f"event:{e['event_id']}",
            "kind": "event",
            "zone_id": e["zone_id"],
            "zone": e["zone"],
            "label": f"Event · {e['venue']}",
            "headline": f"{_article(kind)} {kind} at {e['venue']} lets out in about {until} minutes, "
                        f"{drive} minutes from you.",
            "detail": f"After past events there, pickups in the next hour averaged about "
                      f"{_n(e['avg_pickups_hour_after_past_events'])}, against about "
                      f"{_n(e['avg_pickups_same_window_near_zone'])} in your area at that time on {weekday}s.",
            "score": e["avg_pickups_hour_after_past_events"],
            "confidence": e["confidence"],
            "sample_trips": e["sample_trips"],
            "source": "past trip records · events calendar",
            "facts": {k: e[k] for k in ("venue", "event_type", "end_time", "minutes_until_end",
                                        "est_drive_minutes", "distance_mi", "past_events_at_venue",
                                        "avg_pickups_hour_after_past_events",
                                        "avg_pickups_same_window_near_zone", "event_vs_near_zone_ratio")},
            "end_time_label": end.strftime("%-I:%M %p"),
        })
    return sorted(tips, key=lambda t: t["score"], reverse=True)


def zone_tips(now: datetime, zone_id: int, weekday: str, hour: int) -> list[dict]:
    res = T.busiest_zones(weekday, hour, zone_id, limit=3, as_of=now)
    cur = res["current_zone"]
    tips = []
    for z in res["zones"]:
        r = z.get("pickups_vs_current")
        if not r or r < MIN_RATIO:
            continue
        tips.append({
            "key": f"zone:{z['zone_id']}:{weekday}:{hour}",
            "kind": "zone",
            "zone_id": z["zone_id"],
            "zone": z["zone"],
            "label": f"High demand · {z['zone']}",
            "headline": f"{z['zone']} is usually busier this hour, {z['est_drive_minutes']} minutes from you.",
            "detail": f"On past {weekday}s from {res['hour_label']}, pickups there ran {_times(r)} "
                      f"{cur['zone']}'s rate: about {_n(z['avg_pickups'])} an hour against {_n(cur['avg_pickups'])}.",
            "score": z["avg_pickups"],
            "confidence": z["confidence"],
            "sample_trips": z["sample_trips"],
            "source": "past trip records",
            "facts": {**{k: z.get(k) for k in ("avg_pickups", "pickups_vs_current", "est_drive_minutes", "distance_mi")},
                      "hour_label": res["hour_label"], "current_zone_avg_pickups": cur["avg_pickups"]},
        })
    return tips


def proactive(now: datetime, driver_id: str) -> dict:
    s = T.shift_summary(driver_id, now)
    zone_id = s.get("current_zone_id")
    if not s.get("online") or zone_id is None:
        return {"tips": [], "reason": "driver not online"}
    weekday = T.WEEKDAYS[now.weekday()]
    tips = event_tips(now, zone_id, weekday) + zone_tips(now, zone_id, weekday, now.hour)
    return {"tips": tips, "current_zone_id": zone_id, "current_zone": s.get("current_zone")}
