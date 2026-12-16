// The app talks to voice only through this interface, so the browser's Web Speech API
// can be swapped for a better speech service without touching the screens.

export interface ListenHandlers {
  /** partial transcript while the driver is still speaking */
  onInterim?: (text: string) => void
  /** final transcript; called once */
  onFinal: (text: string) => void
  /** recognition ended without a final transcript (silence, error, or stop()) */
  onEnd?: (reason: 'no-speech' | 'stopped' | 'error', message?: string) => void
}

export interface VoiceIO {
  readonly canListen: boolean
  readonly canSpeak: boolean
  /** start listening for one utterance */
  listen(h: ListenHandlers): void
  stopListening(): void
  /** speak text; resolves when finished (or immediately if speech is unavailable) */
  speak(text: string): Promise<void>
  cancelSpeech(): void
}

/** Make answer text sound right when read aloud. Display text is unchanged. */
export function toSpeech(text: string): string {
  return text
    .replace(/(\w)\/(\w)/g, '$1, $2')     // "Penn Station/Madison Sq West" -> "Penn Station, Madison Sq West"
    .replace(/\bSq\b/g, 'Square')
    .replace(/\bmi\b/g, 'miles')
    .replace(/~\$/g, 'about $')
    .replace(/(\d)–(\d)/g, '$1 to $2')     // "9–10 PM" -> "9 to 10 PM"
    .replace(/\s+/g, ' ')
    .trim()
}
