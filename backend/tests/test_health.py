from fastapi.testclient import TestClient

from app.main import app


def test_health_lists_data_files():
    r = TestClient(app).get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    for f in ["zones.csv", "events.csv", "driver_shifts.csv", "zone_hour_stats.csv"]:
        assert f in body["data_files"]
