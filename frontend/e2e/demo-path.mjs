// End-to-end test of the scripted demo path, in headless Chrome, against the running app
// (make dev). Voice is the scriptable FakeVoice (?fakevoice=1): same code paths as the mic.
//
//   npm run e2e                     # assertions only
//   npm run screenshots             # also saves docs/screenshots/*.png
//   CHROME_PATH=/path/to/chrome npm run e2e
//
// Calls the real assistant, so it needs the API key and costs a few cents.
import puppeteer from 'puppeteer-core'

const args = process.argv.slice(2)
const shotsDir = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null
const BASE = process.env.APP_URL ?? 'http://localhost:5173/'
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 760, height: 900, deviceScaleFactor: 2 } })
const page = await browser.newPage()
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e)))

let passed = 0
const step = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`  ✓ ${name}`)
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.message}`)
    await browser.close()
    process.exit(1)
  }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg) }
const phoneText = () => page.evaluate(() => document.querySelector('.phone')?.innerText ?? '')
const waitText = (t, timeout = 60000) =>
  page.waitForFunction((x) => document.querySelector('.phone')?.innerText.includes(x), { timeout }, t)
const waitGone = (t, timeout = 60000) =>
  page.waitForFunction((x) => !document.querySelector('.phone')?.innerText.includes(x), { timeout }, t)
const click = (scope, label) => page.evaluate((sc, l) => {
  const b = [...document.querySelectorAll(`${sc} button`)].find((x) => x.innerText.trim().startsWith(l) || x.getAttribute('aria-label') === l)
  if (!b) throw new Error(`no button ${l}`)
  b.click()
}, scope, label)
const openSection = (name) => page.evaluate((n) => {
  const b = document.querySelector(`aside button[aria-label="${n} section"]`)
  if (b.getAttribute('aria-expanded') !== 'true') b.click()
}, name)
const toggleMoving = () => page.click('aside input[type=checkbox]')
const spoken = () => page.evaluate(() => window.__voice.spoken.slice())
const micOpen = (timeout = 30000) => page.waitForFunction(() => window.__voice.listening(), { timeout })
const say = (t) => page.evaluate((x) => window.__voice.say(x), t)
const shot = async (name, sel = '.phone') => {
  if (!shotsDir) return
  await new Promise((r) => setTimeout(r, 400))
  // Let the street map finish loading tiles (and fly to its view) before the picture.
  await page.waitForFunction(() => ![...document.querySelectorAll('.leaflet-tile')].some((t) => !t.classList.contains('leaflet-tile-loaded')), { timeout: 8000 }).catch(() => {})
  await new Promise((r) => setTimeout(r, 600))
  await (await page.$(sel)).screenshot({ path: `${shotsDir}/${name}.png` })
}

console.log('Demo path')
await page.goto(`${BASE}?fakevoice=1`, { waitUntil: 'networkidle0' })

await step('opens at Fri 9:20 PM with shift totals from the data', async () => {
  await waitText('today')
  const t = await phoneText()
  expect(t.includes('Online · 3h 20m'), `top bar: ${t.slice(0, 80)}`)
  expect(t.includes('$116.60 today'), 'earnings pill')
})

await step('goal pace: what is left and how long at tonight\'s pace', async () => {
  const t = await phoneText()
  expect(t.includes('Goal $200.00'), 'goal strip')
  expect(t.includes("$83.40 to go · about 2h 25m at tonight's $34.98/hr"), `pace line: ${t.slice(0, 200)}`)
})

await step('proactive tip appears unasked, with a source line', async () => {
  await waitText('lets out')
  const t = await phoneText()
  expect(t.includes('Madison Square Garden'), 'expected the MSG event tip')
  expect(t.includes('Source: past trip records · events calendar'), 'source line')
  await shot('1-online-proactive-tip')
})

await step('"Not now" hides the tip for 30 minutes of demo time', async () => {
  await click('.phone', 'Not now')
  await waitGone('Madison Square Garden lets out')  // next-best tip (Barclays) may take its place
  await click('aside', '+15 min')
  await new Promise((r) => setTimeout(r, 1500))
  expect(!(await phoneText()).includes('Madison Square Garden lets out'), 'tip came back after 15 min')
  await click('aside', '+15 min')
  await waitText('Madison Square Garden lets out')
  await click('aside', 'Reset')
  await waitText('46 minutes')
})

await step('moving: voice-only screen, no text input', async () => {
  await toggleMoving()
  await waitText('Driving mode')
  const inputs = await page.$$eval('.phone input, .phone textarea', (els) => els.length)
  expect(inputs === 0, `found ${inputs} text inputs while moving`)
})

await step('driving: the event tip is spoken unasked; "no" dismisses it', async () => {
  await page.waitForFunction(() => (window.__voice.spoken.at(-1) ?? '').startsWith('Heads up.'), { timeout: 15000 })
  const said = await spoken()
  expect(said.at(-1).includes('Madison Square Garden') && said.at(-1).endsWith('Want directions? Say yes or no.'), `spoken: ${said.at(-1)}`)
  await waitText('HEADS UP')
  expect((await phoneText()).includes('Start navigation to Madison Square Garden?'), 'confirm should name the venue')
  await shot('2a-driving-heads-up')
  await micOpen()
  await say('no')
  await waitText('OK, not navigating')
  await new Promise((r) => setTimeout(r, 800))
  expect(!(await spoken()).at(-1).startsWith('Heads up.'), 'should not read out the next tip straight away')
})

await step('ask by voice: short spoken answer with confidence and source', async () => {
  await click('.phone', 'Talk to Companion')
  await micOpen()
  await say("Where's busiest in the next hour?")
  await waitText('confidence', 90000)
  const t = await phoneText()
  expect(t.includes('Say “yes” or “no.”'), 'expected a navigation confirmation prompt')
  const said = await spoken()
  expect(said.at(-1)?.endsWith('Start navigation? Say yes or no.'), `spoken: ${said.at(-1)}`)
  await shot('2-driving-voice-answer')
})

await step('unclear reply does nothing and asks again', async () => {
  await micOpen() // the app opened the mic by itself after asking
  await say('maybe later')
  await page.waitForFunction(() => window.__voice.spoken.at(-1) === 'Please say yes or no.', { timeout: 10000 })
  expect((await phoneText()).includes('Say “yes” or “no.”'), 'should still be waiting for yes/no')
})

await step('"no" cancels: no route', async () => {
  await micOpen()
  await say('no')
  await waitText('OK, not navigating')
  await toggleMoving()
  await waitText('today')
  expect(!(await phoneText()).includes('Route to'), 'route drawn after "no"')
})

await step('"yes" starts the route only after spoken confirmation', async () => {
  await toggleMoving()
  await waitText('Driving mode')
  await click('.phone', 'Talk to Companion')
  await micOpen()
  await say("Where's busiest in the next hour?")
  await waitText('Say “yes” or “no.”', 90000)
  await micOpen()
  await say('yes')
  await waitText('is on the map')
  await toggleMoving()
  await waitText('Route to')
  await waitText('today')
  await shot('1b-online-route')
})

await step('break reminder after 4 hours online (10:00 PM)', async () => {
  await click('.phone', 'End')
  await click('aside', '10:00 PM')
  await waitText("You've been online 4h.")
  expect((await phoneText()).includes('Source: your trip records · online since 6:00 PM'), 'break source line')
  await shot('1c-break-reminder')
  await click('.phone', 'Got it')
  await waitGone("You've been online 4h.")
})

await step('tonight: every trip, newest first, with goal presets', async () => {
  await click('.phone', "Today's earnings. Open tonight's trips")
  await waitText('Last trip ·')
  const t = await phoneText()
  expect(t.includes('Goal $200.00'), 'goal card')
  const rows = await page.$$eval('.phone button[aria-label^="Trip "], .phone button[aria-label^="Last trip"]', (b) => b.length)
  expect(rows === 9, `expected 9 trip rows at 10:00 PM, got ${rows}`)
  await click('.phone', '$250')
  await waitText('Goal $250.00')
  await click('.phone', '$200')
  await shot('4-tonight')
})

await step('last trip at 10:00 PM: pay, estimated split, tip not in yet', async () => {
  await click('.phone', 'Last trip')
  await waitText('You earned')
  const t = await phoneText()
  expect(t.includes('$14.81'), 'trip pay')
  expect(t.includes('Estimated split'), 'split must be labelled estimated')
  expect(t.includes('Not in yet'), 'tip not in yet (dropped off under 60 min ago)')
})

await step('"Why less?" is answered from the trip record', async () => {
  await waitText('Why less than your trip before?')
  await waitGone('Checking your trip record', 90000)
  const t = await phoneText()
  expect(/per minute/i.test(t), 'answer should compare pay per minute')
  await shot('3-trip-pay-explained')
})

await step('"This looks wrong" saves feedback on this device', async () => {
  await click('.phone', 'This looks wrong')
  await waitText('What looks wrong?')
  await shot('3b-feedback-form')
  await click('.phone', 'Pay amount')
  await click('.phone', 'Save report')
  await waitText('saved on this device')
  const n = await page.evaluate(() => JSON.parse(localStorage.getItem('shift-companion-feedback') ?? '[]').length)
  expect(n >= 1, 'nothing in localStorage')
  await click('.phone', 'Done')
})

await step('shift recap: pay by hour, best/weakest trip, comparison with past Fridays', async () => {
  await click('.phone', 'Back')
  await waitText('Shift recap')
  await click('.phone', 'Shift recap')
  await waitText('PAY BY HOUR')
  const t = await phoneText()
  expect(t.includes('$149.59'), 'recap total at 10:00 PM')
  expect(t.includes('Best') && t.includes('Weakest'), 'best and weakest trip')
  expect(t.includes('COMPARED WITH PAST FRIDAYS'), 'city comparison')
  await shot('5-shift-recap')
})

await step('plan a shift: busiest hours on past Saturdays (not a forecast)', async () => {
  await click('.phone', 'Back')
  await click('.phone', 'Plan a shift')
  await waitText('BUSIEST HOURS ON PAST SATURDAYS')
  expect((await phoneText()).includes('not a forecast'), 'historical framing')
  await shot('6-plan-a-shift')
})

await step('AI outage: rule-based backup answer, still grounded, clearly labelled', async () => {
  await openSection('Assistant')
  await page.evaluate(() => [...document.querySelectorAll('aside label')].find((l) => l.innerText.includes('Simulate AI outage')).querySelector('input').click())
  await click('.phone', 'Back')
  await click('.phone', 'Back')
  await waitText('today')
  await page.type('.phone input', 'How much have I made tonight?')
  await page.keyboard.press('Enter')
  await waitText('Backup answer')
  const t = await phoneText()
  expect(t.includes("You've made $149.59 on 9 trips"), `backup answer: ${t.slice(-300)}`)
  await shot('7-backup-answer')
  const trace = await page.evaluate(() => document.querySelector('aside').innerText)
  expect(trace.includes('rule-based backup'), 'trace should say rule-based backup')
  await page.evaluate(() => [...document.querySelectorAll('aside label')].find((l) => l.innerText.includes('Simulate AI outage')).querySelector('input').click())
})

await step('metrics: the demo run is counted in the event log', async () => {
  await openSection('Metrics')
  const aside = await page.evaluate(() => document.querySelector('aside').innerText)
  const ev = await page.evaluate(() => JSON.parse(localStorage.getItem('shift-companion-events') ?? '[]').map((e) => e.name))
  for (const n of ['tip_shown', 'tip_dismissed', 'ask', 'confirm', 'route_started', 'break_shown', 'trip_opened', 'feedback_saved']) {
    expect(ev.includes(n), `missing event ${n}`)
  }
  expect(aside.includes('Tip accepted / dismissed') && aside.includes('Clear metrics'), 'metrics panel')
  await shot('8-demo-controls-metrics', 'aside')
})

await step('no page errors', async () => {
  expect(pageErrors.length === 0, pageErrors.join('\n'))
})

console.log(`\n${passed} steps passed${shotsDir ? ` · screenshots in ${shotsDir}` : ''}`)
await browser.close()
