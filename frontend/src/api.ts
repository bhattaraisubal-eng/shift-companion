// Typed client for the FastAPI backend (proxied at /api by Vite).

export type Confidence = 'High' | 'Medium' | 'Low' | 'None'

export interface ShiftState {
  online: boolean
  online_time?: string
  online_minutes: number
  trips: number
  driver_pay: number
  tips?: number
  current_zone_id: number | null
  current_zone: string | null
  last_dropoff_time?: string | null
  note?: string
}

export interface MapZone {
  zone_id: number
  zone: string
  borough: string
  lat: number
  lon: number
  avg_pickups: number
  sample_trips: number
  confidence: Confidence
  profile: string
}

export interface MapLayer {
  weekday: string
  hour: number
  zones: MapZone[]
  source: string
}

export interface Tip {
  key: string
  kind: 'event' | 'zone'
  zone_id: number
  zone: string
  label: string
  headline: string
  detail: string
  confidence: Confidence
  sample_trips: number
  source: string
}

export interface TripView {
  position_in_shift: number
  pickup_time: string
  dropoff_time: string
  pickup_zone: string
  dropoff_zone: string
  miles: number
  minutes: number
  driver_pay: number
  est_time_pay: number
  est_distance_pay: number
  wait_minutes_at_pickup: number
  tip: number | null
  tip_status: 'in' | 'not_in_yet'
  pay_per_minute: number | null
}

export interface TripExplained {
  trip: TripView | null
  previous_trip: TripView | null
  deltas: Record<string, number | null> | null
  completed_trips: number
}

export interface Action {
  type: 'navigate'
  zone_id: number
  zone: string
}

export interface AskResult {
  question: string
  answer: string
  confidence: Confidence
  source: string | null
  action: Action | null
  out_of_scope: boolean
  grounded: boolean
  retried: boolean
  fell_back: boolean
  latency_ms: number
  tool_calls: { name: string; input: unknown; output?: unknown; error?: string }[]
}

export interface Driver {
  driver_id: string
  trips: number
  first_request: string
  last_dropoff: string
}

async function get<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))
  const r = await fetch(`/api${path}?${qs}`)
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`)
  return r.json()
}

export const api = {
  defaults: () => get<{ now: string; driver_id: string }>('/defaults'),
  drivers: () => get<Driver[]>('/drivers'),
  state: (now: string, driver_id: string) => get<ShiftState>('/state', { now, driver_id }),
  map: (now: string) => get<MapLayer>('/map', { now }),
  proactive: (now: string, driver_id: string) => get<{ tips: Tip[] }>('/proactive', { now, driver_id }),
  trip: (now: string, driver_id: string, index = -1) => get<TripExplained>('/trip', { now, driver_id, index }),
  async ask(body: { question: string; now: string; driver_id: string; moving: boolean; screen: string }): Promise<AskResult> {
    const r = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!r.ok) {
      const detail = await r.json().catch(() => ({}))
      throw new Error(detail.detail ?? `HTTP ${r.status}`)
    }
    const result: AskResult = await r.json()
    // The dev panel listens for this to show the last turn's trace (tools, checks, latency).
    window.dispatchEvent(new CustomEvent('ask-result', { detail: result }))
    return result
  },
}
