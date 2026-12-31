export interface LatLng { lat: number; lng: number }
export interface Fix extends LatLng { acc: number; at: number }
export interface Place extends LatLng { name: string }
/** What a watcher is told about the journey, encrypted. */
export interface JourneyInfo { traveller: string; destination: Place | null; route: [number, number][] }

const rad = (deg: number) => (deg * Math.PI) / 180

export function distance(a: LatLng, b: LatLng): number {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

const ARRIVAL_RADIUS_M = 60
const ARRIVAL_MAX_ACCURACY_M = 75

/** A vague fix never counts: telling a family "arrived" wrongly is worse than telling them late. */
export const isAtDestination = (fix: Fix, destination: LatLng) =>
  fix.acc <= ARRIVAL_MAX_ACCURACY_M && distance(fix, destination) <= ARRIVAL_RADIUS_M

export const isValid = (p: LatLng) =>
  Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180

export const formatDistance = (m: number) =>
  m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 9950 ? 1 : 0)} km`

export const formatTime = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export function formatAgo(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 10) return 'just now'
  if (s < 60) return `${s} sec ago`
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  return `${Math.floor(s / 3600)} hr ago`
}

/** Thins a route to at most `max` points, keeping both ends, so it fits in one message. */
export function thin<T>(points: T[], max: number): T[] {
  if (points.length <= max) return points
  return Array.from({ length: max }, (_, i) => points[Math.round((i * (points.length - 1)) / (max - 1))]!)
}
