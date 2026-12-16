// Bottom bar on the online screen: type a question, or tap the mic.
import { useState } from 'react'
import { Mic, Send } from './Icons'

export default function AskBar({ onAsk, onMic, busy, listening = false, interim = '', micAvailable = true }: {
  onAsk: (q: string) => void
  onMic: () => void
  busy: boolean
  listening?: boolean
  interim?: string
  micAvailable?: boolean
}) {
  const [text, setText] = useState('')
  const submit = () => {
    const q = text.trim()
    if (!q || busy) return
    onAsk(q)
    setText('')
  }
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); submit() }}
      style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--surface)', borderRadius: 999, padding: '8px 8px 8px 20px' }}
    >
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={listening ? (interim || 'Listening…') : micAvailable ? 'Ask anything, or tap to talk' : 'Ask anything'}
        aria-label="Ask Companion"
        style={{ flex: 1, minWidth: 0, background: 'transparent', border: 0, outline: 'none', color: 'var(--text)', fontSize: 14, fontFamily: 'inherit', height: 44 }}
      />
      {text.trim() && (
        <button type="submit" aria-label="Send" disabled={busy}
          style={{ width: 44, height: 44, borderRadius: '50%', border: 0, background: 'transparent', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
          <Send />
        </button>
      )}
      <button type="button" aria-label={listening ? 'Stop listening' : 'Talk to Companion'} onClick={onMic} disabled={!micAvailable}
        style={{ width: 56, height: 56, borderRadius: '50%', border: 0, background: listening ? '#7FDCC2' : 'var(--accent)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flex: 'none', opacity: micAvailable ? 1 : 0.4 }}>
        <Mic />
      </button>
    </form>
  )
}
