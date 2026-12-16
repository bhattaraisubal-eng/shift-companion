"""Screens beyond the assistant: tonight's trips, the shift recap and the shift planner.

All deterministic (no LLM). Every number comes from the trip records, and comparisons with
the city use only days before the demo clock's date, like the assistant tools.
"""
from __future__ import annotations

from datetime import datetime

from . import tools as T
from .db import query


def shift_trips(driver_id: str, now: str | datetime | None = None) -> dict:
    """Every completed trip on the driver's shift up to `now`, newest first."""
    now = T.parse_now(now)
    trips = T._shift_trips(driver_id)
    done = [t for t in trips if t["dropoff_datetime"] <= now] if T._shift_in_play(trips, now) else []
    views = [T._trip_view(t, i + 1, now) for i, t in enumerate(done)]
    return {"driver_id": driver_id, "now": T._iso(now), "trips": list(reversed(views)),
            "source": T.SOURCE_SHIFT}


def _h(h: int) -> str:
    h %= 24
    return f"{h % 12 or 12} {'AM' if h < 12 else 'PM'}"


def _city_benchmark(weekday: str, start_hour: int, end_hour: int, before) -> dict:
    """What Uber trips paid on past same weekdays, during the same clock hours as the shift."""
    hours = list(range(start_hour, end_hour + 1))
    dates = T._past_dates(weekday, before)
    if not dates:
        return {"days": 0, "sample_trips": 0, "confidence": "Low"}
    r = query(
        f"""
        SELECT COUNT(*) AS sample_trips,
               ROUND(AVG(driver_pay), 2) AS avg_driver_pay,
               ROUND(SUM(driver_pay) / (SUM(trip_time) / 3600.0), 2) AS pay_per_trip_hour
        FROM trips
        WHERE dayname(pickup_datetime) = ? AND hour(pickup_datetime) IN ({",".join("?" * len(hours))})
          AND CAST(pickup_datetime AS DATE) < ?
        """,
        [weekday, *hours, before],
    )[0]
    return {**r, "days": len(dates), "hours": f"{_h(start_hour)}–{_h(end_hour + 1)}",
            "confidence": T.confidence(r["sample_trips"])}


def shift_recap(driver_id: str, now: str | datetime | None = None) -> dict:
    """End-of-shift (or so-far) recap: totals, best and weakest trip, pay by hour, and how
    tonight's trips compare with what trips paid on past same weekdays at the same hours."""
    now = T.parse_now(now)
    summary = T.shift_summary(driver_id, now)
    trips = shift_trips(driver_id, now)["trips"][::-1]  # oldest first
    if not trips:
        return {"summary": summary, "trips": 0, "best_trip": None, "weakest_trip": None,
                "by_hour": [], "city": None, "source": T.SOURCE_SHIFT}
    by_ppm = sorted((t for t in trips if t["pay_per_minute"] is not None), key=lambda t: t["pay_per_minute"])
    by_hour: dict[int, dict] = {}
    for t in trips:
        h = datetime.fromisoformat(t["pickup_time"]).hour
        b = by_hour.setdefault(h, {"hour": h, "label": T.hour_label(h), "trips": 0, "driver_pay": 0.0})
        b["trips"] += 1
        b["driver_pay"] = round(b["driver_pay"] + t["driver_pay"], 2)
    trip_minutes = sum(t["minutes"] for t in trips)
    pay = sum(t["driver_pay"] for t in trips)
    yours = {
        "avg_driver_pay": round(pay / len(trips), 2),
        "pay_per_trip_hour": round(pay / (trip_minutes / 60), 2) if trip_minutes else None,
    }
    first_h = datetime.fromisoformat(trips[0]["pickup_time"]).hour
    last_h = datetime.fromisoformat(trips[-1]["pickup_time"]).hour
    weekday = T.WEEKDAYS[datetime.fromisoformat(trips[0]["pickup_time"]).weekday()]
    city = _city_benchmark(weekday, first_h, last_h if last_h >= first_h else 23, now.date())
    city["weekday"] = weekday
    return {
        "summary": summary,
        "trips": len(trips),
        "best_trip": by_ppm[-1] if by_ppm else None,
        "weakest_trip": by_ppm[0] if by_ppm else None,
        "by_hour": [by_hour[h] for h in sorted(by_hour)],
        "yours": yours,
        "city": city,
        "source": f"{T.SOURCE_SHIFT} · {T.SOURCE_TRIPS}: past {weekday} trips, {city.get('hours', '')}",
    }


def plan_day(weekday: str, as_of: str | datetime | None = None) -> dict:
    """Hour-by-hour view of a weekday from past trips: city pickups, pay per trip-hour and
    the busiest zone each hour. For choosing when (and where) to drive."""
    weekday = T._check_weekday(weekday)
    as_of = T.parse_now(as_of)
    before = as_of.date()
    dates = T._past_dates(weekday, before)
    n = len(dates)
    if not n:
        return {"weekday": weekday, "days": 0, "hours": [], "best_hours": [],
                "source": f"{T.SOURCE_TRIPS}: no past {weekday}s yet"}
    rows = query(
        """
        SELECT hour(pickup_datetime) AS hour, PULocationID AS zone_id,
               COUNT(*) AS trips, SUM(driver_pay) AS pay, SUM(trip_time) AS secs
        FROM trips
        WHERE dayname(pickup_datetime) = ? AND CAST(pickup_datetime AS DATE) < ?
        GROUP BY 1, 2
        """,
        [weekday, before],
    )
    zs = T._zones()
    hours = []
    for h in range(24):
        hr = [r for r in rows if r["hour"] == h]
        trips = sum(r["trips"] for r in hr)
        top = max(hr, key=lambda r: r["trips"]) if hr else None
        secs = sum(r["secs"] for r in hr)
        hours.append({
            "hour": h,
            "label": T.hour_label(h),
            "avg_pickups": round(trips / n, 1),
            "pay_per_trip_hour": round(sum(r["pay"] for r in hr) / (secs / 3600), 2) if secs else None,
            "top_zone_id": top["zone_id"] if top else None,
            "top_zone": zs[top["zone_id"]]["Zone"] if top and top["zone_id"] in zs else None,
            "top_zone_avg_pickups": round(top["trips"] / n, 1) if top else None,
            "top_zone_sample_trips": top["trips"] if top else 0,
            "sample_trips": trips,
            "confidence": T.confidence(top["trips"] if top else 0),
        })
    best = sorted(hours, key=lambda x: x["avg_pickups"], reverse=True)[:3]
    return {
        "weekday": weekday,
        "days": n,
        "hours": hours,
        "best_hours": [b["hour"] for b in best],
        "source": f"{T.SOURCE_TRIPS}: past {weekday} trips (last {n} {weekday}s)",
    }
