"""Assistant loop and guardrails with a scripted fake client (no API calls)."""
import json
from datetime import datetime
from types import SimpleNamespace as NS

from app.assistant import NO_DATA, Assistant, build_context, check_answer

NOW = datetime(2026, 11, 27, 21, 20)


def tool_use(name, args, id_="t1"):
    return NS(stop_reason="tool_use", usage=NS(input_tokens=1, output_tokens=1),
              content=[NS(type="tool_use", name=name, input=args, id=id_)])


def final(**answer):
    answer = {"confidence": "High", "out_of_scope": False, "action": None, **answer}
    return NS(stop_reason="end_turn", usage=NS(input_tokens=1, output_tokens=1),
              content=[NS(type="text", text=json.dumps(answer))])


class FakeClient:
    def __init__(self, script):
        self.script, self.requests = list(script), []
        self.beta = NS(messages=NS(create=self._create))

    def _create(self, **kw):
        self.requests.append({**kw, "messages": list(kw["messages"])})
        return self.script.pop(0)


def run(script, q="How am I doing?", moving=False):
    fake = FakeClient(script)
    a = Assistant(client=fake)
    return a.ask(q, build_context(NOW, "DRV-001", moving)), fake


def test_grounded_answer_passes_first_time():
    r, fake = run([tool_use("shift_summary", {}), final(answer="7 trips and $116.60 so far.")])
    assert r.grounded and not r.retried and r.problems_first_try == []
    assert r.source == "your trip records"
    # the clock reached the tool from the app, not from the model
    assert r.tool_calls[0]["output"]["as_of"] == "2026-11-27 21:20"
    # context goes in as a system message right after the question
    assert fake.requests[0]["messages"][1]["role"] == "system"


def test_invented_number_is_retried_then_falls_back():
    r, fake = run([
        tool_use("shift_summary", {}),
        final(answer="You made $140 today."),
        final(answer="You made about $150 today."),
    ])
    assert r.retried and r.fell_back and r.answer == NO_DATA
    assert any("ungrounded" in p for p in r.problems_first_try)
    # the retry told the model what was wrong
    assert "ungrounded" in fake.requests[-1]["messages"][-1]["content"] and fake.requests[-1]["messages"][-1]["role"] == "user"


def test_retry_can_fix_answer():
    r, _ = run([
        tool_use("shift_summary", {}),
        final(answer="You made $140 today."),
        final(answer="You've made $116.60 on 7 trips."),
    ])
    assert r.retried and not r.fell_back and r.grounded and r.answer.startswith("You've made")


def test_driving_mode_length_check():
    tools = [{"trips": 7, "driver_pay": 116.6, "confidence": "High"}]
    long = {"answer": "You did 7 trips. Pay is $116.60. Nice work.", "confidence": "High", "action": None}
    assert any("2 sentences" in p for p in check_answer(long, tools, moving=True))
    assert check_answer(long, tools, moving=False) == []


def test_low_confidence_must_be_said():
    tools = [{"avg_pickups": 5.7, "confidence": "Low"}]
    p = check_answer({"answer": "About 5.7 pickups.", "confidence": "Low", "action": None}, tools, False)
    assert any("Low confidence" in x for x in p)
    assert check_answer({"answer": "Low confidence: about 5.7 pickups.", "confidence": "Low",
                         "action": None}, tools, False) == []


def test_action_must_point_at_a_tool_zone():
    tools = [{"zones": [{"zone_id": 162, "zone": "Midtown East", "confidence": "High"}], "confidence": "High"}]
    ok = {"answer": "Midtown East.", "confidence": "High", "action": {"type": "navigate", "zone_id": 162, "zone": "Midtown East"}}
    bad = {**ok, "action": {"type": "navigate", "zone_id": 999, "zone": "Nowhere"}}
    assert check_answer(ok, tools, True) == []
    assert any("action" in p for p in check_answer(bad, tools, True))


def test_out_of_scope_needs_no_tools():
    r, _ = run([final(answer="I can't help with that here. Please contact driver support.",
                      confidence="None", out_of_scope=True)], q="I was deactivated, why?")
    assert r.out_of_scope and not r.retried and r.source is None


def test_refusal_stop_reason():
    resp = NS(stop_reason="refusal", usage=NS(input_tokens=1, output_tokens=0), content=[])
    r, _ = run([resp])
    assert r.out_of_scope and "support" in r.answer


def test_repeated_identical_tool_call_is_not_rerun():
    r, fake = run([
        tool_use("shift_summary", {}, "a"),
        tool_use("shift_summary", {}, "b"),
        final(answer="7 trips so far."),
    ])
    assert len(r.tool_calls) == 1                     # second call was not executed
    nudge = fake.requests[2]["messages"][-1]["content"][0]["content"]
    assert "already have this exact result" in nudge
    assert r.answer == "7 trips so far."


def test_driving_mode_word_limit():
    tools = [{"trips": 7, "confidence": "High"}]
    wordy = {"answer": "You have done 7 trips tonight and " + "it has been a very steady evening " * 5 + ".",
             "confidence": "High", "action": None}
    assert any("words" in p for p in check_answer(wordy, tools, moving=True))


def test_round_cap_forces_an_answer_without_tools():
    from app.assistant import MAX_TOOL_ROUNDS
    script = [tool_use("busiest_zones", {"weekday": "Friday", "hour": h, "near_zone_id": None, "limit": 1}, f"t{h}")
              for h in range(MAX_TOOL_ROUNDS)]
    script.append(final(answer="Low confidence: Midtown North is quiet.", confidence="Low"))
    r, fake = run(script, q="How busy?")
    assert r.forced_final_answer
    assert fake.requests[MAX_TOOL_ROUNDS]["tool_choice"] == {"type": "none"}
    assert fake.requests[0]["tool_choice"] == {"type": "auto"}
