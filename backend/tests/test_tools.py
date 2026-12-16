"""Tools vs the data. Expected values come from independent SQL or from data/README.md."""
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import tools as T
from app.db import query
from app.main import app

NOW = datetime(2026, 11, 27, 21, 20)          # demo default: Fri 27 Nov, 9:20 PM
AFTER_SHIFT = datetime(2026, 11, 28, 2, 0)    # DRV-001's shift ended 12:42 AM


# ---------------------------------------------------------------- confidence

@pytest.mark.parametrize("n,label", [(0, "Low"), (29, "Low"), (30, "Medium"), (99, "Medium"),
                                     (100, "High"), (5000, "High")])
def test_confidence_thresholds(n, label):
    assert T.confidence(n) == label


def test_hour_label():
    assert T.hour_label(21) == "9–10 PM"
    assert T.hour_label(11) == "11 AM–12 PM"
    assert T.hour_label(23) == "11 PM–12 AM"


# ---------------------------------------------------------------- zone stats

@pytest.mark.parametrize("weekday,hour", [("Friday", 21), ("Monday", 8), ("Saturday", 1), ("Tuesday", 17)])
def test_zone_stats_whole_month_matches_csv(weekday, hour):
    """With no cutoff, our live stats reproduce data/zone_hour_stats.csv exactly."""
    ours = T.zone_hour_stats(weekday, hour, as_of=None)["zones"]
    csv = {r["LocationID"]: r for r in query(
        "SELECT * FROM zone_hour_stats_csv WHERE weekday = ? AND hour = ?", [weekday, hour])}
    assert set(ours) == set(csv)
    for zid, r in csv.items():
        assert ours[zid]["avg_pickups"] == pytest.approx(r["avg_pickups"])
        assert ours[zid]["sample_trips"] == r["sample_trips"]
        assert ours[zid]["pay_per_trip_hour"] == pytest.approx(r["pay_per_trip_hour"])


def test_no_future_data_in_stats():
    """At 9:20 PM on Fri 27 Nov, stats use the 3 earlier Fridays only, not tonight."""
    s = T.zone_hour_stats("Friday", 21, NOW)
    assert s["days"] == 3
    expected = query("""SELECT COUNT(*) AS n FROM trips WHERE PULocationID = 25
                        AND hour(pickup_datetime) = 21
                        AND CAST(pickup_datetime AS DATE) IN ('2026-11-06','2026-11-13','2026-11-20')""")[0]["n"]
    assert s["zones"][25]["sample_trips"] == expected
    assert s["zones"][25]["avg_pickups"] == pytest.approx(expected / 3)


# ---------------------------------------------------------------- busiest_zones

def test_busiest_zones_sorted_and_sourced():
    r = T.busiest_zones("Friday", 21, limit=5, as_of=NOW)
    pickups = [z["avg_pickups"] for z in r["zones"]]
    assert len(pickups) == 5 and pickups == sorted(pickups, reverse=True)
    assert r["source"] and "Friday" in r["source"]
    assert r["sample_trips"] == r["zones"][0]["sample_trips"]
    assert "not a live prediction" in r["note"]


def test_busiest_zones_near_filters_by_drive_time():
    r = T.busiest_zones("Friday", 21, near_zone_id=163, limit=10, max_drive_minutes=20, as_of=NOW)
    assert r["current_zone"]["zone"] == "Midtown North"
    for z in r["zones"]:
        assert z["zone_id"] != 163
        assert z["est_drive_minutes"] <= 20
        assert z["pickups_vs_current"] == pytest.approx(z["avg_pickups"] / r["current_zone"]["avg_pickups"], abs=0.01)


def test_busiest_zones_bad_input():
    with pytest.raises(ValueError):
        T.busiest_zones("Funday", 21)
    with pytest.raises(ValueError):
        T.busiest_zones("Friday", 25)


# ---------------------------------------------------------------- compare_zones

