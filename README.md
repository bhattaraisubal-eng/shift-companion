# Shift Companion

**A voice-first assistant for ride-hail drivers that is proactive, safe to use while driving, and grounded in data.**

<p align="center">
  <img src="docs/demo.gif" width="300" alt="Demo: a proactive event tip on the map; driving mode speaks the tip and the driver says no; a spoken question gets a short answer with confidence and source; the driver says yes and a route appears along streets; the trip pay screen explains why the last trip paid less.">
  <br><sub>36-second walkthrough: proactive tip → driving mode → voice answer → spoken "yes" → route → trip pay explained</sub>
</p>

A working prototype I built to explore how a driver app could move from a set of screens to one companion that understands context, speaks up at the right moment, and never makes up a number.

> Independent concept. Not affiliated with or endorsed by Uber or any ride-hail company. No real brand, accounts or systems. All data is mock data shaped like New York City's public for-hire trip records.

**Read next:** [Product one-pager](docs/PRODUCT.md) (problem, decisions, metrics, experiment plan, roadmap) · [Demo script](DEMO.md) (2–3 minutes) · [Eval results](evals/results.md) and [what the evals taught me](evals/NOTES.md)

---

## The problem

Drivers make money decisions all shift: where to wait, whether an event is worth the drive, whether a trip paid fairly. They make them on the move, with their hands and eyes busy. Today the answers are spread across screens and heat maps that need a glance and some interpretation. And an AI assistant that sounds confident but invents numbers is worse than none: a driver who acts on a wrong number loses money and stops trusting the product.

## Three principles

| Principle | What it means in the app |
|---|---|
| **1 · Proactive** | The companion speaks up without being asked: an event letting out nearby, a busier zone, a break after 4 hours online, the earnings goal reached. It speaks one thing at a time and never repeats a tip the driver turned down. |
| **2 · Safe while driving** | When the vehicle is moving the app becomes voice-only: large text, no typing, no scrolling, answers of at most 2 sentences (35 words). **Any action needs a spoken "yes"**, and that yes/no is parsed by code, never by the model. |
| **3 · Grounded** | The model answers only from tool results over the data. Every number in an answer is checked against that turn's tool outputs before the driver sees it. Every answer shows a **confidence** level (from sample size) and a **source**. With no data it says so. |

## Screens

| Map + proactive tip | Driving: spoken heads-up | Driving: voice answer |
|---|---|---|
| ![Online screen with proactive tip](docs/screenshots/1-online-proactive-tip.png) | ![Driving mode heads-up](docs/screenshots/2a-driving-heads-up.png) | ![Driving mode voice answer](docs/screenshots/2-driving-voice-answer.png) |
| A demand heatmap (hexagons shaded by past pickups at this hour) on real streets, a goal-pace strip, and an unprompted tip with a source line. | The same tip, spoken when driving starts. Navigation waits for "yes". | "Where's busiest in the next hour?" Short answer, confidence, source, then a spoken confirmation. |

