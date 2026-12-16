# Demo script (about 2½ minutes)

**Setup, 5 minutes before:**
1. Run `make dev`, then open http://localhost:5173 in **Chrome**. Allow the microphone when asked.
2. Run `cd frontend && npm run e2e` once. It checks the whole path and saves the answers in the replay cache, so the scripted questions answer instantly and cost nothing on stage.
3. Press **Reset** in the demo controls. The clock should read **Fri, Nov 27, 9:20 PM**, driver **DRV-001**.
4. Unmute the laptop. If the room is noisy, type into **"Say instead of speaking"** in the demo controls: it goes through the same code as the mic.

Lines to say are in *italics*. Things to click are in **bold**.

| Time | Do | Say / point at |
|---|---|---|
| **0:00** | The map screen is showing. | *"This is a companion for ride-hail drivers. I built it around three principles: proactive, safe while driving, and grounded. Every number it says comes from data, and it tells you when it doesn't know. The data is mock, shaped like New York's public trip records."* |
| **0:15** | Point at the tip card, then the goal strip. | *"It's Friday, 9:20 PM. Without being asked, it noticed a concert at Madison Square Garden letting out in 46 minutes, 9 minutes away. After past events there, pickups averaged about 136 an hour, against about 4.7 where I am. Note the source line and the confidence level. Up top, my goal pace: $83 to go, about 2 hours 25 minutes at tonight's rate."* |
| **0:40** | Tick **Vehicle moving**. Wait for it to speak. Say **"No."** | *"Now I'm driving. The screen goes voice-only: no typing, no scrolling. It reads me the tip and asks before doing anything. I'll say no."* → it replies "OK, not navigating." |
| **1:00** | Tap the mic (or press **Space**). Ask: **"Where's busiest in the next hour?"** | Point at the answer, confidence and source. *"Two short sentences at most. 'Next hour' means this hour on past Fridays; it never pretends to predict. It offers navigation but waits for my voice."* |
| **1:20** | Say **"Yes."** | *"The yes or no is parsed by plain code, not the model, so the AI can't start an action on its own."* |
| **1:30** | Untick **Vehicle moving**. Point at the route line, then tap **End**. Press **10:00 PM**. | *"The route is on the map. Jump forward to 10 PM: I've been online 4 hours, so it suggests a break. While driving it would say this out loud, once."* Tap **Got it**. |
| **1:45** | Tap **$149.59 today**, then **Last trip**. | *"My last trip paid $14.81, less than the one before. The time and distance split is labelled estimated, because public data only has the total. The tip says 'not in yet' because tips take up to an hour. And it explains the difference from my actual trip record: shorter, and less per minute."* |
| **2:05** | Point at **Last answer · trace** in the demo controls. | *"Behind every answer: which tools ran, and a check that every number appears in their output. If not, it retries once and then says 'I don't have reliable data' instead of guessing."* |
| **2:15** | Tick **Simulate AI outage**. Go **Back** twice and type **"How much have I made tonight?"** | *"If the model is down, it doesn't fail. The common questions are answered by rules over the same data, still checked, and labelled 'Backup answer'."* Untick the switch. |
| **2:30** | Point at **Metrics · this device**. | *"Every tip, question and yes/no is logged. These are the metrics my experiment plan uses: tip accept rate, voice share, grounded rate. The evals pass 24/24 on groundedness. The one-pager covers how I'd test this without harming the marketplace."* |

**If something goes wrong:**

- **The mic doesn't hear you:** type the same words into "Say instead of speaking". The flow is identical.
- **A spoken question isn't word-for-word the scripted one:** it's answered live, which takes about 4 seconds and costs about 1 cent. That's fine.
- **No network or API credit:** answers come back labelled "Backup answer". Say so: *"This is the fallback I designed for exactly this."*
- **A tip doesn't appear:** press **Reset**. Tips depend on the demo clock, and a tip turned down with "Not now" stays hidden for 30 minutes of demo time.

**Questions they may ask, and where the answer is:** why rules for tips (one-pager §3), how to measure it (§4–5), crowding and marketplace effects (§5–6), how other teams would build on it (§7), what changes with real data (§8), eval method and its limits ([evals/NOTES.md](evals/NOTES.md)).
