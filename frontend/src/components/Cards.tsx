// Cards on the online screen: the proactive tip, a typed answer, and the active route chip.
import type { AskResult, ShiftState, Tip } from '../api'
import { clock } from '../format'
import { breakText } from '../nudges'
import { Info, Sparkle } from './Icons'
import { ConfidenceTag, ModeTag, SourceTag } from './Tags'

const card: React.CSSProperties = {
  background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 20, padding: 20,
  display: 'flex', flexDirection: 'column', gap: 12,
}
const header: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: 'var(--accent)' }
const primaryBtn: React.CSSProperties = {
  flex: 1, height: 48, border: 0, borderRadius: 12, background: 'var(--accent)', color: 'var(--on-accent)',
  fontSize: 15, fontWeight: 700, cursor: 'pointer',
}
const secondaryBtn: React.CSSProperties = {
  flex: 1, height: 48, border: '1px solid var(--border)', borderRadius: 12, background: 'transparent', color: 'var(--text)',
  fontSize: 15, fontWeight: 600, cursor: 'pointer',
}

export function TipCard({ tip, onNavigate, onDismiss }: { tip: Tip; onNavigate: () => void; onDismiss: () => void }) {
  return (
    <div style={card} role="status" aria-live="polite">
      <div style={header}><Sparkle /> Companion · just now</div>
      <div style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.3 }}>{tip.headline}</div>
      <div style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-2)' }}>{tip.detail}</div>
      <div style={{ fontSize: 12, color: 'var(--text-2)', display: 'flex', alignItems: 'center', gap: 6 }}>
        <Info /> Source: {tip.source} · {tip.confidence} confidence
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
        <button style={primaryBtn} onClick={onNavigate}>Navigate there</button>
        <button style={secondaryBtn} onClick={onDismiss}>Not now</button>
      </div>
    </div>
  )
}

export function AnswerCard({ result, pending, error, question, onNavigate, onClose }: {
  result: AskResult | null
  pending: boolean
  error: string | null
  question: string
  onNavigate: () => void
  onClose: () => void
}) {
  return (
    <div style={card} role="status" aria-live="polite">
      <div style={{ ...header, justifyContent: 'space-between' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Sparkle /> Companion</span>
      </div>
      <div style={{ fontSize: 13, color: 'var(--text-2)' }}>“{question}”</div>
      {pending && <div style={{ fontSize: 16, color: 'var(--text-2)' }}>Checking the data…</div>}
      {error && <div style={{ fontSize: 15, color: 'var(--warning)' }}>{error}</div>}
      {result && (
        <>
          <div style={{ fontSize: 17, lineHeight: 1.45 }}>{result.answer}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <ConfidenceTag value={result.confidence} />
            <SourceTag source={result.source} />
            <ModeTag mode={result.mode} />
          </div>
        </>
      )}
      <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
        {result?.action ? (
          <>
            <button style={primaryBtn} onClick={onNavigate}>Navigate to {result.action.zone.split('/')[0]}</button>
            <button style={secondaryBtn} onClick={onClose}>Not now</button>
          </>
        ) : (
          <button style={secondaryBtn} onClick={onClose} disabled={pending}>Close</button>
        )}
      </div>
    </div>
  )
}

export function RouteChip({ zone, onEnd }: { zone: string; onEnd: () => void }) {
  return (
    <div style={{ ...card, flexDirection: 'row', alignItems: 'center', padding: '14px 16px', gap: 12 }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>Route to {zone}</div>
        <div style={{ fontSize: 12, color: 'var(--text-2)' }}>Prototype: route line only, no turn-by-turn navigation</div>
      </div>
      <button style={{ ...secondaryBtn, flex: 'none', width: 72, height: 44 }} onClick={onEnd}>End</button>
    </div>
  )
}

/** Safety nudge after a long time online. No action beyond acknowledging it. */
export function BreakCard({ state, onOk }: { state: ShiftState; onOk: () => void }) {
  return (
    <div style={{ ...card, borderColor: 'rgba(232,162,74,0.45)' }} role="status" aria-live="polite">
      <div style={{ ...header, color: 'var(--warning)' }}><Sparkle /> Companion · time for a break?</div>
      <div style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.3 }}>{breakText(state).headline}</div>
      <div style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-2)' }}>
        When it's safe, a short break helps you stay sharp. I'll check in again in an hour.
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-2)', display: 'flex', alignItems: 'center', gap: 6 }}>
        <Info /> Source: your trip records · online since {state.online_since ? clock(state.online_since) : '—'}
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
        <button style={primaryBtn} onClick={onOk}>Got it</button>
      </div>
    </div>
  )
}
