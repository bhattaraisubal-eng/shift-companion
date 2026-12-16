// App-wide state: the simulated world (demo clock, driver, vehicle moving) plus UI state
// that has to survive screen changes (dismissed tips, active route).
import { createContext, useContext, useReducer, type Dispatch, type ReactNode } from 'react'
import type { Action as NavAction } from './api'
import { addMinutes } from './format'

export const DEFAULT_NOW = '2026-11-27T21:20' // Fri 27 Nov 2026, 9:20 PM
export const DEFAULT_DRIVER = 'DRV-001'
export const DISMISS_MINUTES = 30

export type Screen = 'online' | 'shift' | 'trip' | 'recap' | 'plan'
const SCREENS: Screen[] = ['online', 'shift', 'trip', 'recap', 'plan']

export const GOAL_KEY = 'shift-companion-goal'
export const DEFAULT_GOAL = 200
function savedGoal(): number {
  const v = Number(localStorage.getItem(GOAL_KEY))
  return v > 0 ? v : DEFAULT_GOAL
}

export interface AppState {
  now: string
  driverId: string
  moving: boolean
  screen: Screen
  /** trip shown on the trip screen: -1 = last trip, otherwise position in the shift (1 = first) */
  tripIndex: number
  /** tonight's earnings goal in dollars (set by the driver, kept on this device) */
  goal: number
  /** tip key -> demo time it was dismissed */
  dismissed: Record<string, string>
  /** route line on the map; set only after the driver confirms */
  route: NavAction | null
}

export type Msg =
  | { type: 'setNow'; now: string }
  | { type: 'advance'; minutes: number }
  | { type: 'setDriver'; driverId: string; now?: string }
  | { type: 'setMoving'; moving: boolean }
  | { type: 'go'; screen: Screen; tripIndex?: number }
  | { type: 'setGoal'; goal: number }
  | { type: 'dismiss'; key: string }
  | { type: 'navigate'; route: NavAction | null }
  | { type: 'reset' }

function initial(): AppState {
  const q = new URLSearchParams(location.search)
  return {
    now: q.get('now') ?? DEFAULT_NOW,
    driverId: q.get('driver') ?? DEFAULT_DRIVER,
    moving: q.get('moving') === '1',
    screen: SCREENS.find((x) => x === q.get('screen')) ?? 'online',
    tripIndex: -1,
    goal: savedGoal(),
    dismissed: {},
    route: null,
  }
}

function reducer(s: AppState, m: Msg): AppState {
  switch (m.type) {
    case 'setNow':
      return { ...s, now: m.now }
    case 'advance':
      return { ...s, now: addMinutes(s.now, m.minutes) }
    case 'setDriver':
      return { ...s, driverId: m.driverId, now: m.now ?? s.now, route: null, dismissed: {} }
    case 'setMoving':
      return { ...s, moving: m.moving }
    case 'go':
      return { ...s, screen: m.screen, tripIndex: m.tripIndex ?? (m.screen === 'trip' ? s.tripIndex : -1) }
    case 'setGoal':
      localStorage.setItem(GOAL_KEY, String(m.goal))
      return { ...s, goal: m.goal }
    case 'dismiss':
      return { ...s, dismissed: { ...s.dismissed, [m.key]: s.now } }
    case 'navigate':
      return { ...s, route: m.route }
    case 'reset':
      return { ...initial(), now: DEFAULT_NOW, driverId: DEFAULT_DRIVER, moving: false, screen: 'online', goal: s.goal }
  }
}

const Ctx = createContext<{ s: AppState; dispatch: Dispatch<Msg> } | null>(null)

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [s, dispatch] = useReducer(reducer, undefined, initial)
  return <Ctx.Provider value={{ s, dispatch }}>{children}</Ctx.Provider>
}

export function useApp() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside provider')
  return v
}
