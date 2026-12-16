// Demo controls, beside the phone: driver, demo clock, vehicle moving, simulated speech,
// and the last assistant turn's trace (tools called, grounding checks, latency).
import { useEffect, useState } from 'react'
import { api, setSimulateOutage, type AskResult, type Driver } from '../api'
import { clearEvents, loadEvents, summarize, type Summary } from '../metrics'
import { dayClock, isoMinutes } from '../format'
import { DEFAULT_DRIVER, DEFAULT_NOW, useApp } from '../state'
import type { VoiceState } from '../voice/useVoice'

const box: React.CSSProperties = {
  width: 300, background: '#14171D', border: '1px solid var(--border)', borderRadius: 16, padding: 16,
  display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13, color: 'var(--text)', alignSelf: 'flex-start',
}
const label: React.CSSProperties = { fontSize: 11, fontWeight: 600, color: 'var(--text-2)', textTransform: 'uppercase', letterSpacing: '0.05em' }
const btn: React.CSSProperties = {
  height: 36, padding: '0 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)',
  color: 'var(--text)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
}
const input: React.CSSProperties = {
  height: 36, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)',
  padding: '0 10px', fontSize: 13, fontFamily: 'inherit', colorScheme: 'dark',
}

/** A sensible demo time for each driver: DRV-001 uses the scripted 9:20 PM; others, mid-shift. */
function demoTimeFor(d: Driver): string {
  if (d.driver_id === DEFAULT_DRIVER) return DEFAULT_NOW
  const a = new Date(d.first_request.replace(' ', 'T')).getTime()
  const b = new Date(d.last_dropoff.replace(' ', 'T')).getTime()
  return isoMinutes(new Date((a + b) / 2))
}

