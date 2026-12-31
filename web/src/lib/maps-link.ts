import { isValid, type Place } from './geo'

const N = '(-?\\d{1,3}(?:\\.\\d+)?)'
/** Most specific first: the pin itself, then an explicit query, then the map's centre. */
const PATTERNS = [
  new RegExp(`!3d${N}!4d${N}`),
  new RegExp(`[?&](?:q|query|destination|daddr|ll)=(?:loc:)?${N},\\s*${N}`),
  new RegExp(`/(?:search|place|dir)/(?:.*/)?${N},\\s*${N}`),
  new RegExp(`@${N},${N}`),
]

export const findUrl = (text: string) => /https?:\/\/[^\s<>"]+/.exec(text)?.[0] ?? null

function parseUrl(text: string): URL | null {
  try { return new URL(text) } catch { return null }
}

export function isShortLink(text: string): boolean {
  const url = parseUrl(text)
  return url !== null && (url.hostname === 'maps.app.goo.gl' || (url.hostname === 'goo.gl' && url.pathname.startsWith('/maps')))
}

export function isGoogleMapsLink(text: string): boolean {
  const url = parseUrl(text)
  return url !== null && (isShortLink(text) || /^((www|maps)\.)?google\.[a-z.]{2,6}$/.test(url.hostname))
}

export function parseMapsLink(text: string): Place | null {
  let url = text.replace(/\+/g, ' ')
  try { url = decodeURIComponent(url) } catch { /* use as it is */ }
  for (const pattern of PATTERNS) {
    const match = pattern.exec(url)
    if (!match) continue
    const point = { lat: Number(match[1]), lng: Number(match[2]) }
    if (!isValid(point)) continue
    const name = /\/place\/([^/@]+)/.exec(url)?.[1]?.trim()
    return { ...point, name: name && !/^-?\d/.test(name) ? name : 'Pinned location' }
  }
  return null
}
