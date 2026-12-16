// Street map of NYC with demand circles from the data.
// Base map: standard OpenStreetMap tiles (no API key; light use within the OSM tile policy;
// credited in the legend line on the map screen), darkened with a CSS filter to fit the theme. Zone positions are the centre points in data/zones.csv.
// Circles: average pickups at the demo clock's weekday/hour on past weeks (area ~ pickups);
// low-confidence zones (< 30 sample trips) get a dashed outline.
// Route: drawn along streets by the public OSRM demo router when the driver confirms; if
// that is unreachable, a straight dashed line. A route line only, never turn-by-turn navigation.
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useMemo, useRef } from 'react'
import type { MapZone } from '../api'

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ACCENT = '#4CC9A6'
const TOP_N = 12 // only the busiest zones get demand circles, so the map stays calm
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

  // Demand circles.
  useEffect(() => {
    const g = layers.current?.demand
    if (!g) return
    g.clearLayers()
    const max = Math.max(1, ...zones.map((z) => z.avg_pickups))
    const busiest = new Set([...zones].sort((a, b) => b.avg_pickups - a.avg_pickups).slice(0, TOP_N).map((z) => z.zone_id))
    for (const z of zones) {
      if (!busiest.has(z.zone_id) || z.zone_id === targetZoneId) {
        L.circleMarker([z.lat, z.lon], { radius: 3, stroke: false, fillColor: '#A3AAB8', fillOpacity: 0.3, interactive: false }).addTo(g)
        continue
      }
      const hot = z.avg_pickups / max
      const low = z.confidence === 'Low'
      L.circle([z.lat, z.lon], {
        radius: 90 + 330 * Math.sqrt(hot), // metres; area grows with pickups
        stroke: low, color: '#A3AAB8', opacity: 0.5, weight: 1.5, dashArray: low ? '3 5' : undefined,
        fillColor: ACCENT, fillOpacity: 0.12 + 0.28 * hot, interactive: false,
      }).addTo(g)
    }
  }, [zones, targetZoneId])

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
