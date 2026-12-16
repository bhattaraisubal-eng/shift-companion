// Street map of NYC with demand circles from the data.
// Base map: standard OpenStreetMap tiles (no API key; light use within the OSM tile policy;
// credited in the legend line on the map screen), darkened with a CSS filter to fit the theme. Zone positions are the centre points in data/zones.csv.
// Heatmap: hexagons shaded by average pickups at the demo clock's weekday/hour on past weeks,
// spread smoothly from each zone's centre; hexagons near low-sample zones (< 30 trips) are fainter.
// Route: drawn along streets by the public OSRM demo router when the driver confirms; if
// that is unreachable, a straight dashed line. A route line only, never turn-by-turn navigation.
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useMemo, useRef } from 'react'
import type { MapZone } from '../api'

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ACCENT = '#4CC9A6'
// Keep focus points between the top bar (pills + goal strip) and the bottom card.
const PAD_TOP_LEFT: L.PointTuple = [36, 190]
const PAD_BOTTOM_RIGHT: L.PointTuple = [36, 420]
const MIDTOWN: L.LatLngTuple = [40.754, -73.984]

interface Props {
  zones: MapZone[]
  driverZoneId: number | null
  targetZoneId: number | null
  targetLabel?: string
  showRoute: boolean
}

// ---- heatmap geometry -------------------------------------------------------------
const HEX_R = 280          // metres, centre to corner (~500 m across)
const SIGMA = 430         // metres: how far a zone's demand spreads
const MIN_T = 0.2         // don't draw near-empty hexagons
const M_PER_DEG_LAT = 111320

export interface Hex { corners: L.LatLngTuple[]; t: number; low: boolean }

/** Tile the zones' area with pointy-top hexagons; heat = Gaussian-weighted sum of nearby
 *  zones' average pickups, scaled 0..1 (with a gentle curve so mid-demand still shows). */
export function heatHexes(zones: MapZone[]): Hex[] {
  if (!zones.length) return []
  const lat0 = zones.reduce((a, z) => a + z.lat, 0) / zones.length
  const mLon = M_PER_DEG_LAT * Math.cos((lat0 * Math.PI) / 180)
  const pts = zones.map((z) => ({ x: z.lon * mLon, y: z.lat * M_PER_DEG_LAT, p: z.avg_pickups, low: z.confidence === 'Low' }))
  const pad = 3 * SIGMA
  const [x0, x1] = [Math.min(...pts.map((q) => q.x)) - pad, Math.max(...pts.map((q) => q.x)) + pad]
  const [y0, y1] = [Math.min(...pts.map((q) => q.y)) - pad, Math.max(...pts.map((q) => q.y)) + pad]
  const w = Math.sqrt(3) * HEX_R
  const raw: { x: number; y: number; v: number; low: boolean }[] = []
  for (let row = 0, y = y0; y <= y1; row++, y += 1.5 * HEX_R) {
    for (let x = x0 + (row % 2 ? w / 2 : 0); x <= x1; x += w) {
      let v = 0, best = Infinity, low = false
      for (const q of pts) {
        const d2 = (q.x - x) ** 2 + (q.y - y) ** 2
        if (d2 > 9 * SIGMA * SIGMA) continue
        v += q.p * Math.exp(-d2 / (2 * SIGMA * SIGMA))
        if (d2 < best) { best = d2; low = q.low }
      }
      if (v > 0) raw.push({ x, y, v, low })
    }
  }
  const max = Math.max(1e-9, ...raw.map((h) => h.v))
  const out: Hex[] = []
  for (const h of raw) {
    const t = Math.pow(h.v / max, 0.9)
    if (t < MIN_T) continue
    const corners: L.LatLngTuple[] = []
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 30)
      corners.push([(h.y + HEX_R * Math.sin(a)) / M_PER_DEG_LAT, (h.x + HEX_R * Math.cos(a)) / mLon])
    }
    out.push({ corners, t, low: h.low })
  }
  return out
}

/** 0..1 -> amber -> orange -> red. */
export function heatColor(t: number): string {
  const stops: [number, [number, number, number]][] = [[0, [245, 196, 81]], [0.5, [240, 128, 60]], [1, [229, 62, 72]]]
  const i = t <= 0.5 ? 0 : 1
  const [ta, a] = stops[i], [tb, b] = stops[i + 1]
  const k = (t - ta) / (tb - ta)
  const c = a.map((v, j) => Math.round(v + (b[j] - v) * k))
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`
}

const routeCache = new Map<string, L.LatLngTuple[] | null>()

/** Street route between two points from the OSRM demo server; null if unavailable. */
async function streetRoute(a: MapZone, b: MapZone, signal: AbortSignal): Promise<L.LatLngTuple[] | null> {
  const key = `${a.zone_id}-${b.zone_id}`
  if (routeCache.has(key)) return routeCache.get(key)!
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson`
    const r = await fetch(url, { signal })
    const j = await r.json()
    const coords: [number, number][] | undefined = j?.routes?.[0]?.geometry?.coordinates
    const line = coords?.length ? coords.map(([lon, lat]) => [lat, lon] as L.LatLngTuple) : null
    routeCache.set(key, line)
    return line
  } catch {
    if (signal.aborted) throw new Error('aborted')
    return null
  }
}

