"""The assistant's data tools.

Every number the assistant may say comes from one of these functions. Each result has:
  - sample_trips: how many trip records the numbers rest on (drives the confidence tag)
  - confidence:   High >= 100, Medium 30-99, Low < 30 sample trips
  - source:       a plain-language line the UI shows under the answer

Two rules keep results honest:
  1. No peeking at the future. Demand stats use only days *before* the demo clock's date,
     so "next hour" means "this hour on past Fridays", never tonight's actual trips.
  2. Estimates are labelled as estimates (drive times, the time/distance pay split).
"""
from __future__ import annotations

import math
from datetime import date, datetime, timedelta
from functools import lru_cache

from .db import query

DEFAULT_NOW = datetime(2026, 11, 27, 21, 20)  # Friday 27 Nov 2026, 9:20 PM
DEFAULT_DRIVER = "DRV-001"

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
ROAD_FACTOR = 1.3      # straight-line -> street distance (assumption, stated in source)
TIP_DELAY_MIN = 60     # tips can take up to an hour to show
SOURCE_TRIPS = "past trip records"
SOURCE_EVENTS = "events calendar"
SOURCE_SHIFT = "your trip records"


# --------------------------------------------------------------------------- helpers

def confidence(sample_trips: int) -> str:
    if sample_trips >= 100:
        return "High"
    if sample_trips >= 30:
        return "Medium"
    return "Low"


def parse_now(now: str | datetime | None) -> datetime:
    if now is None:
        return DEFAULT_NOW
    if isinstance(now, datetime):
        return now
    return datetime.fromisoformat(now)


def hour_label(hour: int) -> str:
    """21 -> '9-10 PM' (en dash)."""
    def h12(h: int) -> tuple[int, str]:
        h %= 24
        return (h % 12 or 12, "AM" if h < 12 else "PM")
    a, pa = h12(hour)
    b, pb = h12(hour + 1)
    return f"{a}–{b} {pb}" if pa == pb else f"{a} {pa}–{b} {pb}"


def _check_weekday(weekday: str) -> str:
    wd = weekday.strip().capitalize()
    if wd not in WEEKDAYS:
        raise ValueError(f"weekday must be one of {WEEKDAYS}, got {weekday!r}")
    return wd


def _check_hour(hour: int) -> int:
    hour = int(hour)
    if not 0 <= hour <= 23:
        raise ValueError(f"hour must be 0-23, got {hour}")
    return hour


@lru_cache(maxsize=1)
def _zones() -> dict[int, dict]:
    return {r["LocationID"]: r for r in query("SELECT * FROM zones")}


def zone_name(zone_id: int) -> str | None:
    z = _zones().get(int(zone_id))
    return z["Zone"] if z else None


def _haversine_mi(a: dict, b: dict) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, [a["lat"], a["lon"], b["lat"], b["lon"]])
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 3958.8 * 2 * math.asin(math.sqrt(h))


@lru_cache(maxsize=256)
def _past_dates(weekday: str, before: date | None) -> tuple[date, ...]:
    """Calendar dates in the data that fall on `weekday`, strictly before `before`."""
    rows = query(
        """
        SELECT DISTINCT CAST(pickup_datetime AS DATE) AS d FROM trips_all
        WHERE dayname(pickup_datetime) = ? AND (? IS NULL OR CAST(pickup_datetime AS DATE) < ?)
        ORDER BY d
        """,
        [weekday, before, before],
    )
    return tuple(r["d"] for r in rows)


@lru_cache(maxsize=512)
def _median_speed_mph(weekday: str, hour: int, before: date | None) -> float:
    """Typical street speed at this weekday/hour, from past trips' miles and duration."""
    r = query(
        """
        SELECT MEDIAN(trip_miles / (trip_time / 3600.0)) AS mph FROM trips
        WHERE dayname(pickup_datetime) = ? AND hour(pickup_datetime) = ? AND trip_time > 0
          AND (? IS NULL OR CAST(pickup_datetime AS DATE) < ?)
        """,
        [weekday, hour, before, before],
    )[0]
    return float(r["mph"] or 12.0)