def test_compare_zones_ratio():
    r = T.compare_zones(162, 163, "Friday", 18, as_of=NOW)
    a, b = r["zone_a"], r["zone_b"]
    assert a["zone"] == "Midtown East" and b["zone"] == "Midtown North"
    assert r["pickups_ratio_a_to_b"] == pytest.approx(a["avg_pickups"] / b["avg_pickups"], abs=0.01)
    assert r["sample_trips"] == min(a["sample_trips"], b["sample_trips"])
    assert r["confidence"] == T.confidence(r["sample_trips"])


def test_compare_zones_low_sample_is_low_confidence():
    # Find a zone pair/hour with a thin sample and check it is flagged.
    thin = query("""SELECT LocationID FROM zone_hour_stats_csv
                    WHERE weekday = 'Tuesday' AND hour = 4 ORDER BY sample_trips LIMIT 1""")[0]["LocationID"]
    r = T.compare_zones(thin, 161, "Tuesday", 4, as_of=NOW)
    assert r["sample_trips"] < 30 and r["confidence"] == "Low"


# ---------------------------------------------------------------- upcoming_events

def test_barclays_event_is_found_at_demo_time():
    r = T.upcoming_events(NOW, 30, near_zone_id=163)
    assert [e["event_id"] for e in r["events"]] == ["EV0057"]
    e = r["events"][0]
    assert e["venue"] == "Barclays Center" and e["zone"] == "Boerum Hill"
    assert e["minutes_until_end"] == 20


def test_event_history_uses_only_past_events():
    """9 earlier Barclays events; tonight's 147-pickup surge must not be counted."""
    e = T.upcoming_events(NOW, 30)["events"][0]
    past = query("""SELECT e.end_datetime,
                      (SELECT COUNT(*) FROM trips t WHERE t.PULocationID = 25
                        AND t.pickup_datetime >= e.end_datetime
                        AND t.pickup_datetime < e.end_datetime + INTERVAL 60 MINUTE) AS n
                    FROM events e WHERE venue = 'Barclays Center' AND end_datetime < ?""", [NOW])
    assert e["past_events_at_venue"] == len(past) == 9
    assert e["avg_pickups_hour_after_past_events"] == pytest.approx(sum(p["n"] for p in past) / 9, abs=0.05)
    assert e["sample_trips"] == sum(p["n"] for p in past)
    assert e["avg_pickups_same_window_normal_day"] < 10      # README: 2-6 on other Fridays
    assert e["event_vs_normal_ratio"] > 5


def test_no_events_returns_empty():
    r = T.upcoming_events(datetime(2026, 11, 27, 9, 0), 30)
    assert r["events"] == [] and r["sample_trips"] == 0 and r["confidence"] == "Low"


# ---------------------------------------------------------------- shift_summary

def test_shift_summary_full_shift_matches_readme():
    """README: DRV-001, 16 trips, $237 driver pay, $19 tips."""
    s = T.shift_summary("DRV-001", AFTER_SHIFT)
    assert s["trips"] == 16
    assert round(s["driver_pay"]) == 237
    assert round(s["tips"]) == 19
    assert s["trips_with_tip_pending"] == 0
    assert s["online"] is False


def test_shift_summary_at_demo_time():
    s = T.shift_summary("DRV-001", NOW)
    exp = query("""SELECT COUNT(*) AS n, SUM(driver_pay) AS pay FROM shifts
                   WHERE driver_id = 'DRV-001' AND dropoff_datetime <= ?""", [NOW])[0]
    assert s["trips"] == exp["n"] == 7
    assert s["driver_pay"] == pytest.approx(exp["pay"], abs=0.01)
    assert s["online"] is True
    assert s["online_since"] == "2026-11-27 18:00"
    assert s["online_minutes"] == 200
    assert s["current_zone"] == "Midtown North"       # last drop-off zone
    assert s["source"]


def test_tips_wait_an_hour():
    s = T.shift_summary("DRV-001", NOW)
    tips_in = query("""SELECT SUM(tips) AS t FROM shifts WHERE driver_id = 'DRV-001'
                       AND dropoff_datetime + INTERVAL 60 MINUTE <= ?""", [NOW])[0]["t"]
    assert s["tips"] == pytest.approx(tips_in, abs=0.01)
    assert s["trips_with_tip_pending"] > 0


