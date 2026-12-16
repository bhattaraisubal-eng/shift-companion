# Shift Companion — build brief

A voice-first assistant for ride-hail drivers, built as a **portfolio prototype**. It is an independent concept: no ride-hail company branding, logos or real systems. All data is mock data shaped like NYC's public trip records.

**The point of the demo:** show an assistant that is (1) proactive, (2) safe to use while driving, and (3) grounded — every number it says comes from data, and it says so when it doesn't know.

## What's in this folder

| Path | What it is |
|---|---|
| `mockups/*.png` | The three screens, phone size (390×844 @2x). Match these. |
| `mockups/*.html` | Static HTML of the same screens. Use for exact spacing, colors and copy layout. |
| `data/` | Mock data + `README.md` describing every file and column. Read `data/README.md` first. |
| `data/generate.py` | Regenerates the mock data (seeded). |

**Numbers and place names in the mockups are placeholders.** In the app, every figure on screen comes from the data.

## Stack (suggested — change if there's a good reason)

- **Front end:** React + Vite + TypeScript, mobile web app at 390px wide, dark theme. Runs in desktop Chrome for the demo.
- **Back end:** Python FastAPI. **DuckDB** reads `data/*.parquet` and `data/*.csv` directly.
- **LLM:** any API with tool calling (e.g. Claude). Key from an env var; never commit it.
- **Voice:** browser Web Speech API for speech-to-text and text-to-speech (free, works in Chrome). Keep it behind an interface so a better voice API can replace it.
- **Map:** a simple SVG/Canvas map from `data/zones.csv` centre points (no map API key needed). Circles sized by demand are enough.

## Simulated world

- A **demo clock** replaces real time. Default: **Friday 27 Nov 2026, 9:20 PM**, driver **DRV-001** (see `data/driver_shifts.csv`).
- A small dev panel (hidden behind a toggle) to: pick driver, set clock, jump forward 5/15 min, toggle **"vehicle moving"**.
- "Today's earnings" and "online time" are computed from the driver's shift trips up to the demo clock.

## Screens and behaviour

### 1 · Online: proactive tip (`mockups/1-online-proactive-tip.png`)
- Map with demand circles from `zone_hour_stats.csv` for the current weekday/hour; driver dot at the zone of their last drop-off.
- **Proactive card** appears without being asked when an event in `events.csv` ends within 30 min within reasonable distance, or a nearby zone's demand is clearly higher than the current one.
- Card shows: what's happening, how far, a comparison computed from data, and a **source line**. Buttons: *Navigate there* (just draws the route line; no real navigation) and *Not now* (dismiss; don't re-suggest the same thing for 30 min).
- Bottom bar: text input + mic button.

### 2 · Driving: voice answer (`mockups/2-driving-voice-answer.png`)
- When "vehicle moving" is on: **voice only**, large text, no scrolling, no typing.
- Shows the transcribed question, then the answer in **≤ 2 short sentences**, a **confidence tag** and a **source tag**.
- Any action (e.g. start navigation) needs **spoken confirmation** ("yes"/"no"). Never act without it.

### 3 · Trip pay explained (`mockups/3-trip-pay-explained.png`)
- Last trip's total `driver_pay`, time, distance, pickup → drop-off zones.
- Breakdown uses `est_time_pay` / `est_distance_pay` — **label it "estimated"** (public data only has the total).
- "Why less than your trip before?" answer compares with the previous trip using real fields (miles, minutes, pay per minute).
- Tip shows "Not in yet" if the demo clock is < 60 min after drop-off.
- *This looks wrong* opens a simple feedback form (store locally).

## Assistant design (the most important part)

The LLM **only answers from tool results**. Tools (back-end endpoints, all reading the data):

| Tool | Returns |
|---|---|
| `busiest_zones(weekday, hour, near_zone_id?, limit)` | zones with avg pickups, pay per trip-hour, `sample_trips` |
| `compare_zones(zone_a, zone_b, weekday, hour)` | both zones' stats + ratio |
| `upcoming_events(now, within_minutes, near_zone_id?)` | events ending soon, venue, zone, distance |
| `explain_trip_pay(driver_id, trip_index)` | that trip + previous trip, pay fields, deltas |
| `shift_summary(driver_id, as_of)` | trips, pay, tips, online time, pay per hour |

Every tool result includes `sample_trips` (or equivalent) and a `source` string.

**Rules the assistant must follow:**
1. Never state a number that isn't in a tool result. If tools return nothing, say "I don't have data on that."
2. **Confidence:** High ≥ 100 sample trips, Medium 30–99, Low < 30 — and say "Low confidence" out loud when low.
3. "Next hour" means "this hour on past [weekday]s" — phrase it that way, never as a live prediction.
4. While moving: ≤ 2 sentences, no lists, confirm before any action.
5. Out of scope (pay disputes, deactivations, safety incidents, anything legal or medical): say it can't help with that and point to support.

## Evaluation (show this in the README)

- `evals/golden.jsonl`: ~20 questions with the expected tool call(s) and facts the answer must contain.
- Automatic **groundedness check**: every number in an answer must appear in that turn's tool outputs. Report pass rate.
- Also test: empty results → honest fallback; low-sample zone → "Low confidence"; moving mode → answer length ≤ 2 sentences.

## Design tokens (from the mockups)

- Font: Inter (fallback system-ui). Background `#0F1115`, surface `#1A1D24`, border `#2A2F3A`, text `#F2F4F7`, secondary text `#A3AAB8`, accent `#4CC9A6` (text on accent `#0F1115`), warning `#E8A24A`.
- Radii: cards 20–24px, buttons 12–14px, pills 999px. Touch targets ≥ 44px; primary buttons 48–56px tall; mic button 56px (80px in driving mode).
- Icons: simple inline stroke SVGs. No emoji.

## Deliverables

1. Working app: `npm run dev` + `uvicorn` (or one `make dev`), with setup steps in `README.md`.
2. `README.md` for a product reader: the problem, the three principles, a screenshot of each screen, how grounding and evals work, results of the eval run, and "what I'd do next with real data".
3. A scripted **2–3 minute demo path**: open at 9:20 PM → proactive event tip → toggle moving → ask "Where's busiest in the next hour?" by voice → confirm navigation → open last trip → "Why was this less?"

## Non-goals

Real navigation, real ride-hail company APIs or accounts, sign-in, payments, multiple cities, production deployment.
