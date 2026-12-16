"""Tonight's trips, shift recap and planner: numbers agree with the shift tools and the data."""
from fastapi.testclient import TestClient

from app import features as F
from app import tools as T
from app.assistant import build_context
from app.db import query
from app.main import app

NOW = "2026-11-27T21:20"
client = TestClient(app)


def test_trips_newest_first_and_match_shift_summary():
    trips = F.shift_trips("DRV-001", NOW)["trips"]
    s = T.shift_summary("DRV-001", NOW)
    assert len(trips) == s["trips"] == 7
    assert round(sum(t["driver_pay"] for t in trips), 2) == s["driver_pay"]
    assert [t["position_in_shift"] for t in trips] == list(range(7, 0, -1))
    # newest trip is the one the trip screen calls "last trip"
    assert trips[0]["dropoff_time"] == T.explain_trip_pay("DRV-001", -1, NOW)["trip"]["dropoff_time"]


def test_no_trips_outside_shift():
    assert F.shift_trips("DRV-001", "2026-11-20T21:20")["trips"] == []
    assert F.shift_recap("DRV-001", "2026-11-20T21:20")["trips"] == 0


def test_recap_totals_best_and_by_hour():
    r = F.shift_recap("DRV-001", NOW)
    trips = F.shift_trips("DRV-001", NOW)["trips"]
    assert r["trips"] == 7
    assert sum(h["trips"] for h in r["by_hour"]) == 7
    assert round(sum(h["driver_pay"] for h in r["by_hour"]), 2) == r["summary"]["driver_pay"]
    ppm = [t["pay_per_minute"] for t in trips]
    assert r["best_trip"]["pay_per_minute"] == max(ppm)
    assert r["weakest_trip"]["pay_per_minute"] == min(ppm)
    assert r["yours"]["avg_driver_pay"] == round(r["summary"]["driver_pay"] / 7, 2)


def test_recap_city_benchmark_uses_only_past_days():
    city = F.shift_recap("DRV-001", NOW)["city"]
    n = query(
        """SELECT COUNT(*) AS n FROM trips WHERE dayname(pickup_datetime)='Friday'
           AND hour(pickup_datetime) BETWEEN 18 AND 20 AND CAST(pickup_datetime AS DATE) < DATE '2026-11-27'"""
    )[0]["n"]
    assert city["sample_trips"] == n and city["confidence"] == "High"
    assert city["hours"] == "6 PM–9 PM"


def test_plan_matches_zone_hour_stats():
    p = F.plan_day("Saturday", NOW)
    assert len(p["hours"]) == 24 and p["days"] == 3
    stats = T.zone_hour_stats("Saturday", 22, T.parse_now(NOW))
    h22 = p["hours"][22]
    top = max(stats["zones"].values(), key=lambda z: z["sample_trips"])
    assert h22["top_zone_id"] == top["zone_id"]
    assert h22["avg_pickups"] == round(sum(z["sample_trips"] for z in stats["zones"].values()) / 3, 1)
    assert p["best_hours"][0] == max(p["hours"], key=lambda h: h["avg_pickups"])["hour"]


def test_plan_no_future_data():
    # On the first Friday of the month there are no earlier Fridays to learn from.
    assert F.plan_day("Friday", "2026-11-06T09:00")["days"] == 0
    assert F.plan_day("Friday", "2026-11-27T09:00")["days"] == 3


def test_endpoints():
    assert client.get("/api/trips", params={"now": NOW}).json()["trips"][0]["position_in_shift"] == 7
    assert client.get("/api/recap", params={"now": NOW}).json()["trips"] == 7
    assert client.get("/api/plan", params={"weekday": "Saturday", "now": NOW}).json()["days"] == 3
    assert client.get("/api/plan", params={"weekday": "Funday"}).status_code == 400


def test_history_goes_into_context_but_not_as_evidence():
    ctx = build_context(NOW, history=[("Where's busiest?", "Penn Station area."), ("q2", "a2"),
                                      ("q3", "a3"), ("q4", "a4")])
    msg = ctx.as_message()
    assert "Penn Station area." not in msg  # only the last 3 turns are kept
    assert "Q: q4" in msg and "not evidence" in msg
    assert "earlier in this conversation" not in build_context(NOW).as_message()