def test_unknown_driver():
    s = T.shift_summary("DRV-999", NOW)
    assert s["trips"] == 0 and s["sample_trips"] == 0


# ---------------------------------------------------------------- explain_trip_pay

def test_explain_last_trip():
    r = T.explain_trip_pay("DRV-001", -1, NOW)
    t, p = r["trip"], r["previous_trip"]
    assert t["position_in_shift"] == 7 and p["position_in_shift"] == 6
    assert t["pickup_time"] > p["pickup_time"]
    assert t["dropoff_time"] <= "2026-11-27 21:20"
    # Estimated split adds up to the recorded total.
    for trip in (t, p):
        assert trip["est_time_pay"] + trip["est_distance_pay"] == pytest.approx(trip["driver_pay"], abs=0.02)
    assert r["deltas"]["driver_pay"] == pytest.approx(t["driver_pay"] - p["driver_pay"], abs=0.01)
    assert "estimate" in r["note"]


def test_tip_not_in_yet_then_in():
    r = T.explain_trip_pay("DRV-001", -1, NOW)                 # dropped off 15 min ago
    assert r["trip"]["tip_status"] == "not_in_yet" and r["trip"]["tip"] is None
    later = T.explain_trip_pay("DRV-001", 7, datetime(2026, 11, 27, 22, 10))
    assert later["trip"]["tip_status"] == "in" and later["trip"]["tip"] is not None


def test_first_trip_has_no_previous():
    r = T.explain_trip_pay("DRV-001", 1, NOW)
    assert r["trip"]["position_in_shift"] == 1 and r["previous_trip"] is None and r["deltas"] is None


def test_trip_out_of_range():
    r = T.explain_trip_pay("DRV-001", 50, NOW)
    assert r["trip"] is None and r["sample_trips"] == 0


# ---------------------------------------------------------------- contract + API

@pytest.mark.parametrize("name,args", [
    ("busiest_zones", {"weekday": "Friday", "hour": 21}),
    ("compare_zones", {"zone_a": 162, "zone_b": 163, "weekday": "Friday", "hour": 21}),
    ("upcoming_events", {"now": "2026-11-27T21:20", "within_minutes": 30}),
    ("explain_trip_pay", {"driver_id": "DRV-001", "now": "2026-11-27T21:20"}),
    ("shift_summary", {"driver_id": "DRV-001", "as_of": "2026-11-27T21:20"}),
])
def test_every_tool_has_sample_and_source(name, args):
    r = TestClient(app).post(f"/api/tools/{name}", json=args)
    assert r.status_code == 200, r.text
    body = r.json()
    assert "sample_trips" in body and "source" in body and body["source"]
    assert body["confidence"] in {"High", "Medium", "Low"}


def test_api_errors():
    c = TestClient(app)
    assert c.post("/api/tools/nope", json={}).status_code == 404
    assert c.post("/api/tools/busiest_zones", json={"weekday": "Funday", "hour": 1}).status_code == 400
    assert c.post("/api/tools/busiest_zones", json={"bogus": 1}).status_code == 400


def test_api_state_and_map():
    c = TestClient(app)
    s = c.get("/api/state", params={"now": "2026-11-27T21:20"}).json()
    assert s["trips"] == 7
    m = c.get("/api/map", params={"now": "2026-11-27T21:20"}).json()
    assert m["weekday"] == "Friday" and m["hour"] == 21 and len(m["zones"]) == 70


def test_other_days_shift_is_not_today():
    """DRV-002 drove on Tuesday; on Friday night that is not 'today'."""
    s = T.shift_summary("DRV-002", NOW)
    assert s["trips"] == 0 and s["online"] is False
    assert T.explain_trip_pay("DRV-002", -1, NOW)["trip"] is None
    assert T.shift_summary("DRV-002", datetime(2026, 11, 24, 10, 0))["trips"] > 0


def test_before_shift_starts():
    s = T.shift_summary("DRV-001", datetime(2026, 11, 27, 17, 0))
    assert s["trips"] == 0 and s["online"] is False
