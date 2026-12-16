// "This looks wrong" form. Stored on this device only (localStorage), per CLAUDE.md.
import { track } from '../metrics'
import { useState } from 'react'
import type { TripView } from '../api'
import { Close } from './Icons'

export const FEEDBACK_KEY = 'shift-companion-feedback'
const REASONS = ['Pay amount', 'Distance or time', 'Tip', 'Pickup or drop-off', 'Something else']

export default function FeedbackSheet({ trip, now, driverId, onClose }: {
  trip: TripView
  now: string
  driverId: string
  onClose: () => void
}) {
  const [reason, setReason] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [saved, setSaved] = useState(false)

  function save() {
    const all = JSON.parse(localStorage.getItem(FEEDBACK_KEY) ?? '[]')
    all.push({ saved_at_demo_time: now, driver_id: driverId, trip_dropoff: trip.dropoff_time, driver_pay: trip.driver_pay, reason, note })
    localStorage.setItem(FEEDBACK_KEY, JSON.stringify(all))
    track('feedback_saved', { reason })
    setSaved(true)
  }

  return (
    <div style={{ position: 'absolute', inset: 0, background: 'rgba(5,6,10,0.7)', display: 'flex', alignItems: 'flex-end', zIndex: 10 }}
      role="dialog" aria-modal="true" aria-label="Report a problem with this trip">
      <div style={{ width: '100%', background: 'var(--surface)', borderRadius: '24px 24px 0 0', padding: '20px 20px 28px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>What looks wrong?</div>
          <button aria-label="Close" onClick={onClose}
            style={{ width: 44, height: 44, border: 0, borderRadius: '50%', background: 'transparent', color: 'var(--text)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Close />
          </button>
        </div>
        {saved ? (
          <>
            <div style={{ fontSize: 15, lineHeight: 1.5 }}>Thanks, saved on this device.</div>
            <div style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-2)' }}>
              This prototype doesn't send reports anywhere. To dispute pay, contact driver support.
            </div>
            <button onClick={onClose}
              style={{ height: 52, border: 0, borderRadius: 14, background: 'var(--accent)', color: 'var(--on-accent)', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
              Done
            </button>
          </>
        ) : (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {REASONS.map((r) => (
                <button key={r} onClick={() => setReason(r)}
                  style={{
                    height: 44, padding: '0 14px', borderRadius: 999, cursor: 'pointer', fontSize: 14, fontFamily: 'inherit',
                    border: `1px solid ${reason === r ? 'var(--accent)' : 'var(--border)'}`,
                    background: reason === r ? '#173A33' : 'transparent', color: reason === r ? '#7FDCC2' : 'var(--text)',
                  }}>{r}</button>
              ))}
            </div>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything else? (optional)" rows={3}
              style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)', padding: 12, fontSize: 14, fontFamily: 'inherit', resize: 'none' }} />
            <div style={{ fontSize: 12, color: 'var(--text-2)' }}>Saved on this device only. Pay disputes go to driver support.</div>
            <button onClick={save} disabled={!reason}
              style={{ height: 52, border: 0, borderRadius: 14, background: reason ? 'var(--accent)' : '#2A2F3A', color: reason ? 'var(--on-accent)' : 'var(--text-2)', fontSize: 16, fontWeight: 700, cursor: reason ? 'pointer' : 'default' }}>
              Save report
            </button>
          </>
        )}
      </div>
    </div>
  )
}
