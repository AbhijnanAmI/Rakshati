import L from 'leaflet'
import { useEffect, useRef } from 'react'
import type { LatLng } from './geo'

interface Props {
  me: LatLng | null
  alert?: boolean
  destination: LatLng | null
  route?: [number, number][]
  trail?: [number, number][]
  saved?: LatLng[]
  onPick?: (point: LatLng) => void
}

const icon = (kind: string, size: number, anchorY = size / 2) =>
  L.divIcon({ className: '', html: `<div class="pin ${kind}" style="width:${size}px;height:${size}px"></div>`, iconSize: [size, size], iconAnchor: [size / 2, anchorY] })

const INDIA: L.LatLngTuple = [22.5, 79]

export function JourneyMap({ me, alert = false, destination, route, trail, saved, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const pick = useRef(onPick)
  pick.current = onPick

  useEffect(() => {
    const m = L.map(box.current!, { zoomControl: false }).setView(INDIA, 4)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m)
    m.on('click', (e) => pick.current?.({ lat: e.latlng.lat, lng: e.latlng.wrap().lng }))
    map.current = m
    layer.current = L.layerGroup().addTo(m)
    const resize = new ResizeObserver(() => m.invalidateSize())
    resize.observe(box.current!)
    return () => { resize.disconnect(); m.remove(); map.current = null }
  }, [])

  useEffect(() => {
    const group = layer.current!
    group.clearLayers()
    if (route && route.length > 1) L.polyline(route, { color: '#4285f4', weight: 5, opacity: 0.55, interactive: false }).addTo(group)
    if (trail && trail.length > 1) L.polyline(trail, { color: '#8db6ff', weight: 4, interactive: false }).addTo(group)
    for (const p of saved ?? []) L.marker([p.lat, p.lng], { icon: icon('saved', 16), interactive: false, keyboard: false }).addTo(group)
    if (destination) L.marker([destination.lat, destination.lng], { icon: icon('dest', 24, 28), interactive: false, keyboard: false }).addTo(group)
    if (me) L.marker([me.lat, me.lng], { icon: icon(alert ? 'sos' : 'me', 22), interactive: false, keyboard: false, zIndexOffset: 500 }).addTo(group)
  }, [me, alert, destination, route, trail, saved])

  // Reframe when the places shown change, not on every movement: that would fight the user's panning.
  const hasMe = me !== null
  useEffect(() => {
    const points: L.LatLngTuple[] = []
    if (me) points.push([me.lat, me.lng])
    if (destination) points.push([destination.lat, destination.lng])
    if (points.length === 1) map.current!.setView(points[0]!, 16)
    else if (points.length) map.current!.fitBounds(L.latLngBounds(points), { padding: [50, 70], maxZoom: 17 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMe, destination?.lat, destination?.lng])

  useEffect(() => {
    if (me && map.current && !map.current.getBounds().contains([me.lat, me.lng])) map.current.panTo([me.lat, me.lng])
  }, [me])

  return <div ref={box} className="map" role="region" aria-label="Map" />
}
