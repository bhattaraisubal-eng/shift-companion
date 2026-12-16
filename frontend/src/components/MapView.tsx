// SVG map from zone centre points (data/zones.csv). No map API.
// Circles: average pickups at the demo clock's weekday/hour on past weeks (area ~ pickups).
// Low-confidence zones (< 30 sample trips) get a dashed outline.
import { useMemo } from 'react'
import type { MapZone } from '../api'

const W = 390
const H = 844
const LON_SCALE = Math.cos((40.75 * Math.PI) / 180) // equirectangular correction at NYC
// Where the focus points should sit on screen: between the top bar and the bottom card.
const FOCUS = { x0: 40, x1: 350, y0: 150, y1: 430 }
const MIN_SPAN_DEG = 0.03 // never zoom in further than ~2 miles across

interface Props {
  zones: MapZone[]
  driverZoneId: number | null
  targetZoneId: number | null
  targetLabel?: string
  showRoute: boolean
  focusZoneIds?: number[]
}

export default function MapView({ zones, driverZoneId, targetZoneId, targetLabel, showRoute }: Props) {
  const byId = useMemo(() => new Map(zones.map((z) => [z.zone_id, z])), [zones])
  const driver = driverZoneId != null ? byId.get(driverZoneId) : undefined
  const target = targetZoneId != null ? byId.get(targetZoneId) : undefined

  const project = useMemo(() => {
    const pts = [driver, target].filter(Boolean) as MapZone[]
    const base = pts.length ? pts : zones.filter((z) => z.borough === 'Manhattan')
    if (!base.length) return () => [W / 2, H / 2] as [number, number]
    const xs = base.map((z) => z.lon * LON_SCALE)
    const ys = base.map((z) => z.lat)
    let [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2
    const spanX = Math.max(maxX - minX, MIN_SPAN_DEG)
    const spanY = Math.max(maxY - minY, MIN_SPAN_DEG)
    const scale = Math.min((FOCUS.x1 - FOCUS.x0) / spanX, (FOCUS.y1 - FOCUS.y0) / spanY)
    const sx = (FOCUS.x0 + FOCUS.x1) / 2
    const sy = (FOCUS.y0 + FOCUS.y1) / 2
    return (z: { lat: number; lon: number }): [number, number] => [
      sx + (z.lon * LON_SCALE - cx) * scale,
      sy - (z.lat - cy) * scale,
    ]
  }, [driver, target, zones])

  const maxPickups = Math.max(1, ...zones.map((z) => z.avg_pickups))
  const radius = (p: number) => 8 + 30 * Math.sqrt(p / maxPickups)
  // Only the busiest zones get demand circles; the rest are faint dots, so the map stays calm.
  const TOP_N = 12
  const busiest = new Set([...zones].sort((a, b) => b.avg_pickups - a.avg_pickups).slice(0, TOP_N).map((z) => z.zone_id))

  const [dx, dy] = driver ? project(driver) : [W / 2, 520]
  const [tx, ty] = target ? project(target) : [0, 0]

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0 }} aria-hidden="true">
      <rect width={W} height={H} fill="var(--map-bg)" />
      {/* Decorative street grid, roughly Manhattan's 29° tilt. Not real streets. */}
      <g stroke="#232833" strokeWidth={10} fill="none">
        <path d="M-10 210 L400 170" /><path d="M-10 420 L400 470" /><path d="M-10 640 L400 600" />
        <path d="M90 -10 L120 860" /><path d="M250 -10 L230 860" />
      </g>
      <g stroke="#1C2028" strokeWidth={4} fill="none">
        <path d="M-10 320 L400 300" /><path d="M-10 530 L400 540" /><path d="M330 -10 L350 860" /><path d="M30 -10 L10 860" />
      </g>

      {zones.map((z) => {
        const [x, y] = project(z)
        if (x < -80 || x > W + 80 || y < -80 || y > H + 80) return null
        if (!busiest.has(z.zone_id) || z.zone_id === targetZoneId) {
          return <circle key={z.zone_id} cx={x} cy={y} r={3} fill="#A3AAB8" opacity={0.25} />
        }
        const r = radius(z.avg_pickups)
        const hot = z.avg_pickups / maxPickups
        const low = z.confidence === 'Low'
        return (
          <g key={z.zone_id}>
            <circle cx={x} cy={y} r={r} fill="#4CC9A6" opacity={0.08 + 0.18 * hot} />
            {low && <circle cx={x} cy={y} r={r} fill="none" stroke="#A3AAB8" strokeOpacity={0.4} strokeDasharray="3 4" />}
          </g>
        )
      })}

      {target && (
        <>
          <circle cx={tx} cy={ty} r={95} fill="#4CC9A6" opacity={0.22} />
          <circle cx={tx} cy={ty} r={50} fill="#4CC9A6" opacity={0.3} />
        </>
      )}
      {target && showRoute && driver && (
        <path d={`M${dx} ${dy} L${tx} ${ty}`} stroke="#4CC9A6" strokeWidth={3} strokeDasharray="6 7" />
      )}
      {driver && (
        <>
          <circle cx={dx} cy={dy} r={11} fill="#F2F4F7" />
          <circle cx={dx} cy={dy} r={20} fill="none" stroke="#F2F4F7" strokeOpacity={0.35} strokeWidth={2} />
        </>
      )}
      {target && targetLabel && (
        <foreignObject x={Math.min(Math.max(tx - 140, 8), W - 288)} y={ty - 78} width={280} height={32}>
          <div style={{
            background: 'var(--surface)', color: '#7FDCC2', fontSize: 12, fontWeight: 600,
            padding: '6px 10px', borderRadius: 8, width: 'max-content', maxWidth: 280,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', margin: '0 auto',
          }}>{targetLabel}</div>
        </foreignObject>
      )}
    </svg>
  )
}
