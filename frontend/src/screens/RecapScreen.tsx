// Shift recap: totals, pay by hour, best and weakest trip, and how tonight compares with
// what trips paid on past same weekdays at the same hours.
import { useEffect, useState } from 'react'
import { api, type Recap, type TripView } from '../api'
import { Header, SourceLine, sectionLabel, surface } from '../components/Header'
import { Chevron } from '../components/Icons'
import { ConfidenceTag } from '../components/Tags'
import { clock, money } from '../format'
import { useApp } from '../state'
import { duration } from '../nudges'

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700 }}>{value}</div>
    </div>
  )
}

export default function RecapScreen() {
  const { s, dispatch } = useApp()
  const [r, setR] = useState<Recap | null>(null)

  useEffect(() => {
    let live = true
    api.recap(s.now, s.driverId).then((x) => live && setR(x)).catch(() => {})
    return () => { live = false }
  }, [s.now, s.driverId])

  const sum = r?.summary
  const maxPay = Math.max(1, ...(r?.by_hour.map((h) => h.driver_pay) ?? [1]))
  const openTrip = (t: TripView) => dispatch({ type: 'go', screen: 'trip', tripIndex: t.position_in_shift === r?.trips ? -1 : t.position_in_shift })

  const tripRow = (label: string, t: TripView, color: string) => (
    <button onClick={() => openTrip(t)} aria-label={`${label}: trip ${t.position_in_shift}`}
      style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'transparent', border: 0, padding: '6px 0', color: 'var(--text)', fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer', minHeight: 44 }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color }}>{label}</div>
        <div style={{ fontSize: 14 }}>{clock(t.dropoff_time)} · {t.pickup_zone} → {t.dropoff_zone}</div>
        <div style={{ fontSize: 13, color: 'var(--text-2)' }}>{money(t.driver_pay)} · {t.minutes} min · {money(t.pay_per_minute ?? 0)}/min</div>
      </div>
      <Chevron size={14} color="var(--text-2)" />
    </button>
  )

  return (
    <div className="phone" style={{ padding: '24px 20px', gap: 18, overflowY: 'auto' }}>
      <Header title={sum?.online ? 'Shift recap · so far' : 'Shift recap'} onBack={() => dispatch({ type: 'go', screen: 'shift' })} />

      {r && !r.trips && <div style={{ color: 'var(--text-2)', fontSize: 15 }}>No completed trips on this shift yet.</div>}

      {r && sum && r.trips > 0 && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontSize: 14, color: 'var(--text-2)' }}>{sum.online ? 'Earned so far' : 'You earned'}</div>
            <div style={{ fontSize: 44, fontWeight: 700 }}>{money(sum.driver_pay)}</div>
          </div>

          <div style={{ ...surface, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Stat label="Trips" value={String(r.trips)} />
            <Stat label="Online" value={sum.online_time ? duration(sum.online_minutes) : '—'} />
            <Stat label="Per online hour" value={sum.pay_per_online_hour ? money(sum.pay_per_online_hour) : '—'} />
            <Stat label={sum.trips_with_tip_pending ? `Tips (${sum.trips_with_tip_pending} not in yet)` : 'Tips'} value={money(sum.tips ?? 0)} />
          </div>

          <div style={surface}>
            <div style={sectionLabel}>Pay by hour</div>
            {r.by_hour.map((h) => (
              <div key={h.hour} style={{ display: 'grid', gridTemplateColumns: '78px 1fr 64px', alignItems: 'center', gap: 10, fontSize: 13 }}>
                <span style={{ color: 'var(--text-2)' }}>{h.label}</span>
                <div style={{ height: 8, borderRadius: 999, background: 'var(--border)' }}>
                  <div style={{ width: `${(h.driver_pay / maxPay) * 100}%`, height: '100%', borderRadius: 999, background: 'var(--accent)' }} />
                </div>
                <span style={{ textAlign: 'right', fontWeight: 600 }}>{money(h.driver_pay)}</span>
              </div>
            ))}
            <div style={{ fontSize: 12, color: 'var(--text-2)' }}>By pickup time · {r.by_hour.map((h) => `${h.trips}`).join(' / ')} trips</div>
          </div>

          <div style={{ ...surface, gap: 6 }}>
            <div style={sectionLabel}>Best and weakest trip · pay per minute</div>
            {r.best_trip && tripRow('Best', r.best_trip, 'var(--accent)')}
            {r.weakest_trip && r.weakest_trip.position_in_shift !== r.best_trip?.position_in_shift && tripRow('Weakest', r.weakest_trip, 'var(--warning)')}
          </div>

          {r.city && r.yours && r.city.sample_trips > 0 && (
            <div style={surface}>
              <div style={sectionLabel}>Compared with past {r.city.weekday}s</div>
              <div style={{ fontSize: 15, lineHeight: 1.5 }}>
                Your trips paid <b>{money(r.yours.pay_per_trip_hour ?? 0)}</b> per hour on trip.
                Trips on past {r.city.weekday}s, {r.city.hours}, paid <b>{money(r.city.pay_per_trip_hour ?? 0)}</b>.
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-2)' }}>
                Average per trip: {money(r.yours.avg_driver_pay)} for you, {money(r.city.avg_driver_pay ?? 0)} for those trips.
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <ConfidenceTag value={r.city.confidence} />
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{r.city.sample_trips.toLocaleString()} trips over {r.city.days} {r.city.weekday}s</span>
              </div>
            </div>
          )}
          <SourceLine>Source: {r.source}</SourceLine>
        </>
      )}
    </div>
  )
}
