// Screen 1 · Online: demand map, proactive tip, ask bar.
import { useEffect, useMemo, useState } from 'react'
import { api, type AskResult, type MapLayer, type ShiftState, type Tip } from '../api'
import AskBar from '../components/AskBar'
import { AnswerCard, RouteChip, TipCard } from '../components/Cards'
import { Chevron } from '../components/Icons'
import MapView from '../components/MapView'
import { minutesBetween, money } from '../format'
import { DISMISS_MINUTES, useApp } from '../state'
import type { VoiceState } from '../voice/useVoice'

const pill: React.CSSProperties = {
  background: 'var(--surface)', borderRadius: 999, padding: '10px 16px', fontSize: 14, fontWeight: 600,
  display: 'flex', alignItems: 'center', gap: 8, border: 0, color: 'var(--text)', fontFamily: 'inherit',
}

export default function OnlineScreen({ voice, micRef }: {
  voice: VoiceState
  /** App's Space-bar push-to-talk calls this screen's mic handler */
  micRef: React.MutableRefObject<() => void>
}) {
  const { s, dispatch } = useApp()
  const [state, setState] = useState<ShiftState | null>(null)
  const [layer, setLayer] = useState<MapLayer | null>(null)
  const [tips, setTips] = useState<Tip[]>([])
  const [ask, setAsk] = useState<{ q: string; result: AskResult | null; pending: boolean; error: string | null } | null>(null)

  // Load independently so the map and top bar never wait for the (slower) tip.
  useEffect(() => {
    let live = true
    api.state(s.now, s.driverId).then((st) => live && setState(st)).catch(() => {})
    api.map(s.now).then((mp) => live && setLayer(mp)).catch(() => {})
    api.proactive(s.now, s.driverId).then((pr) => live && setTips(pr.tips)).catch(() => live && setTips([]))
    return () => { live = false }
  }, [s.now, s.driverId])

  // A dismissed tip stays hidden for 30 minutes of demo time.
  const tip = useMemo(() => tips.find((t) => {
    const at = s.dismissed[t.key]
    return !at || minutesBetween(at, s.now) >= DISMISS_MINUTES
  }) ?? null, [tips, s.dismissed, s.now])

  // Voice in, voice out: a spoken question gets a spoken answer; a typed one doesn't.
  async function onAsk(q: string, spoken = false) {
    setAsk({ q, result: null, pending: true, error: null })
    try {
      const result = await api.ask({ question: q, now: s.now, driver_id: s.driverId, moving: false, screen: 'map' })
      setAsk({ q, result, pending: false, error: null })
      if (spoken) voice.speak(result.answer)
    } catch (e) {
      setAsk({ q, result: null, pending: false, error: String((e as Error).message) })
    }
  }

  const onMic = () => {
    if (voice.listening) { voice.stop(); return }
    voice.listen((q) => onAsk(q, true))
  }
  micRef.current = onMic

  const target = s.route
    ? { id: s.route.zone_id, label: `Route · ${s.route.zone}` }
    : ask?.result?.action
      ? { id: ask.result.action.zone_id, label: ask.result.action.zone }
      : tip && !ask
        ? { id: tip.zone_id, label: tip.label }
        : null

  return (
    <div className="phone">
      <MapView
        zones={layer?.zones ?? []}
        driverZoneId={state?.current_zone_id ?? null}
        targetZoneId={target?.id ?? null}
        targetLabel={target?.label}
        showRoute={!!s.route}
      />

      <div style={{ position: 'relative', padding: '24px 20px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={pill}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: state?.online ? 'var(--accent)' : 'var(--text-2)' }} />
          {state ? (state.online ? `Online · ${state.online_time}` : 'Offline') : '…'}
        </div>
        <button style={{ ...pill, fontWeight: 700, cursor: 'pointer' }} onClick={() => dispatch({ type: 'go', screen: 'trip' })}
          aria-label="Today's earnings. Open last trip" disabled={!state?.trips}>
          {state ? `${money(state.driver_pay)} today` : '…'}
          {!!state?.trips && <Chevron size={14} color="var(--text-2)" />}
        </button>
      </div>
      {layer && (
        <div style={{ position: 'relative', margin: '10px 20px 0', fontSize: 11, color: 'var(--text-2)' }}>
          Circles: past {layer.weekday} pickups, this hour · dashed: few trips
        </div>
      )}

      <div style={{ position: 'relative', marginTop: 'auto', padding: '0 16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {ask ? (
          <AnswerCard
            question={ask.q} result={ask.result} pending={ask.pending} error={ask.error}
            onNavigate={() => { if (ask.result?.action) dispatch({ type: 'navigate', route: ask.result.action }); setAsk(null) }}
            onClose={() => setAsk(null)}
          />
        ) : s.route ? (
          <RouteChip zone={s.route.zone} onEnd={() => dispatch({ type: 'navigate', route: null })} />
        ) : tip ? (
          <TipCard
            tip={tip}
            onNavigate={() => dispatch({ type: 'navigate', route: { type: 'navigate', zone_id: tip.zone_id, zone: tip.zone } })}
            onDismiss={() => dispatch({ type: 'dismiss', key: tip.key })}
          />
        ) : null}
        {voice.error && <div style={{ fontSize: 13, color: 'var(--warning)', padding: '0 8px' }}>{voice.error}</div>}
        <AskBar onAsk={(q) => onAsk(q)} onMic={onMic} busy={!!ask?.pending} listening={voice.listening}
          interim={voice.interim} micAvailable={voice.canListen} />
      </div>
    </div>
  )
}
