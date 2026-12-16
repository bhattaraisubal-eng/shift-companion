// React state around a VoiceIO: listening / speaking flags, live transcript, errors.
import { useCallback, useMemo, useRef, useState } from 'react'
import type { VoiceIO } from './types'
import { WebSpeechVoice } from './webSpeech'

export interface VoiceState {
  canListen: boolean
  canSpeak: boolean
  listening: boolean
  speaking: boolean
  interim: string
  error: string | null
  /** listen for one utterance; `onText` gets the final transcript */
  listen: (onText: (text: string) => void, opts?: { onSilence?: () => void }) => void
  stop: () => void
  speak: (text: string) => Promise<void>
  muted: boolean
  setMuted: (m: boolean) => void
}

export function useVoice(io?: VoiceIO): VoiceState {
  const voice = useMemo<VoiceIO>(() => io ?? new WebSpeechVoice(), [io])
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)
  const mutedRef = useRef(muted)
  mutedRef.current = muted

  const listen = useCallback((onText: (text: string) => void, opts?: { onSilence?: () => void }) => {
    setError(null)
    setInterim('')
    setSpeaking(false)
    setListening(true)
    voice.listen({
      onInterim: setInterim,
      onFinal: (t) => { setListening(false); setInterim(''); if (t) onText(t) },
      onEnd: (reason, message) => {
        setListening(false)
        setInterim('')
        if (reason === 'error') setError(message ?? 'Voice error')
        if (reason === 'no-speech') opts?.onSilence?.()
      },
    })
  }, [voice])

  const stop = useCallback(() => { voice.stopListening(); setListening(false) }, [voice])

  const speak = useCallback(async (text: string) => {
    if (mutedRef.current || !voice.canSpeak) return
    setSpeaking(true)
    try { await voice.speak(text) } finally { setSpeaking(false) }
  }, [voice])

  return {
    canListen: voice.canListen, canSpeak: voice.canSpeak,
    listening, speaking, interim, error, listen, stop, speak, muted, setMuted,
  }
}
