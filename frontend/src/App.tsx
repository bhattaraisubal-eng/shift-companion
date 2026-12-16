import { useEffect, useState } from 'react'

type Health = { status: string; data_files: string[] }

export default function App() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setHealth)
      .catch((e) => setError(String(e)))
  }, [])

  return (
    <div className="phone" style={{ padding: 24, gap: 12 }}>
      <h1 style={{ fontSize: 22, margin: 0 }}>Shift Companion</h1>
      <p style={{ color: 'var(--text-2)', margin: 0 }}>Phase 1 skeleton</p>
      <div
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--r-card)',
          padding: 16,
          fontSize: 14,
        }}
      >
        {error && <span style={{ color: 'var(--warning)' }}>Backend not reachable: {error}</span>}
        {!error && !health && <span>Checking backend…</span>}
        {health && (
          <>
            <div style={{ color: 'var(--accent)', fontWeight: 600 }}>Backend: {health.status}</div>
            <div style={{ color: 'var(--text-2)', marginTop: 8 }}>{health.data_files.join(' · ')}</div>
          </>
        )}
      </div>
    </div>
  )
}