def travel(from_zone: int, to_zone: int, weekday: str, hour: int, before: date | None) -> dict:
    """Approximate distance and drive time between zone centres."""
    zs = _zones()
    a, b = zs.get(int(from_zone)), zs.get(int(to_zone))
    if not a or not b:
        return {"distance_mi": None, "est_drive_minutes": None}
    miles = _haversine_mi(a, b) * ROAD_FACTOR
    mph = _median_speed_mph(weekday, hour, before)
    return {
        "distance_mi": round(miles, 1),
        "est_drive_minutes": max(1, round(miles / mph * 60)),
    }


def zone_hour_stats(weekday: str, hour: int, as_of: datetime | None = None) -> dict:
    """Per-zone stats for this weekday/hour, from days before `as_of` (same formula as
    zone_hour_stats.csv in data/generate.py). as_of=None uses the whole month."""
    weekday, hour = _check_weekday(weekday), _check_hour(hour)
    before = as_of.date() if as_of else None
    dates = _past_dates(weekday, before)
    n = len(dates)
    if n == 0:
        return {"days": 0, "dates": [], "zones": {}}
    rows = query(
        """
        SELECT PULocationID AS zone_id,
               COUNT(*) * 1.0 / ? AS avg_pickups,
               ROUND(AVG(driver_pay), 2) AS avg_driver_pay,
               ROUND(SUM(driver_pay) / (SUM(trip_time) / 3600.0), 2) AS pay_per_trip_hour,
               ROUND(MEDIAN(trip_time) / 60.0, 1) AS median_trip_minutes,
               COUNT(*) AS sample_trips
        FROM trips
        WHERE dayname(pickup_datetime) = ? AND hour(pickup_datetime) = ?
          AND (? IS NULL OR CAST(pickup_datetime AS DATE) < ?)
        GROUP BY 1
        """,
        [n, weekday, hour, before, before],
    )
    return {"days": n, "dates": dates, "zones": {r["zone_id"]: r for r in rows}}


def _zone_row(zone_id: int, stats: dict, zs: dict) -> dict:
    s = stats["zones"].get(zone_id)
    z = zs[zone_id]
    sample = s["sample_trips"] if s else 0
    return {
        "zone_id": zone_id,
        "zone": z["Zone"],
        "borough": z["Borough"],
        "avg_pickups": round(s["avg_pickups"], 1) if s else 0.0,
        "avg_driver_pay": s["avg_driver_pay"] if s else None,
        "pay_per_trip_hour": s["pay_per_trip_hour"] if s else None,
        "median_trip_minutes": s["median_trip_minutes"] if s else None,
        "sample_trips": sample,
        "confidence": confidence(sample),
    }


def _period(weekday: str, hour: int, days: int) -> str:
    return f"{weekday}s {hour_label(hour)}, last {days} {weekday}s"


def _ratio(a: float | None, b: float | None) -> float | None:
    if a is None or b is None or b == 0:
        return None
    return round(a / b, 2)


def _iso(v):
    return v.isoformat(sep=" ", timespec="minutes") if isinstance(v, datetime) else v


# --------------------------------------------------------------------------- tools

