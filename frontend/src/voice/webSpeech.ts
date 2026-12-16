// VoiceIO on the browser's Web Speech API (free; best in desktop Chrome).
// Note: Chrome's speech recognition sends audio to Google's servers.
import { toSpeech, type ListenHandlers, type VoiceIO } from './types'

// Minimal typings: SpeechRecognition is not in TypeScript's DOM lib.
interface SRResult { isFinal: boolean; 0: { transcript: string } }
interface SREvent { resultIndex: number; results: ArrayLike<SRResult> }
interface SRErrorEvent { error: string; message?: string }
interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  onresult: ((e: SREvent) => void) | null
  onerror: ((e: SRErrorEvent) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type SRCtor = new () => SpeechRecognitionLike

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone is blocked. Allow it in Chrome’s address bar.',
  'service-not-allowed': 'Speech recognition is not allowed in this browser.',
  'audio-capture': 'No microphone found.',
  network: 'Speech recognition needs an internet connection.',
}

export class WebSpeechVoice implements VoiceIO {
  private SR: SRCtor | null
  private rec: SpeechRecognitionLike | null = null
  private voice: SpeechSynthesisVoice | null = null

  constructor() {
    const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor }
    this.SR = w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
    if ('speechSynthesis' in window) {
      const pick = () => {
        const vs = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'))
        this.voice = vs.find((v) => /Samantha|Google US English|Aria|Jenny/i.test(v.name)) ?? vs[0] ?? null
      }
      pick()
      speechSynthesis.addEventListener('voiceschanged', pick)
    }
  }

  get canListen() { return this.SR !== null }
  get canSpeak() { return 'speechSynthesis' in window }

  listen(h: ListenHandlers) {
    if (!this.SR) { h.onEnd?.('error', 'Voice input needs Chrome.'); return }
    this.cancelSpeech() // never listen to ourselves
    this.rec?.abort()
    const rec = new this.SR()
    rec.lang = 'en-US'
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 1
    let done = false
    let errored: string | null = null
    rec.onresult = (e) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal && !done) {
          done = true
          h.onFinal(r[0].transcript.trim())
        } else {
          interim += r[0].transcript
        }
      }
      if (!done && interim) h.onInterim?.(interim.trim())
    }
    rec.onerror = (e) => { errored = e.error }
    rec.onend = () => {
      this.rec = null
      if (done) return
      if (errored && errored !== 'no-speech' && errored !== 'aborted') h.onEnd?.('error', ERRORS[errored] ?? `Voice error: ${errored}`)
      else h.onEnd?.(errored === 'aborted' ? 'stopped' : 'no-speech')
    }
    this.rec = rec
    rec.start()
  }

  stopListening() { this.rec?.stop() }

  speak(text: string): Promise<void> {
    if (!this.canSpeak || !text) return Promise.resolve()
    speechSynthesis.cancel()
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(toSpeech(text))
      if (this.voice) u.voice = this.voice
      u.lang = 'en-US'
      u.rate = 1.05
      u.onend = () => resolve()
      u.onerror = () => resolve()
      speechSynthesis.speak(u)
    })
  }

  cancelSpeech() { if (this.canSpeak) speechSynthesis.cancel() }
}
