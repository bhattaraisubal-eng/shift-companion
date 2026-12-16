# Shift Companion: product one-pager

*Prototype and proposal · independent concept, not affiliated with any ride-hail company · data is mock, shaped like NYC public trip records*

## 1. Problem

Drivers run a small business from the driver's seat. All shift they decide where to wait, whether a far-off event is worth the drive, when to take a break, and whether a trip paid fairly. They decide on the move, with hands and eyes busy.

**What I believe is true (hypotheses to validate with driver research, not findings):**

| # | Hypothesis | What would show it |
|---|---|---|
| H1 | Drivers miss earning opportunities, such as events letting out or demand shifting, because spotting them takes attention they don't have while driving. | Share of event surges where nearby online drivers were idle in a low-demand zone |
| H2 | Drivers don't trust pay they can't explain, and "why was this trip less?" drives support contacts. | Pay-question support contacts per 1,000 trips |
| H3 | Drivers will use voice if answers are short, correct and never act without asking. | Voice share of questions while moving; spoken-yes rate; repeat use |
| H4 | One wrong number costs more trust than many right ones earn. | Retention of voice usage after a driver flags "this looks wrong" |

**Who:** full-time and part-time drivers in a dense city, at night. The prototype focuses on one city and one shift to keep it concrete.

## 2. What the prototype shows

One companion across the map, driving and pay screens. It is **proactive** (tips, break reminder, goal pace), **safe while driving** (voice only, at most 2 sentences, spoken confirmation before any action), and **grounded** (every number checked against tool outputs, confidence and source on every answer). It covers seven jobs: where to go now, events, the shift so far, trip pay explained, tonight's trips, the shift recap and planning the next shift. Details and screenshots are in the [README](../README.md).

## 3. Key decisions

| Decision | Alternatives | Why |
|---|---|---|
| **Proactive tips are rules, not the model** | Ask the model to decide when to interrupt | An interruption while driving is a safety and trust cost. Rules are predictable, testable, instant and free, so they can run on every clock tick for every driver. The model is for questions the driver chooses to ask. |
| **Yes/no confirmation is parsed by code** | Let the model read "yes" and act | No action can start from a model misreading. Anything unclear gets "Please say yes or no", and if the driver asks something else instead, the tip is dropped. |
| **Grounding is checked after generation, with one retry, then "no data"** | Trust the prompt | Prompts reduce invented numbers but don't remove them. The check is cheap and deterministic. In the evals, 24/24 answers were grounded on the first try, and the check still catches regressions. |
| **"Next hour" = this hour on past weekdays, said that way** | Show a forecast | There is no live model behind it. Saying "on past Fridays" is honest and still useful. |
| **Confidence from sample size, said aloud when Low** | Hide uncertainty | A driver can weigh "Low confidence" for themselves. A confident wrong answer is the worst outcome. |
| **Pay split labelled "estimated"** | Show it as fact | Public data has only the total pay. Pretending otherwise would undermine H2. |
| **Event tips look 60 min ahead, not 30** (changed from the brief) | 30 min | Pickups stay high for about an hour after an event, and drivers need time to get there. With a 30-minute window, a driver 20 minutes away hears about an event when there's little time left to get there. |
| **Model: Sonnet 5.5 at high effort, chosen by eval** | Bigger model, or lower effort for speed | High effort passed 24/24 at the same median latency as low. Low effort got stuck re-calling tools. Opus 5.5 at low effort scored 22/24; Opus at high effort wasn't tested. |
| **Degrade, don't fail** | Show an error | If the model is down, rule-based answers cover the top questions with the same checks, labelled "Backup answer". |

## 4. Success metrics

**Primary metric: earnings per online hour**, for drivers who use the companion against a holdout. That's what drivers care about, and it rewards good guidance rather than engagement.

| Type | Metric | Why |
|---|---|---|
| Driver outcome | Earnings per online hour; idle minutes between trips | Did the guidance help? |
| Adoption | Weekly active use; voice share of questions while moving; follow-up rate | Is it useful enough to come back to? |
| Tip quality | Accept rate, dismiss rate, accepted tips that led to a trip within 30 min | Are interruptions worth it? |
| Trust | "This looks wrong" reports per 1,000 answers; pay-question support contacts | H2, H4 |
| **Guardrails (must not get worse)** | Interruptions per driving hour; screen touches while moving (designed to be 0); safety incidents; answers not grounded (target 0) | Safety and integrity come before any gain |
| Marketplace guardrails | Rider wait times in the zones drivers left; driver crowding at tipped zones | A tip can help one driver and hurt the marketplace |
| Quality and cost | Eval pass rate on a growing golden set; p50/p95 latency; cost per question; backup-answer rate | Keeps the AI honest as it scales |