def busiest_zones(
    weekday: str,
    hour: int,
    near_zone_id: int | None = None,
    limit: int = 5,
    max_drive_minutes: int = 25,
    as_of: datetime | None = None,
) -> dict:
    """Zones with the most pickups at this weekday/hour on past weeks.
    With near_zone_id: only zones within max_drive_minutes, plus that zone's own stats."""
    weekday, hour = _check_weekday(weekday), _check_hour(hour)
    as_of = as_of or DEFAULT_NOW
    stats = zone_hour_stats(weekday, hour, as_of)
    zs = _zones()
    before = as_of.date()
    rows = [_zone_row(zid, stats, zs) for zid in stats["zones"]]
    current = None
    if near_zone_id is not None:
        near_zone_id = int(near_zone_id)
        if near_zone_id not in zs:
            raise ValueError(f"unknown zone {near_zone_id}")
        for r in rows:
            r.update(travel(near_zone_id, r["zone_id"], weekday, hour, before))
        current = _zone_row(near_zone_id, stats, zs)
        rows = [r for r in rows if r["zone_id"] != near_zone_id
                and r["est_drive_minutes"] is not None and r["est_drive_minutes"] <= max_drive_minutes]
        if current["avg_pickups"]:
            for r in rows:
                r["pickups_vs_current"] = _ratio(r["avg_pickups"], current["avg_pickups"])
    rows.sort(key=lambda r: r["avg_pickups"], reverse=True)
    rows = rows[: max(1, int(limit))]
    sample = sum(r["sample_trips"] for r in rows)
    return {
        "weekday": weekday,
        "hour": hour,
        "hour_label": hour_label(hour),
        "past_days_used": stats["days"],
        "zones": rows,
        "current_zone": current,
        "sample_trips": rows[0]["sample_trips"] if rows else 0,
        "confidence": confidence(rows[0]["sample_trips"]) if rows else "Low",
        "total_sample_trips": sample,
        "note": "Historical averages for this hour on past weeks, not a live prediction."
                + (" Drive times are approximate (zone centres, typical speed at this hour)."
                   if near_zone_id is not None else ""),
        "source": f"{SOURCE_TRIPS}: past {weekday} trips, {hour_label(hour)}"
                  f" ({stats['days']} {weekday}s)",
    }


def compare_zones(zone_a: int, zone_b: int, weekday: str, hour: int, as_of: datetime | None = None) -> dict:
    weekday, hour = _check_weekday(weekday), _check_hour(hour)
    as_of = as_of or DEFAULT_NOW
    zs = _zones()
    for z in (zone_a, zone_b):
        if int(z) not in zs:
            raise ValueError(f"unknown zone {z}")
    stats = zone_hour_stats(weekday, hour, as_of)
    a, b = _zone_row(int(zone_a), stats, zs), _zone_row(int(zone_b), stats, zs)
    sample = min(a["sample_trips"], b["sample_trips"])
    return {
        "weekday": weekday,
        "hour": hour,
        "hour_label": hour_label(hour),
        "past_days_used": stats["days"],
        "zone_a": a,
        "zone_b": b,
        "pickups_ratio_a_to_b": _ratio(a["avg_pickups"], b["avg_pickups"]),
        "pay_per_trip_hour_ratio_a_to_b": _ratio(a["pay_per_trip_hour"], b["pay_per_trip_hour"]),
        **travel(int(zone_b), int(zone_a), weekday, hour, as_of.date()),
        "sample_trips": sample,
        "confidence": confidence(sample),
        "note": "Historical averages for this hour on past weeks, not a live prediction. "
                "distance_mi / est_drive_minutes are from zone_b to zone_a, approximate.",
        "source": f"{SOURCE_TRIPS}: past {weekday} trips, {hour_label(hour)} ({stats['days']} {weekday}s)",
    }