export default function DevPanel({ onSay, voice }: { onSay: (text: string) => void; voice: VoiceState }) {
  const { s, dispatch } = useApp()
  const [open, setOpen] = useState(true)
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [say, setSay] = useState('')
  const [trace, setTrace] = useState<AskResult | null>(null)
  const [outage, setOutage] = useState(false)
  const [m, setM] = useState<Summary>(() => summarize(loadEvents()))

  useEffect(() => {
    const h = () => setM(summarize(loadEvents()))
    window.addEventListener('metrics', h)
    return () => window.removeEventListener('metrics', h)
  }, [])

  useEffect(() => { api.drivers().then(setDrivers).catch(() => setDrivers([])) }, [])
  useEffect(() => {
    const h = (e: Event) => setTrace((e as CustomEvent<AskResult>).detail)
    window.addEventListener('ask-result', h)
    return () => window.removeEventListener('ask-result', h)
  }, [])

  if (!open) {
    return <button style={{ ...btn, alignSelf: 'flex-start' }} onClick={() => setOpen(true)}>Demo controls</button>
  }

  return (
    <aside style={box} aria-label="Demo controls">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 14 }}>Demo controls</strong>
        <button style={{ ...btn, height: 28 }} onClick={() => setOpen(false)}>Hide</button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={label}>Driver</span>
        <select style={input} value={s.driverId}
          onChange={(e) => {
            const d = drivers.find((x) => x.driver_id === e.target.value)
            dispatch({ type: 'setDriver', driverId: e.target.value, now: d ? demoTimeFor(d) : undefined })
          }}>
          {drivers.map((d) => (
            <option key={d.driver_id} value={d.driver_id}>{d.driver_id} · {dayClock(d.first_request.replace(' ', 'T')).split(',')[0]} shift</option>
          ))}
        </select>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={label}>Demo clock · {dayClock(s.now)}</span>
        <input type="datetime-local" style={input} value={s.now} onChange={(e) => e.target.value && dispatch({ type: 'setNow', now: e.target.value })} />
        <div style={{ display: 'flex', gap: 6 }}>
          <button style={btn} onClick={() => dispatch({ type: 'advance', minutes: 5 })}>+5 min</button>
          <button style={btn} onClick={() => dispatch({ type: 'advance', minutes: 15 })}>+15 min</button>
          <button style={btn} onClick={() => dispatch({ type: 'setNow', now: '2026-11-27T22:00' })}>10:00 PM</button>
          <button style={btn} onClick={() => dispatch({ type: 'reset' })}>Reset</button>
        </div>
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
        <input type="checkbox" checked={s.moving} onChange={(e) => dispatch({ type: 'setMoving', moving: e.target.checked })}
          style={{ width: 18, height: 18, accentColor: '#4CC9A6' }} />
        <span><strong>Vehicle moving</strong> <span style={{ color: 'var(--text-2)' }}>(voice-only driving mode)</span></span>
      </label>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={label}>Voice</span>
        <div style={{ color: 'var(--text-2)', lineHeight: 1.45 }}>
          Mic: {voice.canListen ? 'ready' : 'not available (use Chrome)'} · Speech out: {voice.canSpeak ? 'ready' : 'not available'}
          <br />Tap the mic or press <strong style={{ color: 'var(--text)' }}>Space</strong> to talk.
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
          <input type="checkbox" checked={voice.muted} onChange={(e) => voice.setMuted(e.target.checked)}
            style={{ width: 18, height: 18, accentColor: '#4CC9A6' }} />
          Mute spoken answers
        </label>
      </div>

      <form style={{ display: 'flex', flexDirection: 'column', gap: 6, opacity: s.moving ? 1 : 0.5 }}
        onSubmit={(e) => { e.preventDefault(); if (s.moving && say.trim()) { onSay(say.trim()); setSay('') } }}>
        <span style={label}>Say instead of speaking (driving mode)</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <input style={{ ...input, flex: 1 }} value={say} onChange={(e) => setSay(e.target.value)} disabled={!s.moving}
            placeholder={s.moving ? "Where's busiest in the next hour?" : 'Turn on Vehicle moving first'} />
          <button style={btn} type="submit" disabled={!s.moving}>Say</button>
        </div>
      </form>

      <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
        <input type="checkbox" checked={outage} onChange={(e) => { setOutage(e.target.checked); setSimulateOutage(e.target.checked) }}
          style={{ width: 18, height: 18, accentColor: '#E8A24A' }} />
        <span><strong>Simulate AI outage</strong> <span style={{ color: 'var(--text-2)' }}>(rule-based backup answers)</span></span>
      </label>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={label}>Last answer · trace</span>
        {trace ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, color: 'var(--text-2)', lineHeight: 1.45 }}>
            <div>Answered by: <span style={{ color: trace.mode === 'rules' ? 'var(--warning)' : 'var(--text)' }}>
              {trace.mode === 'rules' ? 'rule-based backup (model unavailable)' : trace.cached ? 'model · replayed from cache (free)' : 'model'}</span></div>
            <div>Tools: <span style={{ color: 'var(--text)' }}>{trace.tool_calls.map((c) => c.name).join(', ') || 'none'}</span></div>
            <div>Grounded: <span style={{ color: trace.grounded ? '#7FDCC2' : 'var(--warning)' }}>{trace.grounded ? 'yes, every number is in tool output' : 'no'}</span></div>
            <div>Checks: <span style={{ color: 'var(--text)' }}>{trace.fell_back ? 'failed twice, replaced with "no data"' : trace.retried ? 'fixed on retry' : 'passed first try'}</span></div>
            <div>Confidence: <span style={{ color: 'var(--text)' }}>{trace.confidence}</span> · {(trace.latency_ms / 1000).toFixed(1)} s</div>
          </div>
        ) : <div style={{ color: 'var(--text-2)' }}>Ask something to see which tools ran.</div>}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={label}>Metrics · this device</span>
          <button style={{ ...btn, height: 26, fontSize: 12 }} onClick={clearEvents}>Clear</button>
        </div>
        <MetricsTable m={m} />
      </div>
    </aside>
  )
}

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`)

/** The experiment plan's metrics (docs/PRODUCT.md), computed from this device's event log. */
function MetricsTable({ m }: { m: Summary }) {
  const rows: [string, string][] = [
    ['Tips shown', `${m.tipsShown} (${m.spokenNudges} spoken)`],
    ['Tip accepted / dismissed', `${pct(m.tipAcceptRate)} / ${pct(m.tipDismissRate)}`],
    ['Questions · by voice', `${m.asks} · ${pct(m.voiceShare)}`],
    ['Follow-ups', pct(m.followUpShare)],
    ['Grounded · "no data"', `${pct(m.groundedRate)} · ${pct(m.noDataRate)}`],
    ['Backup answers · cache hits', `${pct(m.rulesFallbackRate)} · ${pct(m.cacheHitRate)}`],
    ['Median model latency', m.medianLatencyMs === null ? '—' : `${(m.medianLatencyMs / 1000).toFixed(1)} s`],
    ['Spoken yes / no / unclear', `${m.confirmYes} / ${m.confirmNo} / ${m.confirmUnclear}`],
    ['Routes · feedback reports', `${m.routes} · ${m.feedback}`],
  ]
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '3px 10px', color: 'var(--text-2)', lineHeight: 1.45 }}>
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: 'contents' }}><span>{k}</span><span style={{ color: 'var(--text)', textAlign: 'right' }}>{v}</span></div>
      ))}
    </div>
  )
}
