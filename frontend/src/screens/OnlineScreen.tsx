// Screen 1 · Online: demand map, proactive tip, ask bar.
import { useEffect, useState } from 'react'
import { api, type AskResult, type MapLayer } from '../api'
import AskBar from '../components/AskBar'
import { AnswerCard, BreakCard, RouteChip, TipCard } from '../components/Cards'
import { Chevron } from '../components/Icons'
import MapView from '../components/MapView'
import { money } from '../format'
import { BREAK_KEY, paceLine, tipDestination, type ShiftData } from '../nudges'
import { useApp } from '../state'
import { track } from '../metrics'
import type { VoiceState } from '../voice/useVoice'

const pill: React.CSSProperties = {
  background: 'var(--surface)', borderRadius: 999, padding: '10px 16px', fontSize: 14, fontWeight: 600,
  display: 'flex', alignItems: 'center', gap: 8, border: 0, color: 'var(--text)', fontFamily: 'inherit',
}

export default function OnlineScreen({ voice, micRef, shift }: {
  voice: VoiceState
  /** shift state, tips and nudges (shared with driving mode) */
  shift: ShiftData
  /** App's Space-bar push-to-talk calls this screen's mic handler */
  micRef: React.MutableRefObject<() => void>
}) {
  const { s, dispatch } = useApp()
  const { state, tip, breakDue, pace } = shift
  const [layer, setLayer] = useState<MapLayer | null>(null)
  const [ask, setAsk] = useState<{ q: string; result: AskResult | null; pending: boolean; error: string | null } | null>(null)

  // Instrumentation: count each tip / break reminder once when it appears on the map.
  const shownCard = ask || s.route ? null : breakDue ? BREAK_KEY : tip?.key ?? null
  useEffect(() => {
    if (!shownCard) return
    if (shownCard === BREAK_KEY) track('break_shown', { surface: 'map' })
    else track('tip_shown', { key: shownCard, kind: tip?.kind, surface: 'map' })
  }, [shownCard]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true
    api.map(s.now).then((mp) => live && setLayer(mp)).catch(() => {})
    return () => { live = false }
  }, [s.now])

  // Voice in, voice out: a spoken question gets a spoken answer; a typed one doesn't.
  async function onAsk(q: string, spoken = false) {
    setAsk({ q, result: null, pending: true, error: null })
    try {
      const result = await api.ask({ question: q, now: s.now, driver_id: s.driverId, moving: false, screen: 'map' }, spoken ? 'voice' : 'text')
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
      : tip && !ask && !breakDue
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
        <button style={{ ...pill, fontWeight: 700, cursor: 'pointer' }} onClick={() => dispatch({ type: 'go', screen: 'shift' })}
          aria-label="Today's earnings. Open tonight's trips">
          {state ? `${money(state.driver_pay)} today` : '…'}
          <Chevron size={14} color="var(--text-2)" />
        </button>
      </div>
      {pace && (
        <button onClick={() => dispatch({ type: 'go', screen: 'shift' })} aria-label={`Goal ${money(pace.goal)}. ${paceLine(pace)}`}
          style={{ position: 'relative', margin: '10px 20px 0', background: 'rgba(26,29,36,0.92)', border: 0, borderRadius: 14,
            padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 7, color: 'var(--text)', fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span style={{ fontWeight: 600 }}>Goal {money(pace.goal)}</span>
            <span style={{ color: pace.reached ? 'var(--accent)' : 'var(--text-2)' }}>{paceLine(pace)}</span>
          </div>
          <div style={{ height: 4, borderRadius: 999, background: 'var(--border)' }}>
            <div style={{ width: `${pace.progress * 100}%`, height: '100%', borderRadius: 999, background: 'var(--accent)' }} />
          </div>
        </button>
      )}
      {layer && (
        <div style={{ position: 'relative', margin: '10px 20px 0', fontSize: 11, color: 'var(--text-2)', alignSelf: 'flex-start',
          background: 'rgba(15,17,21,0.78)', borderRadius: 8, padding: '5px 8px', lineHeight: 1.4 }}>
          Circles: past {layer.weekday} pickups, this hour · dashed: few trips · map © OpenStreetMap contributors
        </div>
      )}

      <div style={{ position: 'relative', marginTop: 'auto', padding: '0 16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {ask ? (
          <AnswerCard
            question={ask.q} result={ask.result} pending={ask.pending} error={ask.error}
            onNavigate={() => {
              if (ask.result?.action) { dispatch({ type: 'navigate', route: ask.result.action }); track('route_started', { from: 'answer' }) }
              setAsk(null)
            }}
            onClose={() => setAsk(null)}
          />
        ) : s.route ? (
          <RouteChip zone={s.route.zone} onEnd={() => dispatch({ type: 'navigate', route: null })} />
        ) : breakDue && state ? (
          <BreakCard state={state} onOk={() => { dispatch({ type: 'dismiss', key: BREAK_KEY }); track('break_ack') }} />
        ) : tip ? (
          <TipCard
            tip={tip}
            onNavigate={() => {
              dispatch({ type: 'navigate', route: tipDestination(tip) })
              track('tip_accepted', { key: tip.key, surface: 'map' }); track('route_started', { from: 'tip' })
            }}
            onDismiss={() => { dispatch({ type: 'dismiss', key: tip.key }); track('tip_dismissed', { key: tip.key, surface: 'map' }) }}
          />
        ) : null}
        {voice.error && <div style={{ fontSize: 13, color: 'var(--warning)', padding: '0 8px' }}>{voice.error}</div>}
        <AskBar onAsk={(q) => onAsk(q)} onMic={onMic} busy={!!ask?.pending} listening={voice.listening}
          interim={voice.interim} micAvailable={voice.canListen} />
      </div>
    </div>
  )
}
