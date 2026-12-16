// Display helpers. They only format numbers that came from the API; they never compute new ones.

export const money = (x: number) => `$${x.toFixed(2)}`

/** "2026-11-27 21:42" or ISO -> "9:42 PM" */
export function clock(ts: string): string {
  const d = new Date(ts.replace(' ', 'T'))
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

/** Local datetime without seconds, as the backend expects: 2026-11-27T21:20 */
export function isoMinutes(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function addMinutes(iso: string, minutes: number): string {
  const d = new Date(iso)
  d.setMinutes(d.getMinutes() + minutes)
  return isoMinutes(d)
}

export function minutesBetween(a: string, b: string): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 60000
}

export function dayClock(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

/** Backend source line -> the mockup's tag style.
 *  "past trip records: past Friday trips, 9–10 PM (3 Fridays)" -> "From past Friday trips, 9–10 PM" */
export function sourceTag(source: string | null): string | null {
  if (!source) return null
  const parts = source.split(' · ').map((p) => {
    const m = p.match(/^past trip records: past (.+?)(?: \(\d+ \w+\))?$/)
    return m ? `past ${m[1]}` : p
  })
  return 'From ' + parts.join(' · ')
}

/** Split an answer into a short headline (first sentence) and the rest, for the driving card. */
export function splitHeadline(text: string): [string, string] {
  const m = text.match(/^(.+?[.!?])(\s+|$)([\s\S]*)$/)
  if (!m || m[1].length > 60) return ['', text]
  return [m[1], m[3]]
}
