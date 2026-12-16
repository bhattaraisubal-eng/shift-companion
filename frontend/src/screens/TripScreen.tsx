// Screen 3 · Trip pay explained.
import { useEffect, useState } from 'react'
import { api, type AskResult, type TripExplained } from '../api'
import FeedbackSheet from '../components/FeedbackSheet'
import { Back, Info, Sparkle } from '../components/Icons'
import { clock, money } from '../format'
import { useApp } from '../state'
import { track } from '../metrics'
import { ModeTag } from '../components/Tags'

const row: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', fontSize: 15, gap: 12 }
const muted: React.CSSProperties = { color: '#C9CED8' }

type Explain = { title: string; q: string; result: AskResult | null; error: string | null }

export default function TripScreen() {
  const { s, dispatch } = useApp()
  const [data, setData] = useState<TripExplained | null>(null)
  const [explain, setExplain] = useState<Explain | null>(null)
  const [feedback, setFeedback] = useState(false)

  useEffect(() => {
    let live = true
    api.trip(s.now, s.driverId, s.tripIndex).then((d) => { if (live) setData(d) })
    track('trip_opened', { index: s.tripIndex })
    return () => { live = false }
  }, [s.now, s.driverId, s.tripIndex])

  const trip = data?.trip
  const prev = data?.previous_trip
  const less = !!(trip && prev && trip.driver_pay < prev.driver_pay)
  const isLast = s.tripIndex === -1
  const name = isLast ? 'my last trip' : `trip ${trip?.position_in_shift ?? s.tripIndex} of my shift`
  const compareTitle = less ? 'Why less than your trip before?' : 'How it compares with your trip before'
  const compareQ = less ? `Why did ${name} pay less than the trip before it?` : `How did ${name} compare with the trip before it?`

  async function runExplain(title: string, q: string) {
    setExplain({ title, q, result: null, error: null })
    try {
      const result = await api.ask({ question: q, now: s.now, driver_id: s.driverId, moving: false, screen: 'trip' }, 'auto')
      setExplain({ title, q, result, error: null })
    } catch (e) {
      setExplain({ title, q, result: null, error: String((e as Error).message) })
    }
  }

  // For the last trip, ask the comparison question automatically when it loads. Older trips
  // (opened from the list) ask only when tapped, so browsing doesn't spend model calls.
  useEffect(() => {
    setExplain(null)
    if (trip && prev && isLast) runExplain(compareTitle, compareQ)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip?.dropoff_time, s.driverId])

  return (
    <div className="phone" style={{ padding: '24px 20px', gap: 18, overflowY: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button aria-label="Back" onClick={() => dispatch({ type: 'go', screen: 'shift' })}
          style={{ width: 44, height: 44, borderRadius: '50%', border: 0, background: 'var(--surface)', color: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
          <Back />
        </button>
        <div style={{ fontSize: 17, fontWeight: 600 }}>{trip ? `${isLast ? 'Last trip' : `Trip ${trip.position_in_shift}`} · ${clock(trip.dropoff_time)}` : isLast ? 'Last trip' : 'Trip'}</div>
      </div>

      {data && !trip && (
        <div style={{ color: 'var(--text-2)', fontSize: 15 }}>No completed trips yet on this shift.</div>
      )}

      {trip && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontSize: 14, color: 'var(--text-2)' }}>You earned</div>
            <div style={{ fontSize: 44, fontWeight: 700 }}>{money(trip.driver_pay)}</div>
            <div style={{ fontSize: 14, color: 'var(--text-2)' }}>
              {trip.minutes} min · {trip.miles} mi · {trip.pickup_zone} → {trip.dropoff_zone}
            </div>
          </div>

          <div style={{ background: 'var(--surface)', borderRadius: 20, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-2)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Info size={13} /> Estimated split · your record only has the total
            </div>
            <div style={row}><span style={muted}>Time · {trip.minutes} min</span><span style={{ fontWeight: 600 }}>~{money(trip.est_time_pay)}</span></div>
            <div style={row}><span style={muted}>Distance · {trip.miles} mi</span><span style={{ fontWeight: 600 }}>~{money(trip.est_distance_pay)}</span></div>
            <div style={row}><span style={muted}>Wait at pickup · {trip.wait_minutes_at_pickup} min</span><span style={{ color: 'var(--text-2)' }}>in time pay</span></div>
            <div style={{ height: 1, background: 'var(--border)' }} />
            <div style={row}>
              <span style={muted}>Tip</span>
              <span style={{ color: trip.tip_status === 'in' ? 'var(--text)' : 'var(--text-2)', fontWeight: trip.tip_status === 'in' ? 600 : 400 }}>
                {trip.tip_status === 'in' ? money(trip.tip ?? 0) : 'Not in yet'}
              </span>
            </div>
          </div>

          {explain && (
            <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 20, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }} role="status" aria-live="polite">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: 'var(--accent)' }}>
                <Sparkle /> {explain.title}
              </div>
              <div style={{ fontSize: 16, lineHeight: 1.45, color: explain.result ? 'var(--text)' : 'var(--text-2)' }}>
                {explain.result?.answer ?? explain.error ?? 'Checking your trip record…'}
              </div>
              {explain.result && (
                <div style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--text-2)' }}>
                  <ModeTag mode={explain.result.mode} />{explain.result.mode === 'rules' && ' '}
                  Every number above comes from your trip record.
                  {trip.tip_status === 'not_in_yet' && ' Tips can take up to an hour to show, so I haven’t counted one yet.'}
                </div>
              )}
            </div>
          )}

          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!isLast && prev && explain?.title !== compareTitle && (
              <button onClick={() => runExplain(compareTitle, compareQ)}
                style={{ height: 52, border: '1px solid var(--border)', borderRadius: 14, background: 'transparent', color: 'var(--text)', fontSize: 16, fontWeight: 600, cursor: 'pointer' }}>
                {less ? 'Why less than the trip before?' : 'Compare with the trip before'}
              </button>
            )}
            <button
              onClick={() => runExplain('Compared with tonight', `How does ${name} compare with my other trips tonight?`)}
              style={{ height: 52, border: 0, borderRadius: 14, background: 'var(--accent)', color: 'var(--on-accent)', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
              Compare with tonight
            </button>
            <button onClick={() => setFeedback(true)}
              style={{ height: 52, border: '1px solid var(--border)', borderRadius: 14, background: 'transparent', color: 'var(--text)', fontSize: 16, fontWeight: 600, cursor: 'pointer' }}>
              This looks wrong
            </button>
          </div>
        </>
      )}

      {feedback && trip && (
        <FeedbackSheet trip={trip} now={s.now} driverId={s.driverId} onClose={() => setFeedback(false)} />
      )}
    </div>
  )
}
