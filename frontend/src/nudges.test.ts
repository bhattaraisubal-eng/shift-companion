import { describe, expect, it } from 'vitest'
import type { ShiftState } from './api'
import { BREAK_AFTER_MINUTES, BREAK_KEY, breakDue, duration, goalPace, isHidden, paceLine, visibleTip } from './nudges'
import { nextWeekday } from './screens/PlanScreen'

const st = (over: Partial<ShiftState> = {}): ShiftState => ({
  online: true, online_time: '4h 5m', online_minutes: 245, trips: 9, driver_pay: 150, current_zone_id: 1, current_zone: 'X', ...over,
})

describe('goal pace', () => {
  it('works out what is left and the time at tonight\'s pace, rounded to 5 min', () => {
    const p = goalPace(200, 116.6, 34.98)
    expect(p.remaining).toBe(83.4)
    expect(p.minutesToGo).toBe(145) // 83.4 / 34.98 h = 143 min -> 145
    expect(paceLine(p)).toBe("$83.40 to go · about 2h 25m at tonight's $34.98/hr")
  })
  it('says when the goal is reached', () => {
    const p = goalPace(100, 116.6, 34.98)
    expect(p.reached).toBe(true)
    expect(p.progress).toBe(1)
    expect(paceLine(p)).toBe('Goal reached · $16.60 over')
  })
  it('gives no time estimate without a pay rate', () => {
    expect(goalPace(200, 0, null).minutesToGo).toBeNull()
    expect(paceLine(goalPace(200, 0, null))).toBe('$200.00 to go')
  })
  it('formats durations', () => {
    expect(duration(145)).toBe('2h 25m')
    expect(duration(60)).toBe('1h')
    expect(duration(25)).toBe('25m')
  })
})

describe('break reminder', () => {
  const now = '2026-11-27T22:00'
  it('is due after the threshold while online', () => {
    expect(breakDue(st({ online_minutes: BREAK_AFTER_MINUTES }), {}, now)).toBe(true)
    expect(breakDue(st({ online_minutes: BREAK_AFTER_MINUTES - 1 }), {}, now)).toBe(false)
    expect(breakDue(st({ online: false }), {}, now)).toBe(false)
  })
  it('"Got it" hides it for an hour, tips only for 30 minutes', () => {
    const d = { [BREAK_KEY]: '2026-11-27T21:20', 'event:X': '2026-11-27T21:20' }
    expect(isHidden(BREAK_KEY, d, '2026-11-27T22:19')).toBe(true)
    expect(isHidden(BREAK_KEY, d, '2026-11-27T22:20')).toBe(false)
    expect(isHidden('event:X', d, '2026-11-27T21:50')).toBe(false)
  })
})

describe('visible tip', () => {
  const tip = (key: string) => ({ key }) as never
  it('skips dismissed tips and falls back to the next one', () => {
    expect(visibleTip([tip('a'), tip('b')], { a: '2026-11-27T21:20' }, '2026-11-27T21:30')).toEqual({ key: 'b' })
    expect(visibleTip([tip('a')], { a: '2026-11-27T21:20' }, '2026-11-27T21:30')).toBeNull()
  })
})

describe('planner', () => {
  it('defaults to the day after the demo clock', () => {
    expect(nextWeekday('2026-11-27T21:20')).toBe('Saturday') // Friday -> Saturday
    expect(nextWeekday('2026-11-29T10:00')).toBe('Monday')   // Sunday -> Monday
  })
})

import { summarize, type LoggedEvent } from './metrics'

describe('metrics summary', () => {
  const ev = (name: LoggedEvent['name'], props: Record<string, unknown> = {}): LoggedEvent => ({ name, props, at: 0 })
  it('computes the experiment metrics from the event log', () => {
    const m = summarize([
      ev('tip_shown', { surface: 'map' }), ev('tip_shown', { surface: 'voice' }), ev('tip_accepted'), ev('tip_dismissed'),
      ev('ask', { via: 'voice', mode: 'model', grounded: true, latency_ms: 4000 }),
      ev('ask', { via: 'text', mode: 'model', grounded: true, cached: true, latency_ms: 9000, follow_up: true }),
      ev('ask', { via: 'voice', mode: 'rules', grounded: true }),
      ev('confirm', { answer: 'yes' }), ev('confirm', { answer: 'unclear' }),
    ])
    expect(m.tipsShown).toBe(2)
    expect(m.spokenNudges).toBe(1)
    expect(m.tipAcceptRate).toBe(0.5)
    expect(m.voiceShare).toBeCloseTo(2 / 3)
    expect(m.followUpShare).toBeCloseTo(1 / 3)
    expect(m.rulesFallbackRate).toBeCloseTo(1 / 3)
    expect(m.cacheHitRate).toBeCloseTo(1 / 3)
    expect(m.medianLatencyMs).toBe(4000) // cached replays don't count toward model latency
    expect([m.confirmYes, m.confirmNo, m.confirmUnclear]).toEqual([1, 0, 1])
  })
  it('has no rates before anything happens', () => {
    expect(summarize([]).tipAcceptRate).toBeNull()
  })
})

describe('metrics: tip impressions', () => {
  it('counts a tip once per surface, however often the map re-shows it', () => {
    const e = (props: Record<string, unknown>) => ({ name: 'tip_shown' as const, props, at: 0 })
    const m = summarize([e({ key: 'a', surface: 'map' }), e({ key: 'a', surface: 'map' }), e({ key: 'a', surface: 'voice' }), e({ key: 'b', surface: 'map' })])
    expect(m.tipsShown).toBe(3)
  })
})
