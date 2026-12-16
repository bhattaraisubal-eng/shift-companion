from datetime import datetime

from app.proactive import proactive


def test_demo_tip_is_madison_square_garden():
    """Option A: within 60 min, reachable, most pickups after past events -> MSG at 9:20 PM."""
    r = proactive(datetime(2026, 11, 27, 21, 20), "DRV-001")
    top = r["tips"][0]
    assert top["kind"] == "event" and "Madison Square Garden" in top["headline"]
    assert "46 minutes" in top["headline"] and "9 minutes from you" in top["headline"]
    assert top["confidence"] == "High" and top["source"]
    # Barclays still qualifies (ends in 20, 38 min away) but ranks lower
    assert any("Barclays" in t["headline"] for t in r["tips"][1:])


def test_tips_only_use_tool_numbers():
    from app.grounding import ungrounded_numbers
    r = proactive(datetime(2026, 11, 27, 21, 20), "DRV-001")
    for t in r["tips"]:
        assert ungrounded_numbers(t["headline"] + " " + t["detail"], [t["facts"]]) == [], t


def test_no_tips_when_offline():
    assert proactive(datetime(2026, 11, 27, 17, 0), "DRV-001")["tips"] == []
