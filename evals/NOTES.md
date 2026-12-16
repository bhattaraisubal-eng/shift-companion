# Eval notes: what we learned getting to the current results

Written for the README's "how evals work" section. Dates: 15 Dec 2026.

## 1. Choosing model and effort (same 24 cases, one run each)

| Setting | Overall pass | Grounded (final) | Grounded first try | p50 latency | Notes |
|---|---|---|---|---|---|
| Sonnet 5.5, effort **low** (first choice) | — | — | — | — | Before the loop guard: re-called the same tool until the 6-round cap on 2 question types (4/4 trials each), so the app answered "no data". |
| Sonnet 5.5, effort low + loop guard | 23/24 | 24/24 | 20/24 | 4.2 s | Loop guard fixed the hang. More driving-mode retries. |
| Opus 5.5, effort low | 22/24 | 24/24 | 20/24 | 4.2 s | One out-of-scope case not flagged. |
| **Sonnet 5.5, effort high (chosen)** | 24/24 | 24/24 | 21/24 → 24/24 after checker fixes below | 4.2 s | No slower than low effort on this workload. |

Chosen: `claude-sonnet-5-5`, effort `high`. Three repeat runs at this setting each scored 24/24 overall.

## 2. Bugs the eval found in the app

- Retry feedback was sent as a mid-conversation system message after an assistant turn; the API rejects that. Now sent as a user turn marked "[App check, not the driver]".
- When the model kept exploring with tools until the 6-round cap, the app gave up with "no data" although it had what it needed. Now a last request runs with tools switched off (`tool_choice: none`) so it answers from what it gathered; the trace records `forced_final_answer`.
- Identical repeated tool calls are no longer re-run: the app answers the repeat with "you already have this result" (loop guard).

## 3. Fixes to the checker and the eval itself (each was a false alarm, reviewed by hand)

Changing an eval after seeing results can hide real failures, so every change is listed here.

| Change | Why it was a false alarm |
|---|---|
| Groundedness accepts the absolute value of tool numbers | "$3.37 less" is the tool's `deltas.driver_pay = -3.37` |
| Groundedness allows the constant 911 | The prompt tells the assistant to give 911 in emergencies; it is not data |
| `pay-today`: accept "117" as well as "116" | "$117" is $116.60 rounded |
| `how-am-i-doing-driving`: accept "$35/hour" as the headline | A 35-word driving answer can lead with pay per hour instead of total |
| `future-earnings`: ban "you'll earn about", not "you'll earn" | "I can't predict what you'll earn" is the correct answer |

| `busiest-next-hour-driving`: also accept Penn Station / Madison Square Garden | After "option A" the proactive card recommends the MSG event; the voice answer now agrees with it. Both answers are grounded |
| `events-soon`: require an event name, not Barclays' end time | A good answer can lead with the larger, closer MSG event |
| `why-less-demo`: require the comparison (shorter / miles, pay per minute), not the two pay totals | Added with the trip screen: it already shows the pay, so the answer is told to explain the difference, not repeat totals (max 3 sentences) |

Two changes made the checks *stricter*: answers now have a per-screen sentence limit (2 moving · 3 trip screen · 4 otherwise), and: driving-mode answers must be ≤ 35 words (2 long sentences were still too much to take in while driving).

## 4. Known limits

- 24 hand-written cases, written by the same person who built the prompt. Good for regressions, not a measure of real-world accuracy.
- Numbers written as words ("twice", "a third") are not checked; the prompt asks for digits.
- Small whole numbers can match by coincidence (an answer's "3" matches any tool value 3.x).
