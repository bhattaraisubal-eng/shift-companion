// Plan a shift: for a chosen weekday, the busiest hours and the busiest zone each hour,
// from past trips before the demo clock. Historical, not a forecast.
import { useEffect, useState } from 'react'
import { api, type Plan } from '../api'
import { Header, SourceLine, sectionLabel, surface } from '../components/Header'
import { ConfidenceTag } from '../components/Tags'
import { money } from '../format'
import { useApp } from '../state'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/** Tomorrow's weekday for the demo clock: planning the next shift is the common case. */
export function nextWeekday(now: string): string {
  const d = new Date(now)
  return DAYS[(d.getDay() + 6 + 1) % 7] // JS: Sunday = 0
}

export default function PlanScreen() {
  const { s, dispatch } = useApp()
  const [day, setDay] = useState(() => nextWeekday(s.now))
  const [plan, setPlan] = useState<Plan | null>(null)

  useEffect(() => {
    let live = true
    setPlan(null)
    api.plan(s.now, day).then((p) => live && setPlan(p)).catch(() => {})
    return () => { live = false }
  }, [s.now, day])

  const max = Math.max(1, ...(plan?.hours.map((h) => h.avg_pickups) ?? [1]))
  const best = plan?.best_hours.map((h) => plan.hours[h]) ?? []

  return (
    <div className="phone" style={{ padding: '24px 20px', gap: 16, overflowY: 'auto' }}>
      <Header title="Plan a shift" onBack={() => dispatch({ type: 'go', screen: 'shift' })} />

      <div style={{ display: 'flex', gap: 6 }} role="group" aria-label="Weekday">
        {DAYS.map((d) => (
          <button key={d} onClick={() => setDay(d)} aria-pressed={day === d} aria-label={d}
            style={{ flex: 1, height: 44, borderRadius: 999, fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer', padding: 0,
              border: day === d ? 0 : '1px solid var(--border)', background: day === d ? 'var(--accent)' : 'transparent',
              color: day === d ? 'var(--on-accent)' : 'var(--text)' }}>
            {d.slice(0, 2)}
          </button>
        ))}
      </div>

      {plan && plan.days === 0 && (
        <div style={{ color: 'var(--text-2)', fontSize: 15 }}>I don't have data on past {day}s yet.</div>
      )}

      {plan && plan.days > 0 && (
        <>
          <div style={surface}>
            <div style={sectionLabel}>Busiest hours on past {day}s</div>
            {best.map((h) => (
              <div key={h.hour} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 700 }}>
                  <span>{h.label}</span>
                  <span>{h.pay_per_trip_hour ? `${money(h.pay_per_trip_hour)}/trip-hr` : ''}</span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
                  About {Math.round(h.avg_pickups)} pickups across the city · busiest: {h.top_zone}, about {Math.round(h.top_zone_avg_pickups ?? 0)} an hour
                </div>
              </div>
            ))}
            {best[0] && <div><ConfidenceTag value={best[0].confidence} /></div>}
          </div>

          <div style={{ ...surface, gap: 6 }}>
            <div style={{ ...sectionLabel, marginBottom: 4 }}>Every hour · average pickups</div>
            {plan.hours.map((h) => (
              <div key={h.hour} style={{ display: 'grid', gridTemplateColumns: '86px 1fr 46px', alignItems: 'center', gap: 8, fontSize: 12, minHeight: 22 }}
                title={h.top_zone ? `Busiest: ${h.top_zone}` : undefined}>
                <span style={{ color: plan.best_hours.includes(h.hour) ? 'var(--accent)' : 'var(--text-2)', fontWeight: plan.best_hours.includes(h.hour) ? 700 : 400 }}>{h.label}</span>
                <div style={{ height: 8, borderRadius: 999, background: 'var(--border)' }}>
                  <div style={{ width: `${(h.avg_pickups / max) * 100}%`, height: '100%', borderRadius: 999,
                    background: plan.best_hours.includes(h.hour) ? 'var(--accent)' : '#5B6577' }} />
                </div>
                <span style={{ textAlign: 'right' }}>{Math.round(h.avg_pickups)}</span>
              </div>
            ))}
          </div>
          <SourceLine>Source: {plan.source} · past {day}s, not a forecast</SourceLine>
        </>
      )}
    </div>
  )
}
