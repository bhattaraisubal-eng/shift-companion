// Back button + title, shared by the secondary screens.
import { Back, Info } from './Icons'

export function Header({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <button aria-label="Back" onClick={onBack}
        style={{ width: 44, height: 44, flex: 'none', borderRadius: '50%', border: 0, background: 'var(--surface)', color: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
        <Back />
      </button>
      <div style={{ fontSize: 17, fontWeight: 600 }}>{title}</div>
    </div>
  )
}

export function SourceLine({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 12, color: 'var(--text-2)', display: 'flex', alignItems: 'center', gap: 6 }}>
      <Info /> {children}
    </div>
  )
}

export const surface: React.CSSProperties = {
  background: 'var(--surface)', borderRadius: 20, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12,
}
export const secondaryBtn: React.CSSProperties = {
  flex: 1, height: 48, border: '1px solid var(--border)', borderRadius: 12, background: 'transparent', color: 'var(--text)',
  fontSize: 15, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
}
export const sectionLabel: React.CSSProperties = {
  fontSize: 12, fontWeight: 600, color: 'var(--text-2)', letterSpacing: '0.04em', textTransform: 'uppercase',
}
