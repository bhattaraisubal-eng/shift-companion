// Tonight: shift totals, earnings goal, and every trip so far (tap one for its pay breakdown).
import { useEffect, useState } from 'react'
import { api, type TripView } from '../api'
import { Header, SourceLine, secondaryBtn, sectionLabel, surface } from '../components/Header'
import { Chevron } from '../components/Icons'
import { clock, money } from '../format'
import { paceLine, type ShiftData } from '../nudges'
import { useApp } from '../state'
import { track } from '../metrics'

const GOALS = [150, 200, 250, 300]

export default function ShiftScreen({ shift }: { shift: ShiftData }) {
  const { s, dispatch } = useApp()
  const { state, pace } = shift
  const [trips, setTrips] = useState<TripView[] | null>(null)

  useEffect(() => {
    let live = true
    api.trips(s.now, s.driverId).then((r) => live && setTrips(r.trips)).catch(() => live && setTrips([]))
    return () => { live = false }
  }, [s.now, s.driverId])

  return (
    <div className="phone" style={{ padding: '24px 20px', gap: 18, overflowY: 'auto' }}>
      <Header title="Tonight" onBack={() => dispatch({ type: 'go', screen: 'online' })} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ fontSize: 14, color: 'var(--text-2)' }}>You earned</div>
        <div style={{ fontSize: 44, fontWeight: 700 }}>{state ? money(state.driver_pay) : '…'}</div>
        {state && (
          <div style={{ fontSize: 14, color: 'var(--text-2)' }}>
            {state.trips} trips{state.online_time ? ` · ${state.online_time} online` : ''}
            {state.pay_per_online_hour ? ` · ${money(state.pay_per_online_hour)}/hr` : ''}
            {state.tips !== undefined ? ` · tips ${money(state.tips)}` : ''}
            {state.trips_with_tip_pending ? ` (${state.trips_with_tip_pending} not in yet)` : ''}
          </div>
        )}
      </div>

      <div style={surface}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>Goal {money(s.goal)}</span>
          {pace && <span style={{ fontSize: 13, color: pace.reached ? 'var(--accent)' : 'var(--text-2)' }}>{pace.reached ? 'Reached' : `${Math.round(pace.progress * 100)}%`}</span>}
        </div>
        <div style={{ height: 6, borderRadius: 999, background: 'var(--border)' }}>
          <div style={{ width: `${(pace?.progress ?? 0) * 100}%`, height: '100%', borderRadius: 999, background: 'var(--accent)' }} />
        </div>
        {pace && <div style={{ fontSize: 13, color: 'var(--text-2)' }}>{paceLine(pace)}</div>}
        <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="Set tonight's goal">
          {GOALS.map((g) => (
            <button key={g} onClick={() => { dispatch({ type: 'setGoal', goal: g }); track('goal_set', { goal: g }) }} aria-pressed={s.goal === g}
              style={{ flex: 1, height: 44, borderRadius: 999, fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer',
                border: s.goal === g ? 0 : '1px solid var(--border)', background: s.goal === g ? 'var(--accent)' : 'transparent',
                color: s.goal === g ? 'var(--on-accent)' : 'var(--text)' }}>
              ${g}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10 }}>
        <button style={secondaryBtn} onClick={() => dispatch({ type: 'go', screen: 'recap' })}>Shift recap</button>
        <button style={secondaryBtn} onClick={() => dispatch({ type: 'go', screen: 'plan' })}>Plan a shift</button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={sectionLabel}>Trips</div>
        {trips?.length === 0 && <div style={{ color: 'var(--text-2)', fontSize: 15 }}>No completed trips yet on this shift.</div>}
        {trips?.map((t, i) => (
          <button key={t.position_in_shift} onClick={() => dispatch({ type: 'go', screen: 'trip', tripIndex: i === 0 ? -1 : t.position_in_shift })}
            aria-label={`${i === 0 ? 'Last trip' : `Trip ${t.position_in_shift}`}, ${money(t.driver_pay)}`}
            style={{ ...surface, padding: '14px 16px', flexDirection: 'row', alignItems: 'center', gap: 12, border: 0, color: 'var(--text)', fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {i === 0 && <span style={{ color: 'var(--accent)' }}>Last trip · </span>}{clock(t.dropoff_time)} · {t.pickup_zone} → {t.dropoff_zone}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
                {t.minutes} min · {t.miles} mi{t.pay_per_minute !== null ? ` · ${money(t.pay_per_minute)}/min` : ''}
              </div>
            </div>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{money(t.driver_pay)}</div>
            <Chevron size={14} color="var(--text-2)" />
          </button>
        ))}
      </div>
      <SourceLine>Source: your trip records · pay excludes tips</SourceLine>
    </div>
  )
}
