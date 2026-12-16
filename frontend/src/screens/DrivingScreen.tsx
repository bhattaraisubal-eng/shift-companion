// Screen 2 · Driving: voice only, large text, no scrolling, no typing.
import type { AskResult } from '../api'
import { Car, Mic, Warning } from '../components/Icons'
import { ConfidenceTag, ModeTag, SourceTag } from '../components/Tags'
import { splitHeadline } from '../format'

export interface DrivingView {
  question: string | null
  result: AskResult | null
  pending: boolean
  error: string | null
  /** an action waiting for a spoken "yes" or "no" */
  confirming: boolean
  /** short status line after a confirmation, e.g. "Route started to …" */
  notice: string | null
  /** set when the app spoke first: 'break' | 'goal' | 'tip:<key>' */
  proactive: string | null
}

function Bars({ active }: { active: boolean }) {
  const hs = [14, 30, 44, 24, 36, 18, 10]
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, height: 48 }} aria-hidden="true">
      {hs.map((h, i) => (
        <span key={i} className={active ? 'bar-anim' : ''}
          style={{ width: 6, height: active ? h : 6, borderRadius: 3, background: 'var(--accent)', opacity: active ? 1 : 0.4, animationDelay: `${i * 90}ms` }} />
      ))}
    </div>
  )
}

export default function DrivingScreen({ view, listening, speaking, onMic, micAvailable, micHint, interim, voiceError }: {
  view: DrivingView
  listening: boolean
  speaking: boolean
  onMic: () => void
  micAvailable: boolean
  /** shown instead of the status line when the mic is unavailable */
  micHint: string
  /** live transcript while the driver speaks */
  interim: string
  voiceError: string | null
}) {
  const { question, result, pending, error, confirming, notice, proactive } = view
  const [head, rest] = result ? splitHeadline(result.answer) : ['', '']
  const status = voiceError ?? (listening ? 'Listening…' : pending ? 'Checking the data…' : speaking ? 'Speaking…' : confirming ? 'Tap and say “yes” or “no”' : 'Tap to talk or press Space')

  return (
    <div className="phone" style={{ padding: '24px 20px 28px', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--surface)', borderRadius: 999, padding: '10px 16px', fontSize: 14, fontWeight: 600 }}>
          <Car /> Driving mode
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-2)' }}>Voice only while moving</div>
      </div>

      {listening && interim ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 24 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-2)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>Hearing</div>
          <div style={{ fontSize: 22, lineHeight: 1.35, color: 'var(--text-2)' }}>“{interim}”</div>
        </div>
      ) : proactive ? (
        <div style={{ marginTop: 24, fontSize: 13, fontWeight: 600, color: proactive === 'break' ? 'var(--warning)' : 'var(--accent)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
          {proactive === 'break' ? 'Time for a break?' : proactive === 'goal' ? 'Goal reached' : 'Heads up'}
        </div>
      ) : question ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 24 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-2)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>You asked</div>
          <div style={{ fontSize: 22, lineHeight: 1.35, color: '#C9CED8' }}>“{question}”</div>
        </div>
      ) : (
        <div style={{ marginTop: 24, fontSize: 22, lineHeight: 1.35, color: '#C9CED8' }}>
          Ask about busy areas, events, or your shift.
        </div>
      )}

      {(result || error) && (
        <div style={{ background: 'var(--surface)', borderRadius: 24, padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }} role="status" aria-live="polite">
          {error ? (
            <div style={{ fontSize: 20, lineHeight: 1.45, color: 'var(--warning)' }}>{error}</div>
          ) : (
            <>
              {head && <div style={{ fontSize: 32, fontWeight: 700, lineHeight: 1.2 }}>{head}</div>}
              {rest && <div style={{ fontSize: 20, lineHeight: 1.45 }}>{rest}</div>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {result && <ConfidenceTag value={result.confidence} big />}
                {result && <SourceTag source={result.source} big />}
                {result && <ModeTag mode={result.mode} big />}
              </div>
            </>
          )}
        </div>
      )}

      {confirming && result?.action && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 20, padding: '18px 20px', display: 'flex', alignItems: 'center', gap: 14 }}>
          <Warning />
          <div style={{ fontSize: 17, lineHeight: 1.4 }}>
            Start navigation to {result.action.zone.split('/')[0]}? <span style={{ color: 'var(--text-2)' }}>Say “yes” or “no.”</span>
          </div>
        </div>
      )}
      {notice && !confirming && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 20, padding: '18px 20px', fontSize: 17, lineHeight: 1.4 }}>{notice}</div>
      )}

      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
        <Bars active={listening || speaking} />
        <div style={{ fontSize: 15, color: voiceError ? 'var(--warning)' : 'var(--text-2)', textAlign: 'center' }}>{micAvailable ? status : micHint}</div>
        <button aria-label={listening ? 'Stop listening' : 'Talk to Companion'} onClick={onMic} disabled={!micAvailable}
          style={{ width: 80, height: 80, borderRadius: '50%', border: 0, background: listening ? '#7FDCC2' : 'var(--accent)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', opacity: micAvailable ? 1 : 0.4 }}>
          <Mic size={30} />
        </button>
      </div>
    </div>
  )
}
