import type { LatLng } from './geo'
import { serverOrigin } from './platform'

export interface Contact { id: string; name: string; phone: string }

/** Bare 10-digit numbers are treated as Indian mobiles. Returns null when it cannot be a phone number. */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim()
  if (/[^\d\s()+.-]/.test(trimmed)) return null
  let digits = trimmed.replace(/\D/g, '')
  if (trimmed.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null
  if (digits.startsWith('00')) return digits.length >= 10 && digits.length <= 17 ? `+${digits.slice(2)}` : null
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`
  return null
}

export const watchUrl = (id: string, key: string) => `${serverOrigin() ?? ''}/watch/#${id}.${key}`

export function parseWatchHash(hash: string): { id: string; key: string } | null {
  const match = /^#([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(hash)
  return match ? { id: match[1]!, key: match[2]! } : null
}

export const pinUrl = (p: LatLng) => `https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`

export function sosText(name: string, fix: LatLng | null, link: string | null): string {
  return [
    `EMERGENCY: ${name || 'I'} ${name ? 'needs' : 'need'} help.`,
    fix ? `Location: ${pinUrl(fix)}` : 'Location not available yet.',
    link ? `Live: ${link}` : '',
  ].filter(Boolean).join(' ')
}

export function smsHref(phones: string[], text: string, ios = /iPad|iPhone|iPod/.test(navigator.userAgent)): string {
  const body = encodeURIComponent(text)
  return ios ? `sms:/open?addresses=${phones.join(',')}&body=${body}` : `sms:${phones.join(',')}?body=${body}`
}

export const whatsappHref = (phone: string, text: string) =>
  `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
