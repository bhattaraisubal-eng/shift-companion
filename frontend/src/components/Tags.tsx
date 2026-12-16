import type { Confidence } from '../api'
import { sourceTag } from '../format'

const CONF_STYLE: Record<Exclude<Confidence, 'None'>, { bg: string; fg: string }> = {
  High: { bg: '#173A33', fg: '#7FDCC2' },
  Medium: { bg: '#2E2A1A', fg: '#E8C77F' },
  Low: { bg: '#3A2417', fg: '#E8A24A' },
}

export function ConfidenceTag({ value, big = false }: { value: Confidence; big?: boolean }) {
  if (value === 'None') return null
  const s = CONF_STYLE[value]
  return (
    <span style={{ background: s.bg, color: s.fg, fontSize: big ? 13 : 12, fontWeight: 600, padding: '6px 10px', borderRadius: 8 }}>
      {value} confidence
    </span>
  )
}

/** Shown when the model was unavailable and the answer came from the rule-based fallback. */
export function ModeTag({ mode, big = false }: { mode?: string; big?: boolean }) {
  if (mode !== 'rules') return null
  return (
    <span title="The assistant was unavailable, so this came from fixed rules over the same data"
      style={{ background: '#2A2F3A', color: '#E8C77F', fontSize: big ? 13 : 12, fontWeight: 600, padding: '6px 10px', borderRadius: 8 }}>
      Backup answer
    </span>
  )
}

export function SourceTag({ source, big = false }: { source: string | null; big?: boolean }) {
  const text = sourceTag(source)
  if (!text) return null
  return (
    <span style={{ background: '#232833', color: '#C9CED8', fontSize: big ? 13 : 12, fontWeight: 500, padding: '6px 10px', borderRadius: 8 }}>
      {text}
    </span>
  )
}
