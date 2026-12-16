// Typed client for the FastAPI backend (proxied at /api by Vite).
import { track } from './metrics'

export type Confidence = 'High' | 'Medium' | 'Low' | 'None'

export interface ShiftState {
  online: boolean
  online_time?: string
  online_minutes: number
  trips: number
  driver_pay: number
  tips?: number
  trips_with_tip_pending?: number
  pay_per_online_hour?: number | null
  online_since?: string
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
  pickup_zone_id?: number
  dropoff_zone_id?: number
}

export interface Recap {
  summary: ShiftState
  trips: number
  best_trip: TripView | null
  weakest_trip: TripView | null
  by_hour: { hour: number; label: string; trips: number; driver_pay: number }[]
  yours?: { avg_driver_pay: number; pay_per_trip_hour: number | null }
  city: {
    weekday: string; hours: string; days: number; sample_trips: number; confidence: Confidence
    avg_driver_pay: number | null; pay_per_trip_hour: number | null
  } | null
  source: string
}

export interface PlanHour {
  hour: number
  label: string
  avg_pickups: number
  pay_per_trip_hour: number | null
  top_zone_id: number | null
  top_zone: string | null
  top_zone_avg_pickups: number | null
  sample_trips: number
  confidence: Confidence
}

export interface Plan {
  weekday: string
  days: number
  hours: PlanHour[]
  best_hours: number[]
  source: string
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
  /** 'model' normally; 'rules' when the model was unavailable and a rule-based answer was used */
  mode?: 'model' | 'rules'
  cached?: boolean
  fallback_reason?: string
  tool_calls: { name: string; input: unknown; output?: unknown; error?: string }[]
}

export interface Driver {
  driver_id: string
  trips: number
  first_request: string
  last_dropoff: string
}

/** Recent turns, sent with each question so follow-ups ("how far is it?") make sense.
 *  The backend treats them as context only: any number must come from a fresh tool call. */
export interface Turn { q: string; a: string }
let history: Turn[] = []
export const resetHistory = () => { history = [] }
const HISTORY_TURNS = 3

/** Demo control: pretend the model is down, to show the rule-based fallback. */
let simulateOutage = false
export const setSimulateOutage = (on: boolean) => { simulateOutage = on }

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
  trips: (now: string, driver_id: string) => get<{ trips: TripView[]; source: string }>('/trips', { now, driver_id }),
  recap: (now: string, driver_id: string) => get<Recap>('/recap', { now, driver_id }),
  plan: (now: string, weekday: string) => get<Plan>('/plan', { now, weekday }),
  async ask(body: { question: string; now: string; driver_id: string; moving: boolean; screen: string },
    via: 'voice' | 'text' | 'auto' = 'text'): Promise<AskResult> {
    const followUp = history.length > 0
    const r = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, history: history.slice(-HISTORY_TURNS), simulate_outage: simulateOutage }),
    })
    if (!r.ok) {
      const detail = await r.json().catch(() => ({}))
      throw new Error(detail.detail ?? `HTTP ${r.status}`)
    }
    const result: AskResult = await r.json()
    track('ask', { via, moving: body.moving, screen: body.screen, mode: result.mode ?? 'model', cached: !!result.cached,
      grounded: result.grounded, retried: result.retried, fell_back: result.fell_back, latency_ms: result.latency_ms, follow_up: followUp })
    if (!result.fell_back && result.mode !== 'rules') history = [...history, { q: body.question, a: result.answer }].slice(-HISTORY_TURNS)
    // The dev panel listens for this to show the last turn's trace (tools, checks, latency).
    window.dispatchEvent(new CustomEvent('ask-result', { detail: result }))
    return result
  },
}
