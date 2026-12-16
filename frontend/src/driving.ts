// Driving-mode conversation: ask while moving, and confirm any action by voice.
// The yes/no decision is made here by plain code, never by the LLM, so the assistant
// cannot start an action on its own.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type AskResult } from './api'
import { minutesBetween, money } from './format'
import { BREAK_KEY, SPOKEN_TIP_GAP_MINUTES, breakText, tipDestination, type ShiftData } from './nudges'
import type { DrivingView } from './screens/DrivingScreen'
import { useApp } from './state'
import { track } from './metrics'
import type { VoiceState } from './voice/useVoice'

const YES = /^(yes|yeah|yep|yup|sure|ok(ay)?|do it|go ahead|start( it)?|please do|let'?s go)\b/i
const NO = /^(no|nope|nah|not now|cancel|stop|don'?t|never ?mind)\b/i

export function parseYesNo(text: string): 'yes' | 'no' | null {
  const t = text.trim().replace(/[.!?,]/g, '')
  if (NO.test(t)) return 'no'
  if (YES.test(t)) return 'yes'
  return null
}

const EMPTY: DrivingView = { question: null, result: null, pending: false, error: null, confirming: false, notice: null, proactive: null }
const CONFIRM_PROMPT = 'Start navigation? Say yes or no.'

/** A nudge the app says on its own, shaped like an answer so the driving card can show it. */
function nudgeResult(answer: string, source: string, confidence: AskResult['confidence'], action: AskResult['action'] = null): AskResult {
  return { question: '', answer, confidence, source, action, out_of_scope: false, grounded: true, retried: false,
    fell_back: false, latency_ms: 0, tool_calls: [] }
}

export function useDrivingConversation(voice: VoiceState, shift: ShiftData) {
  const { s, dispatch } = useApp()
  const [view, setViewState] = useState<DrivingView>(EMPTY)
  // Refs so callbacks fired later by speech recognition see the latest state.
  const viewRef = useRef(view)
  const clock = useRef({ now: s.now, driverId: s.driverId })
  clock.current = { now: s.now, driverId: s.driverId }
  const setView = useCallback((v: DrivingView | ((p: DrivingView) => DrivingView)) => {
    setViewState((prev) => {
      const next = typeof v === 'function' ? v(prev) : v
      viewRef.current = next
      return next
    })
  }, [])

  const handleRef = useRef<(text: string) => void>(() => {})

  /** Open the mic for a yes/no right after a spoken question. */
  const listenForConfirm = useCallback(() => {
    if (!voice.canListen) return
    voice.listen((t) => handleRef.current(t), {
      onSilence: () => setView((v) => ({ ...v })), // stays confirming; the screen says "tap and say yes or no"
    })
  }, [voice, setView])

  const handleUtterance = useCallback(async (text: string) => {
    const said = text.trim()
    if (!said) return
    const cur = viewRef.current

    // Waiting for a spoken confirmation: only yes/no is accepted.
    if (cur.confirming && cur.result?.action) {
      const answer = parseYesNo(said)
      const zone = cur.result.action.zone
      const tipKey = cur.proactive?.startsWith('tip:') ? cur.proactive.slice(4) : null
      track('confirm', { answer: answer ?? 'unclear', proactive: !!tipKey })
      if (tipKey && answer === null) {
        // The driver ignored the tip and asked something else: drop the tip, answer the question.
        dispatch({ type: 'dismiss', key: tipKey })
        track('tip_dismissed', { key: tipKey, surface: 'voice', how: 'asked something else' })
        viewRef.current = EMPTY
        return handleRef.current(said)
      }
      if (tipKey && answer === 'no') { dispatch({ type: 'dismiss', key: tipKey }); track('tip_dismissed', { key: tipKey, surface: 'voice' }) }
      if (answer === 'yes') {
        if (tipKey) track('tip_accepted', { key: tipKey, surface: 'voice' })
        track('route_started', { from: 'voice' })
        dispatch({ type: 'navigate', route: cur.result.action })
        const msg = `Route to ${zone.split('/')[0]} is on the map.`
        setView((v) => ({ ...v, confirming: false, notice: msg }))
        await voice.speak(msg)
      } else if (answer === 'no') {
        setView((v) => ({ ...v, confirming: false, notice: 'OK, not navigating.' }))
        await voice.speak('OK, not navigating.')
      } else {
        setView((v) => ({ ...v, notice: `Heard “${said}”. Please say yes or no.` }))
        await voice.speak('Please say yes or no.')
        listenForConfirm()
      }
      return
    }

    setView({ ...EMPTY, question: said, pending: true })
    try {
      const { now, driverId } = clock.current
      const result = await api.ask({ question: said, now, driver_id: driverId, moving: true, screen: 'map' }, 'voice')
      const confirming = !!result.action
      setView({ question: said, result, pending: false, error: null, confirming, notice: null, proactive: null })
      await voice.speak(confirming ? `${result.answer} ${CONFIRM_PROMPT}` : result.answer)
      if (confirming) listenForConfirm()
    } catch (e) {
      const msg = 'Sorry, I could not get an answer right now.'
      setView({ question: said, result: null, pending: false, error: msg, confirming: false, notice: null, proactive: null })
      await voice.speak(msg)
      console.error(e)
    }
  }, [dispatch, setView, voice, listenForConfirm])

  useEffect(() => { handleRef.current = handleUtterance }, [handleUtterance])

  // Proactive while driving: when idle, say a break reminder, a new tip or "goal reached",
  // one at a time and each only once. A tip asks for a spoken yes/no before any route.
  const said = useRef<Set<string>>(new Set())
  const busy = useRef(false)
  const lastSpokenAt = useRef<string | null>(null)
  useEffect(() => { said.current = new Set(); lastSpokenAt.current = null }, [s.driverId])
  const { state, tip, breakDue, pace } = shift
  useEffect(() => {
    const v = viewRef.current
    if (!s.moving || busy.current || v.pending || v.confirming || voice.listening || voice.speaking) return
    let next: { key: string; view: DrivingView; speech: string; confirm: boolean } | null = null
    // One tip at a time: after a spoken nudge, give the driver a gap before the next one.
    const quiet = !lastSpokenAt.current || minutesBetween(lastSpokenAt.current, s.now) >= SPOKEN_TIP_GAP_MINUTES
    if (breakDue && state) {
      const t = breakText(state)
      next = { key: `break@${state.online_minutes}`, confirm: false, speech: t.spoken,
        view: { ...EMPTY, proactive: 'break', result: nudgeResult(t.spoken, 'your trip records', 'High') } }
      dispatch({ type: 'dismiss', key: BREAK_KEY })
    } else if (quiet && tip && !said.current.has(`tip:${tip.key}`)) {
      next = { key: `tip:${tip.key}`, confirm: true, speech: `Heads up. ${tip.headline} Want directions? Say yes or no.`,
        view: { ...EMPTY, proactive: `tip:${tip.key}`, confirming: true,
          result: nudgeResult(tip.headline, tip.source, tip.confidence, tipDestination(tip)) } }
    } else if (quiet && pace?.reached && !said.current.has(`goal:${pace.goal}`)) {
      const text = `You've reached your ${money(pace.goal)} goal for tonight.`
      next = { key: `goal:${pace.goal}`, confirm: false, speech: text,
        view: { ...EMPTY, proactive: 'goal', result: nudgeResult(text, 'your trip records', 'High') } }
    }
    if (!next) return
    said.current.add(next.key)
    lastSpokenAt.current = s.now
    if (next.key.startsWith('tip:')) track('tip_shown', { key: next.key.slice(4), kind: tip?.kind, surface: 'voice' })
    else if (next.key.startsWith('break')) track('break_shown', { surface: 'voice' })
    busy.current = true
    setView(next.view)
    const n = next
    voice.speak(n.speech).then(() => {
      busy.current = false
      if (n.confirm && viewRef.current.confirming) listenForConfirm()
    })
  }, [s.moving, s.now, state, tip, breakDue, pace, view, voice, dispatch, setView, listenForConfirm])

  /** Mic button: stop if listening; otherwise listen (for a question, or a yes/no). */
  const onMic = useCallback(() => {
    if (voice.listening) { voice.stop(); return }
    voice.listen((t) => handleRef.current(t))
  }, [voice])

  const reset = useCallback(() => { voice.stop(); setView(EMPTY) }, [voice, setView])
  return { view, handleUtterance, onMic, reset }
}