def upcoming_events(
    now: str | datetime | None = None,
    within_minutes: int = 30,
    near_zone_id: int | None = None,
) -> dict:
    """Events ending in the next `within_minutes`, each with what happened after past
    events at the same venue (pickups in the hour after they ended) vs a normal day."""
    now = parse_now(now)
    within_minutes = int(within_minutes)
    weekday = WEEKDAYS[now.weekday()]
    events = query(
        """
        SELECT e.*, z.Zone AS zone FROM events e JOIN zones z USING (LocationID)
        WHERE e.end_datetime > ? AND e.end_datetime <= ?
        ORDER BY e.end_datetime
        """,
        [now, now + timedelta(minutes=within_minutes)],
    )
    out = []
    for e in events:
        zone_id, end = e["LocationID"], e["end_datetime"]
        # Past events at this venue (ended before now): pickups in the hour after.
        past = query(
            """
            SELECT e.event_id, e.end_datetime,
                   (SELECT COUNT(*) FROM trips t WHERE t.PULocationID = e.LocationID
                     AND t.pickup_datetime >= e.end_datetime
                     AND t.pickup_datetime < e.end_datetime + INTERVAL 60 MINUTE) AS pickups
            FROM events e WHERE e.venue = ? AND e.end_datetime < ?
            """,
            [e["venue"], now],
        )
        # Normal-day baseline: same zone, same clock window, past same-weekday dates,
        # skipping any day where an event's after-hour at this zone overlaps the window.
        start_min = end.hour * 60 + end.minute
        zone_event_ends = [r["end_datetime"] for r in query(
            "SELECT end_datetime FROM events WHERE LocationID = ? AND end_datetime < ?", [zone_id, now])]

        def overlaps_event(d: date) -> bool:
            w0 = datetime.combine(d, datetime.min.time()) + timedelta(minutes=start_min)
            return any(abs((x - w0).total_seconds()) < 3600 for x in zone_event_ends)

        dates = [d for d in _past_dates(weekday, now.date()) if not overlaps_event(d)]

        def window_pickups(zid: int, days) -> list[int]:
            res = []
            for d in days:
                w0 = datetime.combine(d, datetime.min.time()) + timedelta(minutes=start_min)
                c = query(
                    "SELECT COUNT(*) AS n FROM trips WHERE PULocationID = ? "
                    "AND pickup_datetime >= ? AND pickup_datetime < ?",
                    [zid, w0, w0 + timedelta(minutes=60)],
                )[0]["n"]
                res.append(c)
            return res

        base = window_pickups(zone_id, dates)
        past_avg = round(sum(p["pickups"] for p in past) / len(past), 1) if past else None
        base_avg = round(sum(base) / len(base), 1) if base else None
        item = {
            "event_id": e["event_id"],
            "venue": e["venue"],
            "event_type": e["event_type"],
            "zone_id": zone_id,
            "zone": e["zone"],
            "end_time": _iso(end),
            "minutes_until_end": round((end - now).total_seconds() / 60),
            "attendance": e["attendance"],
            "past_events_at_venue": len(past),
            "avg_pickups_hour_after_past_events": past_avg,
            "normal_days_compared": len(base),
            "avg_pickups_same_window_normal_day": base_avg,
            "event_vs_normal_ratio": _ratio(past_avg, base_avg),
            "sample_trips": sum(p["pickups"] for p in past),
        }
        item["confidence"] = confidence(item["sample_trips"])
        if near_zone_id is not None:
            near_zone_id = int(near_zone_id)
            item.update(travel(near_zone_id, zone_id, weekday, now.hour, now.date()))
            here = window_pickups(near_zone_id, _past_dates(weekday, now.date()))
            here_avg = round(sum(here) / len(here), 1) if here else None
            item["near_zone_id"] = near_zone_id
            item["near_zone"] = zone_name(near_zone_id)
            item["avg_pickups_same_window_near_zone"] = here_avg
            item["event_vs_near_zone_ratio"] = _ratio(past_avg, here_avg)
        out.append(item)
    return {
        "now": _iso(now),
        "within_minutes": within_minutes,
        "events": out,
        "sample_trips": sum(i["sample_trips"] for i in out),
        "confidence": confidence(min((i["sample_trips"] for i in out), default=0)),
        "note": "Pickup counts are from the hour after past events at the same venue, "
                "not a live prediction. Drive times are approximate.",
        "source": f"{SOURCE_EVENTS} · {SOURCE_TRIPS}",
    }


def _shift_trips(driver_id: str) -> list[dict]:
    rows = query(
        """
        SELECT s.*, pz.Zone AS pickup_zone, dz.Zone AS dropoff_zone
        FROM shifts s
        LEFT JOIN zones pz ON pz.LocationID = s.PULocationID
        LEFT JOIN zones dz ON dz.LocationID = s.DOLocationID
        WHERE s.driver_id = ? ORDER BY s.pickup_datetime
        """,
        [driver_id],
    )
    return rows


SHIFT_GRACE = timedelta(hours=4)  # after the last drop-off, the shift still counts as "today"


