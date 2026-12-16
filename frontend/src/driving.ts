// Driving-mode conversation: ask while moving, and confirm any action by voice.
// The yes/no decision is made here by plain code, never by the LLM, so the assistant
// cannot start an action on its own.
import { useCallback, useState } from 'react'
import { api } from './api'
import type { DrivingView } from './screens/DrivingScreen'
import { useApp } from './state'

const YES = /^(yes|yeah|yep|yup|sure|ok(ay)?|do it|go ahead|start( it)?|please do)\b/i
const NO = /^(no|nope|nah|not now|cancel|stop|don'?t|never ?mind)\b/i

export function parseYesNo(text: string): 'yes' | 'no' | null {
  const t = text.trim().replace(/[.!?,]/g, '')
  if (NO.test(t)) return 'no'
  if (YES.test(t)) return 'yes'
  return null
}

const EMPTY: DrivingView = { question: null, result: null, pending: false, error: null, confirming: false, notice: null }

export function useDrivingConversation(speak: (text: string) => void) {
  const { s, dispatch } = useApp()
  const [view, setView] = useState<DrivingView>(EMPTY)

  const handleUtterance = useCallback(async (text: string) => {
    const said = text.trim()
    if (!said) return

    // Waiting for a spoken confirmation: only yes/no is accepted.
    if (view.confirming && view.result?.action) {
      const answer = parseYesNo(said)
      const zone = view.result.action.zone
      if (answer === 'yes') {
        dispatch({ type: 'navigate', route: view.result.action })
        const msg = `Route to ${zone.split('/')[0]} is on the map.`
        setView((v) => ({ ...v, confirming: false, notice: msg }))
        speak(msg)
      } else if (answer === 'no') {
        setView((v) => ({ ...v, confirming: false, notice: 'OK, not navigating.' }))
        speak('OK, not navigating.')
      } else {
        speak('Please say yes or no.')
      }
      return
    }

    setView({ ...EMPTY, question: said, pending: true })
    try {
      const result = await api.ask({ question: said, now: s.now, driver_id: s.driverId, moving: true, screen: 'map' })
      const confirming = !!result.action
      setView({ question: said, result, pending: false, error: null, confirming, notice: null })
      speak(confirming ? `${result.answer} Start navigation? Say yes or no.` : result.answer)
    } catch (e) {
      const msg = 'Sorry, I could not get an answer right now.'
      setView({ question: said, result: null, pending: false, error: msg, confirming: false, notice: null })
      speak(msg)
      console.error(e)
    }
  }, [view, s.now, s.driverId, dispatch, speak])

  const reset = useCallback(() => setView(EMPTY), [])
  return { view, handleUtterance, reset }
}
