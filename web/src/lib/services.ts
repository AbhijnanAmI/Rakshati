import { expandLink } from './api'
import { distance, type LatLng, type Place } from './geo'
import { findUrl, isGoogleMapsLink, isShortLink, parseMapsLink } from './maps-link'

export type Mode = 'foot' | 'bike' | 'car'
export interface Route { path: [number, number][]; metres: number; seconds: number; estimated: boolean }

const FALLBACK_SPEED: Record<Mode, number> = { foot: 1.3, bike: 4, car: 7 }

async function getJson<T>(url: string): Promise<T> {
  const reply = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!reply.ok) throw new Error(`HTTP ${reply.status}`)
  return (await reply.json()) as T
}

/** Searches only when the user submits: OpenStreetMap's free service forbids search-as-you-type. */
export async function findPlaces(query: string, near: LatLng | null): Promise<Place[]> {
  const link = findUrl(query)
  if (link && isGoogleMapsLink(link)) {
    const url = isShortLink(link)
      ? (await expandLink(link)).url
      : link
    const place = parseMapsLink(url)
    if (place) return [place]
    throw new Error('That Google Maps link has no coordinates in it. Search for the place by name instead.')
  }
  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: '6' })
  if (near) {
    params.set('viewbox', [near.lng - 0.5, near.lat + 0.5, near.lng + 0.5, near.lat - 0.5].map((n) => n.toFixed(1)).join(','))
  }
  const rows = await getJson<{ lat: string; lon: string; display_name: string }[]>(
    `https://nominatim.openstreetmap.org/search?${params}`,
  )
  return rows.map((r) => ({ lat: Number(r.lat), lng: Number(r.lon), name: r.display_name }))
}

/** Falls back to a straight-line estimate, so a routing outage never blocks a SafeWalk. */
export async function findRoute(from: LatLng, to: LatLng, mode: Mode): Promise<Route> {
  try {
    const data = await getJson<{ routes: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[] }>(
      `https://routing.openstreetmap.de/routed-${mode}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=simplified&geometries=geojson`,
    )
    const route = data.routes[0]
    if (!route) throw new Error('No route')
    return {
      path: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      metres: route.distance, seconds: route.duration, estimated: false,
    }
  } catch {
    const metres = distance(from, to) * 1.3
    return {
      path: [[from.lat, from.lng], [to.lat, to.lng]],
      metres, seconds: metres / FALLBACK_SPEED[mode], estimated: true,
    }
  }
}
