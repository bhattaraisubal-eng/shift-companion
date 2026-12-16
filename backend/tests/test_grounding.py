from app.grounding import has_list, sentence_count, ungrounded_numbers

TOOL = [{
    "zone_id": 162, "zone": "Midtown East", "avg_pickups": 23.62, "est_drive_minutes": 12,
    "driver_pay": 116.6, "end_time": "2026-11-27 21:40", "hour_label": "9–10 PM", "ratio": 1.34,
}]


def test_grounded_numbers_pass():
    assert ungrounded_numbers("Midtown East is 12 minutes away, about 24 pickups an hour.", TOOL) == []
    assert ungrounded_numbers("You've made $116.60 today, about $116.", TOOL) == []
    assert ungrounded_numbers("It lets out at 9:40 PM, busiest 9–10 PM.", TOOL) == []
    assert ungrounded_numbers("Pickups run about 1.3 times higher.", TOOL) == []


def test_invented_numbers_fail():
    assert ungrounded_numbers("It's 15 minutes away.", TOOL) == ["15"]
    assert ungrounded_numbers("You made $140 today.", TOOL) == ["$140"]
    assert ungrounded_numbers("It ends at 10:15 PM.", TOOL) == ["10:15 PM"]


def test_ids_are_not_allowed_numbers():
    assert ungrounded_numbers("About 162 pickups.", TOOL) == ["162"]


def test_sentence_count():
    assert sentence_count("Midtown East. It's 12 minutes away.") == 2
    assert sentence_count("You earned $12.16 on 2.5 mi. Tip not in yet. Want more?") == 3
    assert sentence_count("One sentence only") == 1


def test_has_list():
    assert has_list("Top zones:\n- SoHo\n- Chelsea")
    assert not has_list("SoHo is busiest.")


def test_negative_deltas_and_constants():
    tools = [{"deltas": {"driver_pay": -3.37}}]
    assert ungrounded_numbers("It paid $3.37 less.", tools) == []
    assert ungrounded_numbers("If you're in danger, call 911.", tools) == []
    assert ungrounded_numbers("It paid $4.10 less.", tools) == ["$4.10"]