The prototype already logs these events on the device. The demo controls show tip accept and dismiss rates, voice share, follow-ups, grounded and "no data" rates, backup and cache rates, latency and spoken yes/no counts (`frontend/src/metrics.ts`).

## 5. Experiment plan

**Two kinds of features need two kinds of experiments.**

1. **Features that only affect the driver**: trip pay explained, recap, planner, the voice Q&A itself. **Driver-level A/B test**, randomized by driver with tenure and city as strata, for 2–4 weeks. The primary metric is support contacts about pay (H2) plus usage. Guardrail: "looks wrong" reports.
2. **Features that move supply**: proactive tips that send drivers to a zone. Drivers in the test and control groups compete for the same riders, so a driver-level test would overstate the gain: the extra trips partly come from control drivers. That's interference. **Switchback test by city zone and time window** instead, compared on total earnings per online hour and rider wait times in the zones drivers left. The rollout is held back if crowding goes up.

**Before any test:** offline replay of past nights. Would the tip rule have fired, and did the zone actually get busier? Then a small pilot with research sessions in the car, recorded with consent, to check voice in a noisy car, interruption timing and the confirmation flow.

**Ship criteria (illustrative):** earnings per online hour not lower, at a confidence level agreed with data science; no worse on any safety guardrail; ungrounded answers at 0 in production sampling; tip accept rate high enough that drivers aren't learning to ignore it.

## 6. Risks and how the design handles them

| Risk | Mitigation |
|---|---|
| **Distraction** | Voice-only while moving, 2-sentence and 35-word cap, one nudge at a time with a 10-minute gap, break reminder. A real build needs human-factors review and limits from the driving context, such as no nudges at high speed or in complex junctions. |
| **Crowding**: everyone gets the same tip and the zone floods | Randomize or rotate which drivers get a tip, cap tips per zone, and include expected supply in the rule. That needs live supply data. The marketplace guardrail in the experiment catches it. |
| **Fairness**: tips steer drivers away from some neighbourhoods | Audit where tips send drivers and away from where; watch rider wait times by area. |
| **Wrong numbers** | Grounding check, retry, "no data" fallback, confidence levels, "This looks wrong" feedback, evals in CI. |
| **Out-of-scope harm** (pay disputes, deactivation, safety, legal, medical) | The model is told to decline and point to support or 911. 4/4 eval cases pass. The backup rules catch these too. |
| **Model outage, latency, cost** | Rule-based backup, replay cache, about 1 cent and 3.8 s median per question. 3.8 s is too slow for voice in production; see the roadmap. |
| **Privacy** | Trip and location data stay on the server. The model only sees tool results for this driver, and the server sets which driver, so the model can't choose. |

## 7. Built as a platform, not a feature

The companion is a small set of contracts, so other teams can add what they own without touching the core:

- **Capability = a data tool + eval cases.** A tool returns its numbers plus `source`, `sample_trips` and `confidence`. The grounding check, confidence levels and source tags then work for it automatically. Examples: an EV team adds `charging_nearby`, an airport team adds `airport_queue`.
- **Nudge = a rule + an interruption class.** Each nudge says whether it may interrupt while moving and whether it needs a spoken confirmation. One shared policy decides what is said and when: safety first, one at a time, a gap between nudges, nothing repeated after a "no". Teams compete for attention through that policy, not by each adding their own pop-up.
- **Shared guarantees:** grounding check, out-of-scope handling, spoken confirmation, backup answers, metrics events. A new capability gets them all and is measured the same way.

## 8. What I'd do next with real data

1. **Driver research first.** Ride-alongs to test H1–H4, especially when a spoken nudge is welcome and when it's noise.
2. **Live inputs.** Real-time demand and supply, a real events feed, real pay breakdowns where they exist (so the split stops being an estimate), and traffic-aware drive times.
3. **Better guidance, still grounded.** Move from "busy on past Fridays" to a calibrated short-term forecast, with confidence intervals said as plainly as today's confidence levels. Add expected supply to avoid crowding.
4. **Evals at scale.** Grow the golden set from real (anonymized) questions, have people label answers for helpfulness as well as accuracy, run evals in CI on every prompt or model change, and sample production answers for grounding.
5. **Voice in production.** Streaming speech in and out, barge-in, noise handling, more languages, and a latency budget under about 1.5 s to first words. Likely a fast path (rules or a small model) for the top intents and the larger model for open questions.
6. **Experiment** as in section 5, starting with trip pay explained (low risk, clear metric), then proactive tips under a switchback test.

## Non-goals for this prototype

Real navigation, real accounts or APIs, sign-in, payments, multiple cities, production deployment.
