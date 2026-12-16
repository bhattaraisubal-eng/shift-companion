// Product instrumentation: a small event log kept on this device, and the metrics the
// experiment plan (docs/PRODUCT.md) uses. In production these events would go to the
// analytics pipeline; here they stay in localStorage and show in the demo controls.

export type EventName =
  | 'tip_shown'      // { key, kind, surface: 'map' | 'voice' }
  | 'tip_accepted'   // { key, surface }
  | 'tip_dismissed'  // { key, surface }
  | 'break_shown'    // { surface }
  | 'break_ack'
  | 'ask'            // { via, moving, screen, mode, cached, grounded, retried, fell_back, latency_ms, follow_up }
  | 'confirm'        // { answer: 'yes' | 'no' | 'unclear', proactive }
  | 'route_started'  // { from: 'tip' | 'answer' | 'voice' }
  | 'trip_opened'    // { index }
  | 'feedback_saved' // { reason }
  | 'goal_set'       // { goal }

export interface LoggedEvent { name: EventName; props: Record<string, unknown>; at: number }

export const EVENTS_KEY = 'shift-companion-events'
const MAX_EVENTS = 2000

export function loadEvents(): LoggedEvent[] {
  try {
    return JSON.parse(localStorage.getItem(EVENTS_KEY) ?? '[]')
  } catch {
    return []
  }
}

export function track(name: EventName, props: Record<string, unknown> = {}) {
  try {
    const all = [...loadEvents(), { name, props, at: Date.now() }].slice(-MAX_EVENTS)
    localStorage.setItem(EVENTS_KEY, JSON.stringify(all))
    window.dispatchEvent(new CustomEvent('metrics'))
  } catch {
    // Analytics must never break the app.
  }
}

export function clearEvents() {
  localStorage.removeItem(EVENTS_KEY)
  window.dispatchEvent(new CustomEvent('metrics'))
}

const rate = (n: number, d: number) => (d ? n / d : null)

function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** The numbers the experiment plan tracks. Rates are null until there is something to divide. */
export function summarize(events: LoggedEvent[]) {
  const by = (n: EventName) => events.filter((e) => e.name === n)
  // A tip counts once per place it appeared (map card or spoken), however often the map re-shows it.
  const once = (xs: LoggedEvent[]) => [...new Map(xs.map((e) => [`${e.props.key}|${e.props.surface}`, e])).values()]
  const shown = once(by('tip_shown'))
  const accepted = once(by('tip_accepted'))
  const dismissed = once(by('tip_dismissed'))
  const asks = by('ask')
  const modelAsks = asks.filter((e) => e.props.mode === 'model' && !e.props.cached)
  const confirms = by('confirm')
  const spokenNudges = shown.filter((e) => e.props.surface === 'voice').length + by('break_shown').filter((e) => e.props.surface === 'voice').length
  return {
    tipsShown: shown.length,
    tipAcceptRate: rate(accepted.length, shown.length),
    tipDismissRate: rate(dismissed.length, shown.length),
    asks: asks.length,
    voiceShare: rate(asks.filter((e) => e.props.via === 'voice').length, asks.length),
    followUpShare: rate(asks.filter((e) => e.props.follow_up).length, asks.length),
    groundedRate: rate(asks.filter((e) => e.props.grounded).length, asks.length),
    noDataRate: rate(asks.filter((e) => e.props.fell_back).length, asks.length),
    rulesFallbackRate: rate(asks.filter((e) => e.props.mode === 'rules').length, asks.length),
    cacheHitRate: rate(asks.filter((e) => e.props.cached).length, asks.length),
    medianLatencyMs: median(modelAsks.map((e) => Number(e.props.latency_ms) || 0)),
    confirmYes: confirms.filter((e) => e.props.answer === 'yes').length,
    confirmNo: confirms.filter((e) => e.props.answer === 'no').length,
    confirmUnclear: confirms.filter((e) => e.props.answer === 'unclear').length,
    spokenNudges,
    routes: by('route_started').length,
    feedback: by('feedback_saved').length,
  }
}
export type Summary = ReturnType<typeof summarize>
