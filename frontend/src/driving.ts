// Driving-mode conversation: ask while moving, and confirm any action by voice.
// The yes/no decision is made here by plain code, never by the LLM, so the assistant
// cannot start an action on its own.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import type { DrivingView } from './screens/DrivingScreen'
import { useApp } from './state'
import type { VoiceState } from './voice/useVoice'

const YES = /^(yes|yeah|yep|yup|sure|ok(ay)?|do it|go ahead|start( it)?|please do|let'?s go)\b/i
const NO = /^(no|nope|nah|not now|cancel|stop|don'?t|never ?mind)\b/i

export function parseYesNo(text: string): 'yes' | 'no' | null {
  const t = text.trim().replace(/[.!?,]/g, '')
  if (NO.test(t)) return 'no'
  if (YES.test(t)) return 'yes'
  return null
}

const EMPTY: DrivingView = { question: null, result: null, pending: false, error: null, confirming: false, notice: null }
const CONFIRM_PROMPT = 'Start navigation? Say yes or no.'

export function useDrivingConversation(voice: VoiceState) {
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
      if (answer === 'yes') {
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
      const result = await api.ask({ question: said, now, driver_id: driverId, moving: true, screen: 'map' })
      const confirming = !!result.action
      setView({ question: said, result, pending: false, error: null, confirming, notice: null })
      await voice.speak(confirming ? `${result.answer} ${CONFIRM_PROMPT}` : result.answer)
      if (confirming) listenForConfirm()
    } catch (e) {
      const msg = 'Sorry, I could not get an answer right now.'
      setView({ question: said, result: null, pending: false, error: msg, confirming: false, notice: null })
      await voice.speak(msg)
      console.error(e)
    }
  }, [dispatch, setView, voice, listenForConfirm])

  useEffect(() => { handleRef.current = handleUtterance }, [handleUtterance])

  /** Mic button: stop if listening; otherwise listen (for a question, or a yes/no). */
  const onMic = useCallback(() => {
    if (voice.listening) { voice.stop(); return }
    voice.listen((t) => handleRef.current(t))
  }, [voice])

  const reset = useCallback(() => { voice.stop(); setView(EMPTY) }, [voice, setView])
  return { view, handleUtterance, onMic, reset }
}
