// Proactive nudges: the earnings goal pace, the break reminder and which tip to show.
// Plain rules, no LLM. Every number shown comes from the shift record or the driver's goal.
import { useEffect, useState } from 'react'
import { api, type ShiftState, type Tip } from './api'
import { minutesBetween, money } from './format'
import { DISMISS_MINUTES, useApp } from './state'

/** Suggest a break after this long online (product rule, not data). */
export const BREAK_AFTER_MINUTES = 240
/** "Got it" on the break reminder hides it for this long. */
export const BREAK_SNOOZE_MINUTES = 60
export const BREAK_KEY = 'break'

export interface GoalPace {
  goal: number
  earned: number
  remaining: number
  /** 0..1 */
  progress: number
  reached: boolean
  /** minutes to reach the goal at tonight's pay per online hour, rounded to 5; null if unknown */
  minutesToGo: number | null
  perHour: number | null
}

export function goalPace(goal: number, earned: number, perHour: number | null | undefined): GoalPace {
  const remaining = Math.max(0, Math.round((goal - earned) * 100) / 100)
  const reached = earned >= goal
  const rate = perHour && perHour > 0 ? perHour : null
  const minutesToGo = reached || !rate ? null : Math.max(5, Math.round((remaining / rate) * 60 / 5) * 5)
  return { goal, earned, remaining, progress: Math.min(1, goal > 0 ? earned / goal : 0), reached, minutesToGo, perHour: rate }
}

export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`
}

export function paceLine(p: GoalPace): string {
  if (p.reached) return `Goal reached · ${money(p.earned - p.goal)} over`
  if (p.minutesToGo === null) return `${money(p.remaining)} to go`
  return `${money(p.remaining)} to go · about ${duration(p.minutesToGo)} at tonight's ${money(p.perHour!)}/hr`
}

/** Where a tip's route goes, named the way the tip names it (the venue for an event,
 *  not its taxi zone: "Madison Square Garden", not "Penn Station/Madison Sq West"). */
export function tipDestination(tip: Tip): { type: 'navigate'; zone_id: number; zone: string } {
  const venue = tip.kind === 'event' ? tip.label.replace(/^Event · /, '') : null
  return { type: 'navigate', zone_id: tip.zone_id, zone: venue ?? tip.zone }
}

export function isHidden(key: string, dismissed: Record<string, string>, now: string): boolean {
  const at = dismissed[key]
  const snooze = key === BREAK_KEY ? BREAK_SNOOZE_MINUTES : DISMISS_MINUTES
  return !!at && minutesBetween(at, now) < snooze
}

export function breakDue(state: ShiftState | null, dismissed: Record<string, string>, now: string): boolean {
  return !!state?.online && state.online_minutes >= BREAK_AFTER_MINUTES && !isHidden(BREAK_KEY, dismissed, now)
}

export function visibleTip(tips: Tip[], dismissed: Record<string, string>, now: string): Tip | null {
  return tips.find((t) => !isHidden(t.key, dismissed, now)) ?? null
}

export function breakText(state: ShiftState): { headline: string; spoken: string } {
  const t = duration(state.online_minutes)
  return {
    headline: `You've been online ${t}.`,
    spoken: `You've been online ${t}. When it's safe, think about a short break.`,
  }
}

/** While driving, wait at least this long (demo time) between spoken tips. */
export const SPOKEN_TIP_GAP_MINUTES = 10

/** Shift state and tip candidates for the demo clock, shared by the map and driving screens. */
export function useShiftData() {
  const { s } = useApp()
  const [state, setState] = useState<ShiftState | null>(null)
  const [tips, setTips] = useState<Tip[]>([])
  useEffect(() => {
    let live = true
    api.state(s.now, s.driverId).then((st) => live && setState(st)).catch(() => {})
    api.proactive(s.now, s.driverId).then((pr) => live && setTips(pr.tips)).catch(() => live && setTips([]))
    return () => { live = false }
  }, [s.now, s.driverId])
  return {
    state,
    tips,
    tip: visibleTip(tips, s.dismissed, s.now),
    breakDue: breakDue(state, s.dismissed, s.now),
    pace: state && (state.online || state.trips) ? goalPace(s.goal, state.driver_pay, state.pay_per_online_hour) : null,
  }
}
export type ShiftData = ReturnType<typeof useShiftData>