def _shift_window(trips: list[dict]) -> tuple[datetime, datetime]:
    start = trips[0]["request_datetime"] - timedelta(minutes=float(trips[0]["idle_minutes_before"]))
    return start, trips[-1]["dropoff_datetime"]


def _shift_in_play(trips: list[dict], now: datetime) -> bool:
    """The driver's recorded shift is "today" only from its start until a few hours after it ends."""
    if not trips:
        return False
    start, end = _shift_window(trips)
    return start <= now <= end + SHIFT_GRACE


def list_drivers() -> list[dict]:
    return query(
        """
        SELECT driver_id, COUNT(*) AS trips, MIN(request_datetime) AS first_request,
               MAX(dropoff_datetime) AS last_dropoff
        FROM shifts GROUP BY 1 ORDER BY 1
        """
    )


def _trip_view(t: dict, position: int, now: datetime) -> dict:
    minutes = round(t["trip_time"] / 60, 1)
    tip_in = now >= t["dropoff_datetime"] + timedelta(minutes=TIP_DELAY_MIN)
    return {
        "position_in_shift": position,
        "trip_id": t["trip_index"],
        "pickup_time": _iso(t["pickup_datetime"]),
        "dropoff_time": _iso(t["dropoff_datetime"]),
        "pickup_zone_id": t["PULocationID"],
        "pickup_zone": t["pickup_zone"],
        "dropoff_zone_id": t["DOLocationID"],
        "dropoff_zone": t["dropoff_zone"],
        "miles": round(t["trip_miles"], 1),
        "minutes": round(minutes),
        "driver_pay": round(t["driver_pay"], 2),
        "est_time_pay": round(t["est_time_pay"], 2),
        "est_distance_pay": round(t["est_distance_pay"], 2),
        "wait_minutes_at_pickup": t["wait_minutes"],
        "tolls": t["tolls"],
        "tip": round(t["tips"], 2) if tip_in else None,
        "tip_status": "in" if tip_in else "not_in_yet",
        "pay_per_minute": round(t["driver_pay"] / minutes, 2) if minutes else None,
        "pay_per_mile": round(t["driver_pay"] / t["trip_miles"], 2) if t["trip_miles"] else None,
    }


def explain_trip_pay(driver_id: str, trip_index: int = -1, now: str | datetime | None = None) -> dict:
    """One completed trip and the trip before it.
    trip_index is the position in the shift: -1 = latest completed trip, -2 = the one before,
    1 = first trip of the shift."""
    now = parse_now(now)
    trips = _shift_trips(driver_id)
    done = [t for t in trips if t["dropoff_datetime"] <= now] if _shift_in_play(trips, now) else []
    base = {
        "driver_id": driver_id,
        "now": _iso(now),
        "source": f"{SOURCE_SHIFT}",
        "note": "est_time_pay and est_distance_pay are estimates: the record only has total driver_pay. "
                "Tips can take up to an hour to show.",
    }
    trip_index = int(trip_index)
    pos = len(done) + trip_index if trip_index < 0 else trip_index - 1
    if not done or not 0 <= pos < len(done):
        return {**base, "trip": None, "previous_trip": None, "deltas": None,
                "completed_trips": len(done), "sample_trips": 0, "confidence": "Low"}
    trip = _trip_view(done[pos], pos + 1, now)
    prev = _trip_view(done[pos - 1], pos, now) if pos > 0 else None
    deltas = None
    if prev:
        def d(k):
            return round(trip[k] - prev[k], 2) if trip[k] is not None and prev[k] is not None else None
        deltas = {
            "driver_pay": d("driver_pay"),
            "miles": d("miles"),
            "minutes": d("minutes"),
            "pay_per_minute": d("pay_per_minute"),
            "pay_per_mile": d("pay_per_mile"),
            "est_time_pay": d("est_time_pay"),
            "est_distance_pay": d("est_distance_pay"),
        }
    mins = sum(t["trip_time"] for t in done) / 60
    shift_so_far = {
        "trips": len(done),
        "avg_driver_pay": round(sum(t["driver_pay"] for t in done) / len(done), 2),
        "avg_pay_per_minute": round(sum(t["driver_pay"] for t in done) / mins, 2) if mins else None,
        "avg_miles": round(sum(t["trip_miles"] for t in done) / len(done), 1),
        "trip_pay_vs_avg": round(trip["driver_pay"] - sum(t["driver_pay"] for t in done) / len(done), 2),
    }
    return {
        **base,
        "completed_trips": len(done),
        "shift_so_far": shift_so_far,
        "trip": trip,
        "previous_trip": prev,
        "deltas": deltas,
        # A driver's own records are exact, not a sample: always High.
        "sample_trips": 2 if prev else 1,
        "confidence": "High",
    }