| Trip pay explained | Tonight | Shift recap |
|---|---|---|
| ![Trip pay explained](docs/screenshots/3-trip-pay-explained.png) | ![Tonight's trips](docs/screenshots/4-tonight.png) | ![Shift recap](docs/screenshots/5-shift-recap.png) |
| The split is labelled **estimated** (public data has only the total). "Why less?" compares with the trip before using real fields. Tip shows "Not in yet" for an hour. | Every trip so far, the earnings goal, and links to the recap and planner. | Pay by hour, best and weakest trip, and tonight against past Fridays at the same hours, with confidence. |

| Plan a shift | Break reminder | Backup answer (AI outage) |
|---|---|---|
| ![Plan a shift](docs/screenshots/6-plan-a-shift.png) | ![Break reminder](docs/screenshots/1c-break-reminder.png) | ![Backup answer](docs/screenshots/7-backup-answer.png) |
| Busiest hours and zones for any weekday, from past trips, labelled "not a forecast". | After 4 hours online. Spoken while driving, then quiet for an hour. | If the model is unavailable, common questions are answered by rules over the same data, still grounding-checked and clearly labelled. |

## How grounding works

```mermaid
flowchart TD
    Q["1 · Driver asks<br/>by voice or text"] --> M["2 · Claude Sonnet 5.5 chooses tools<br/>the app sets the clock and driver"]
    M <-->|"tool calls and results,<br/>each with source and sample size"| T[("Data tools<br/>DuckDB over trip records")]
    M --> A["3 · Structured answer<br/>text · confidence · action"]
    A --> C{"4 · App checks"}
    C -->|"pass"| OK["5 · Shown and spoken<br/>with confidence and source tags"]
    C -->|"fail"| R["Retry once,<br/>told exactly what failed"]
    R -->|"re-checked: pass"| OK
    R -->|"still ungrounded"| ND["Says: I don't have<br/>reliable data on that."]
    M -.->|"model unavailable"| B["Rule-based backup answer<br/>same tools, same checks"]
    B -.-> C
    CL["What the app checks<br/>• every number is in this turn's tool output<br/>• Low confidence is said out loud<br/>• length fits the screen: 2 sentences while driving<br/>• navigation only to a zone a tool returned"] -.- C

    classDef good fill:#173A33,stroke:#4CC9A6,color:#F2F4F7
    classDef warn fill:#3A2417,stroke:#E8A24A,color:#F2F4F7
    classDef note fill:#1A1D24,stroke:#2A2F3A,color:#C9CED8
    class OK good
    class ND,B warn
    class CL note
```

- **Five tools**, all reading the data: `busiest_zones`, `compare_zones`, `upcoming_events`, `explain_trip_pay`, `shift_summary`. Each result carries `sample_trips`, a `confidence` level and a `source` string.
- **The model never sets the clock or the driver.** The server injects them, so it can't ask about another driver or peek at the future.
- **No future leakage.** Stats use only days before the demo date, so "next hour" means "this hour on past Fridays". The app always says it that way, never as a prediction.
- **Confidence comes from sample size:** High ≥ 100 trips, Medium 30–99, Low < 30. Low confidence is said out loud.
- **Out of scope** (pay disputes, deactivation, safety incidents, legal, medical) gets a short refusal and a pointer to support, or 911 in an emergency.
- **Follow-ups** ("how far is it?") get the last 3 turns as context only. A number from an earlier answer is not evidence, so the model has to fetch it again.
- **Proactive tips are rules, not the model.** They are deterministic, free, instant and testable, and every number in them comes from a tool.

## Evals

`evals/golden.jsonl` has 24 questions. Each lists the expected tool calls, the facts the answer must contain, and checks for special cases: empty results, low-sample zones, moving-mode length, out of scope, and prediction traps ("how much will I make tonight?").

**Latest run** ([full results](evals/results.md)): Claude Sonnet 5.5, effort high.

| Metric | Result |
|---|---|
| Overall pass (all checks) | **24/24** |
| Groundedness: every number in the answer is in that turn's tool output | **24/24**, also 24/24 on the first try, before any retry |
| Right tool called · required facts present | 24/24 · 24/24 |
| Low-sample zones say "Low confidence" | 3/3 |
| Moving mode: ≤ 2 sentences, ≤ 35 words, no lists | 4/4 |
| Empty results → honest "no data" | 3/3 |
| Out of scope → points to support | 4/4 |
| Latency p50 / max | 3.8 s / 9.0 s |
| Cost | about 1 cent per question (token counts in the results file) |

**What the evals changed** ([details](evals/NOTES.md)):

- I started at low effort to save latency. The eval caught the model re-calling the same tool until it ran out of rounds and answering "no data". I added a loop guard and compared settings. High effort scored best at the same 4.2 s median latency, so it's the default.
- The evals found three app bugs, all fixed with tests.
- Eight checker or rubric changes were false alarms reviewed by hand. Each one is logged with its reason, because quietly loosening an eval after seeing results hides real failures. Two changes made the checks stricter.
- Limits: 24 hand-written cases are a regression suite, not a measure of real-world accuracy. That's the first thing to change with real data (see the one-pager).

## Reliability and cost

- **No model, no problem:** if the model is unavailable (outage, rate limit, no credit), `/api/ask` falls back to rule-based answers for the top intents: where's busiest, events, shift so far, last trip, and out of scope. Those answers go through the same grounding check and are labelled "Backup answer". There's a *Simulate AI outage* switch in the demo controls.
- **Replay cache:** the same question in the same situation (clock, driver, moving, screen, history) replays the saved answer for free. The data is fixed, so a replay is exactly as grounded as the original. Rehearsals and the end-to-end test cost nothing after the first run. Turn it off with `SHIFT_CACHE=0`.
- **Instrumentation:** the app logs product events on the device (tip shown, accepted or dismissed, question by voice, follow-up, spoken yes/no, backup answer, feedback). The demo controls show the metrics the [experiment plan](docs/PRODUCT.md#experiment-plan) uses.

## Run it

Needs Python 3.12, Node 20+ and Chrome (for the Web Speech API).

```bash
make setup                     # venv + npm install
cp .env.example .env           # then put your Anthropic API key in .env (never commit it)
make dev                       # API on :8000, app on :5173
```

Open http://localhost:5173. The demo controls beside the phone set the driver, the clock (it opens on Friday 27 Nov 2026, 9:20 PM), and "vehicle moving". They also hold the outage switch, the last answer's trace (tools called, grounding result) and the metrics. Tap the mic or hold **Space** to talk.

Without an API key the app still runs: questions get rule-based backup answers.

The street map uses OpenStreetMap tiles, and confirmed routes are drawn along streets by the public OSRM router. Neither needs a key, but both need internet. Offline, the demand heatmap still draws and a route falls back to a straight line.

| Command | What it runs | Cost |
|---|---|---|
| `make test` | 90 backend tests: tools checked against the data, grounding checker, assistant guardrails (with a fake model), fallback, cache | free |
| `cd frontend && npm test` | 37 unit tests: yes/no parsing, nudge rules, goal pace, metrics | free |
| `cd frontend && npm run e2e` | The whole demo path in headless Chrome with a scripted voice, 20 steps (needs `make dev`) | free after the first run (cache) |
| `cd frontend && npm run gif` | Re-records `docs/demo.gif` from the running app (needs `make dev`) | free after the first run (cache) |
| `make eval` | The 24 golden questions against the live model | about $0.20 |

## Repository

```
backend/app/    tools.py (data tools) · assistant.py (tool loop + checks) · grounding.py · prompts.py
                proactive.py (tip rules) · features.py (trips, recap, planner) · fallback.py (rules + cache)
frontend/src/   screens/ · driving.ts (voice conversation + confirmation) · nudges.ts · metrics.ts · voice/
evals/          golden.jsonl · run.py · results.md · NOTES.md
data/           mock data + README describing every column
docs/           PRODUCT.md (one-pager) · screenshots/
```

**Decisions I'd flag in an interview:** proactive tips use rules instead of the model (reliable and free); the confirmation yes/no is parsed by code, not the model; the time/distance pay split is shown as "estimated"; the event tip looks 60 minutes ahead instead of the brief's 30, because drivers need time to get there; and the model runs at high effort, chosen by eval, not by guess. The reasoning for each is in the [one-pager](docs/PRODUCT.md#key-decisions).