export default function MapView({ zones, driverZoneId, targetZoneId, targetLabel, showRoute }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layers = useRef<{ demand: L.LayerGroup; focus: L.LayerGroup; route: L.LayerGroup } | null>(null)

  const byId = useMemo(() => new Map(zones.map((z) => [z.zone_id, z])), [zones])
  const driver = driverZoneId != null ? byId.get(driverZoneId) : undefined
  const target = targetZoneId != null ? byId.get(targetZoneId) : undefined

  // Create the map once.
  useEffect(() => {
    if (!el.current) return
    const m = L.map(el.current, {
      zoomControl: false, attributionControl: false, zoomSnap: 0.25, minZoom: 10, maxZoom: 17,
      // Animated zoom can fire after the map is removed (switching screens mid-zoom) and crash.
      zoomAnimation: false,
    }).setView(MIDTOWN, 13)
    L.tileLayer(TILES, { maxZoom: 19 }).addTo(m)
    layers.current = { demand: L.layerGroup().addTo(m), focus: L.layerGroup().addTo(m), route: L.layerGroup().addTo(m) }
    map.current = m
    return () => { m.stop(); m.off(); m.remove(); map.current = null; layers.current = null }
  }, [])

  // Demand heatmap: hexagons shaded by past pickups nearby (see heatHexes).
  const hexes = useMemo(() => heatHexes(zones), [zones])
  useEffect(() => {
    const g = layers.current?.demand
    if (!g) return
    g.clearLayers()
    const renderer = L.canvas({ padding: 0.5 })
    for (const h of hexes) {
      L.polygon(h.corners, {
        renderer, interactive: false,
        stroke: true, color: '#0F1115', weight: 1.2, opacity: 0.7,
        fillColor: heatColor(h.t), fillOpacity: (0.08 + 0.6 * h.t) * (h.low ? 0.5 : 1),
      }).addTo(g)
    }
  }, [hexes])

  // Driver, target highlight and label, and the camera.
  useEffect(() => {
    const m = map.current
    const g = layers.current?.focus
    if (!m || !g) return
    g.clearLayers()
    if (target) {
      L.circle([target.lat, target.lon], { radius: 420, stroke: false, fillColor: ACCENT, fillOpacity: 0.16, interactive: false }).addTo(g)
      L.circle([target.lat, target.lon], { radius: 200, color: ACCENT, weight: 2, opacity: 0.9, fillColor: ACCENT, fillOpacity: 0.3, interactive: false }).addTo(g)
      if (targetLabel) {
        L.tooltip({ permanent: true, direction: 'top', offset: [0, -14], className: 'map-label', interactive: false })
          .setLatLng([target.lat, target.lon]).setContent(targetLabel.replace(/[<>&]/g, '')).addTo(g)
      }
    }
    if (driver) {
      L.marker([driver.lat, driver.lon], {
        icon: L.divIcon({ className: '', html: '<div class="driver-dot"></div>', iconSize: [44, 44], iconAnchor: [22, 22] }),
        interactive: false, keyboard: false,
      }).addTo(g)
    }
    const pts = [driver, target].filter(Boolean) as MapZone[]
    if (pts.length) {
      const b = L.latLngBounds(pts.map((z) => [z.lat, z.lon] as L.LatLngTuple)).pad(0.15)
      m.fitBounds(b, { paddingTopLeft: PAD_TOP_LEFT, paddingBottomRight: PAD_BOTTOM_RIGHT, maxZoom: pts.length > 1 ? 14.5 : 14, animate: true })
    }
  }, [driver, target, targetLabel])

  // Route along streets, once the driver has confirmed.
  useEffect(() => {
    const m = map.current
    const g = layers.current?.route
    if (!m || !g) return
    g.clearLayers()
    if (!showRoute || !driver || !target) return
    const ctrl = new AbortController()
    streetRoute(driver, target, ctrl.signal).then((line) => {
      if (ctrl.signal.aborted) return
      if (line) {
        L.polyline(line, { color: '#0F1115', weight: 9, opacity: 0.9, interactive: false }).addTo(g)
        L.polyline(line, { color: ACCENT, weight: 5, opacity: 1, interactive: false }).addTo(g)
        m.fitBounds(L.latLngBounds(line).pad(0.1), { paddingTopLeft: PAD_TOP_LEFT, paddingBottomRight: PAD_BOTTOM_RIGHT, maxZoom: 15 })
      } else {
        L.polyline([[driver.lat, driver.lon], [target.lat, target.lon]], { color: ACCENT, weight: 3, dashArray: '6 8', interactive: false }).addTo(g)
      }
    }).catch(() => {})
    return () => ctrl.abort()
  }, [showRoute, driver, target])

  return <div ref={el} aria-hidden="true" style={{ position: 'absolute', inset: 0, zIndex: 0, background: 'var(--map-bg)' }} />
}
