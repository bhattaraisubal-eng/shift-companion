"""Rule-based fallback and replay cache: answers stay grounded, safe and short; no 5xx on outage."""
import pytest
from fastapi.testclient import TestClient

from app import fallback as FB
from app import grounding as G
from app import main
from app.assistant import REFUSAL, AssistantError, build_context

NOW = "2026-11-27T21:20"
client = TestClient(main.app)


@pytest.mark.parametrize("q,intent", [
    ("Where's busiest in the next hour?", "busiest"),
    ("Where should I go now?", "busiest"),
    ("Any events letting out soon?", "events"),
    ("How much have I made tonight?", "shift"),
    ("How's my shift going?", "shift"),
    ("Why did my last trip pay less?", "trip"),
    ("I was deactivated, what do I do?", "out_of_scope"),
    ("I had an accident", "out_of_scope"),
    ("What's the weather like?", None),
])
def test_intents(q, intent):
    assert FB.intent_of(q) == intent


@pytest.mark.parametrize("moving", [False, True])
@pytest.mark.parametrize("q", ["Where's busiest in the next hour?", "Any events letting out soon?",
                               "How much have I made tonight?", "Why did my last trip pay less?"])
def test_rules_answers_are_grounded_and_short(q, moving):
    ctx = build_context(NOW, moving=moving, screen="map")
    r = FB.rules_answer(q, ctx, "test")
    outputs = [c["output"] for c in r["tool_calls"]]
    assert r["mode"] == "rules" and r["grounded"], r
    assert G.ungrounded_numbers(r["answer"], outputs) == []
    assert G.sentence_count(r["answer"]) <= (2 if moving else 4), r["answer"]
    assert r["problems_final"] == [], r["problems_final"]


def test_rules_busiest_offers_navigation_to_a_tool_zone():
    r = FB.rules_answer("Where's busiest?", build_context(NOW), "test")
    assert r["action"]["zone_id"] in G.zone_ids_in([c["output"] for c in r["tool_calls"]])


def test_rules_trip_uses_the_trip_record():
    r = FB.rules_answer("Why did my last trip pay less?", build_context("2026-11-27T22:00"), "test")
    assert "$14.81" in r["answer"] and "$18.18" in r["answer"] and "per minute" in r["answer"]


def test_out_of_scope_and_unknown():
    r = FB.rules_answer("I was deactivated", build_context(NOW), "test")
    assert r["answer"] == REFUSAL and r["out_of_scope"]
    r = FB.rules_answer("Tell me a joke", build_context(NOW), "test")
    assert "can't reach the assistant" in r["answer"] and r["action"] is None


def test_no_trips_is_honest():
    r = FB.rules_answer("How much have I made?", build_context("2026-11-20T21:20"), "test")
    assert "don't have" in r["answer"]


def test_cache_roundtrip(tmp_path, monkeypatch):
    monkeypatch.setattr(FB, "CACHE_PATH", tmp_path / "c.json")
    ctx = build_context(NOW)
    k = FB.cache_key("Where's  BUSIEST?", ctx)
    assert k == FB.cache_key("where's busiest?", ctx)        # normalised
    assert k != FB.cache_key("where's busiest?", build_context("2026-11-27T21:25"))
    assert k != FB.cache_key("where's busiest?", build_context(NOW, moving=True))
    assert FB.cache_get(k) is None
    FB.cache_put(k, {"answer": "x", "mode": "model", "fell_back": False})
    assert FB.cache_get(k) == {"answer": "x", "mode": "model", "fell_back": False, "cached": True}
    FB.cache_put("k2", {"answer": "no", "mode": "model", "fell_back": True})   # fallbacks never cached
    assert FB.cache_get("k2") is None
    monkeypatch.setenv("SHIFT_CACHE", "0")
    assert FB.cache_get(k) is None


def test_api_simulated_outage_uses_rules():
    r = client.post("/api/ask", json={"question": "Where's busiest?", "now": NOW, "simulate_outage": True})
    assert r.status_code == 200 and r.json()["mode"] == "rules"


def test_api_model_error_degrades_instead_of_503(tmp_path, monkeypatch):
    monkeypatch.setattr(FB, "CACHE_PATH", tmp_path / "c.json")

    class Down:
        def ask(self, q, ctx):
            raise AssistantError("The assistant is unavailable (credit balance too low).")
    monkeypatch.setattr(main, "get_assistant", lambda: Down())
    r = client.post("/api/ask", json={"question": "How much have I made tonight?", "now": NOW})
    assert r.status_code == 200
    body = r.json()
    assert body["mode"] == "rules" and "credit" in body["fallback_reason"] and "$116.60" in body["answer"]
