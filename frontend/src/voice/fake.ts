// Scriptable VoiceIO for automated tests (enabled with ?fakevoice=1).
// Tests "speak" by calling window.__voice.say("..."), and read what the app said
// from window.__voice.spoken. It goes through the same code paths as real voice.
import type { ListenHandlers, VoiceIO } from './types'
import { toSpeech } from './types'

declare global {
  interface Window {
    __voice?: { say: (text: string) => boolean; spoken: string[]; listening: () => boolean }
  }
}

export class FakeVoice implements VoiceIO {
  private handlers: ListenHandlers | null = null
  readonly spoken: string[] = []
  readonly canListen = true
  readonly canSpeak = true

  constructor() {
    window.__voice = {
      say: (text) => {
        const h = this.handlers
        if (!h) return false // mic not open: nothing hears it
        this.handlers = null
        h.onInterim?.(text)
        h.onFinal(text)
        return true
      },
      spoken: this.spoken,
      listening: () => this.handlers !== null,
    }
  }

  listen(h: ListenHandlers) { this.handlers = h }
  stopListening() { const h = this.handlers; this.handlers = null; h?.onEnd?.('stopped') }
  speak(text: string) {
    this.spoken.push(toSpeech(text))
    return new Promise<void>((r) => setTimeout(r, 30))
  }
  cancelSpeech() {}
}