def shift_summary(driver_id: str, as_of: str | datetime | None = None) -> dict:
    """Trips, pay, tips and online time for the driver's shift up to `as_of`."""
    now = parse_now(as_of)
    trips = _shift_trips(driver_id)
    if not _shift_in_play(trips, now):
        return {"driver_id": driver_id, "as_of": _iso(now), "trips": 0, "online": False,
                "driver_pay": 0.0, "online_minutes": 0, "current_zone_id": None, "current_zone": None,
                "sample_trips": 0, "confidence": "Low", "source": SOURCE_SHIFT,
                "note": "No shift on record for this driver at this time."}
    online_start, shift_end = _shift_window(trips)
    done = [t for t in trips if t["dropoff_datetime"] <= now]
    online = online_start <= now <= shift_end
    online_end = min(now, shift_end)
    online_minutes = max(0, round((online_end - online_start).total_seconds() / 60)) if now >= online_start else 0
    tips_in = [t for t in done if now >= t["dropoff_datetime"] + timedelta(minutes=TIP_DELAY_MIN)]
    pay = round(sum(t["driver_pay"] for t in done), 2)
    on_trip_min = round(sum(t["trip_time"] for t in done) / 60)
    # Where the driver is: last drop-off, or the first pickup zone before any trip.
    current_zone_id = done[-1]["DOLocationID"] if done else trips[0]["PULocationID"]
    hours = online_minutes / 60
    return {
        "driver_id": driver_id,
        "as_of": _iso(now),
        "online": online,
        "online_since": _iso(online_start),
        "online_minutes": online_minutes,
        "online_time": f"{online_minutes // 60}h {online_minutes % 60}m",
        "trips": len(done),
        "driver_pay": pay,
        "tips": round(sum(t["tips"] for t in tips_in), 2),
        "trips_with_tip_pending": len(done) - len(tips_in),
        "pay_per_online_hour": round(pay / hours, 2) if hours > 0 else None,
        "minutes_on_trip": on_trip_min,
        "current_zone_id": current_zone_id,
        "current_zone": zone_name(current_zone_id),
        "last_dropoff_time": _iso(done[-1]["dropoff_datetime"]) if done else None,
        # Exact records, not a sample.
        "sample_trips": len(done),
        "confidence": "High",
        "note": "Pay excludes tips. Tips from the last hour may not be in yet.",
        "source": SOURCE_SHIFT,
    }


def map_layer(weekday: str, hour: int, as_of: datetime | None = None) -> dict:
    """All zones with demand for the map (screen 1)."""
    weekday, hour = _check_weekday(weekday), _check_hour(hour)
    stats = zone_hour_stats(weekday, hour, as_of or DEFAULT_NOW)
    zs = _zones()
    rows = []
    for zid, z in zs.items():
        r = _zone_row(zid, stats, zs)
        r.update(lat=z["lat"], lon=z["lon"], profile=z["profile"])
        rows.append(r)
    return {"weekday": weekday, "hour": hour, "past_days_used": stats["days"], "zones": rows,
            "source": f"{SOURCE_TRIPS}: past {weekday} trips, {hour_label(hour)}"}


TOOLS = {
    "busiest_zones": busiest_zones,
    "compare_zones": compare_zones,
    "upcoming_events": upcoming_events,
    "explain_trip_pay": explain_trip_pay,
    "shift_summary": shift_summary,
}
