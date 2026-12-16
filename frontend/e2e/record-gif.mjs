// Records the demo path as an animated GIF for the README (docs/demo.gif).
// Drives the running app (make dev) in headless Chrome with the scriptable voice, like
// demo-path.mjs. Answers replay from the cache when the same question was asked before.
//
//   npm run gif
import { writeFileSync } from 'node:fs'
import gifenc from 'gifenc'
const { GIFEncoder, applyPalette, quantize } = gifenc
import { PNG } from 'pngjs'
import puppeteer from 'puppeteer-core'

const OUT = process.argv[2] ?? '../docs/demo.gif'
const BASE = process.env.APP_URL ?? 'http://localhost:5173/'
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const SCALE = 0.72 // 390 px phone -> ~280 px wide GIF
const FRAME_MS = 200

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 760, height: 900, deviceScaleFactor: SCALE } })
const page = await browser.newPage()
await page.goto(`${BASE}?fakevoice=1`, { waitUntil: 'networkidle0' })
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'networkidle0' })
// Freeze looping animations (driver pulse, voice bars) so static moments compress to one frame.
await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' })

const frames = [] // { png: Buffer, ms }
async function grab() {
  const png = Buffer.from(await (await page.$('.phone')).screenshot())
  const last = frames.at(-1)
  if (last && last.png.equals(png)) last.ms += FRAME_MS // static: lengthen the frame instead
  else frames.push({ png, ms: FRAME_MS })
}
/** Record for `ms`, optionally until `until()` is true (then `after` ms more). */
async function rec(ms, until, after = 0) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms || (until && !(await until()))) {
    await grab()
    await new Promise((r) => setTimeout(r, FRAME_MS / 2))
    if (Date.now() - t0 > 90000) break
  }
  if (after) await rec(after)
}
const has = (t) => () => page.evaluate((x) => document.querySelector('.phone')?.innerText.includes(x), t)
const tilesLoaded = () => page.evaluate(() => ![...document.querySelectorAll('.leaflet-tile')].some((t) => !t.classList.contains('leaflet-tile-loaded')))
const click = (scope, label) => page.evaluate((sc, l) => {
  const b = [...document.querySelectorAll(`${sc} button`)].find((x) => x.innerText.trim().startsWith(l) || x.getAttribute('aria-label') === l)
  b.click()
}, scope, label)
const say = (t) => page.evaluate((x) => window.__voice.say(x), t)
const micOpen = () => page.waitForFunction(() => window.__voice.listening(), { timeout: 30000 })
const moving = () => page.click('aside input[type=checkbox]')

// 1. Map at 9:20 PM with the proactive tip.
await page.waitForFunction(() => document.querySelector('.phone').innerText.includes('lets out'))
await page.waitForFunction(() => ![...document.querySelectorAll('.leaflet-tile')].some((t) => !t.classList.contains('leaflet-tile-loaded')), { timeout: 10000 }).catch(() => {})
await rec(3200, tilesLoaded)

// 2. Start driving: the tip is spoken; say "no".
await moving()
await rec(2600, has('HEADS UP'), 2200)
await micOpen()
await say('no')
await rec(1200, has('OK, not navigating'), 800)

// 3. Ask by voice; answer + confirmation; say "yes".
await click('.phone', 'Talk to Companion')
await micOpen()
await say("Where's busiest in the next hour?")
await rec(800, has('confidence'), 3400)
await micOpen()
await say('yes')
await rec(600, has('is on the map'), 1600)

// 4. Stop driving: the route along streets.
await moving()
await rec(1200, async () => (await has('Route to')()) && (await tilesLoaded()), 2600)

// 5. 10:00 PM: last trip and "why less?".
await click('.phone', 'End')
await click('aside', '10:00 PM')
await page.waitForFunction(() => !document.querySelector('.phone').innerText.includes('$116.60 today'))
await click('.phone', 'Got it')
await click('.phone', "Today's earnings. Open tonight's trips")
await rec(1600, has('Last trip ·'))
await click('.phone', 'Last trip')
await rec(800, async () => (await has('You earned')()) && !(await has('Checking your trip record')()), 4200)

await browser.close()

// Encode: one palette per frame (256 colours), dimensions from the first frame.
const first = PNG.sync.read(frames[0].png)
const gif = GIFEncoder()
for (const f of frames) {
  const { data, width, height } = PNG.sync.read(f.png)
  if (width !== first.width || height !== first.height) continue
  const palette = quantize(data, 256)
  gif.writeFrame(applyPalette(data, palette), width, height, { palette, delay: f.ms })
}
gif.finish()
writeFileSync(OUT, gif.bytes())
if (process.env.DUMP) for (const i of [0, 8, 16, 24, 32, 40, 48]) if (frames[i]) writeFileSync(`${process.env.DUMP}/f${i}.png`, frames[i].png)
console.log(`${frames.length} frames · ${first.width}×${first.height} · ${(gif.bytes().length / 1e6).toFixed(1)} MB · ${(frames.reduce((a, f) => a + f.ms, 0) / 1000).toFixed(0)} s → ${OUT}`)
