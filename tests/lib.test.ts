import { describe, expect, it } from 'vitest'
import { newKey, open, seal } from '../web/src/lib/crypto'
import { distance, formatDistance, isAtDestination, thin } from '../web/src/lib/geo'
import { findUrl, isGoogleMapsLink, isShortLink, parseMapsLink } from '../web/src/lib/maps-link'
import { normalizePhone, parseWatchHash, smsHref, sosText } from '../web/src/lib/share'

describe('crypto', () => {
  it('round-trips, including non-Latin text', async () => {
    const key = newKey()
    const value = { name: 'घर', lat: 19.1 }
    expect(await open(key, 'info', await seal(key, 'info', value))).toEqual(value)
  })
  it('rejects the wrong key, the wrong purpose and tampering', async () => {
    const key = newKey()
    const blob = await seal(key, 'point', { lat: 1 })
    await expect(open(newKey(), 'point', blob)).rejects.toThrow()
    await expect(open(key, 'info', blob)).rejects.toThrow()
    await expect(open(key, 'point', (blob[0] === 'A' ? 'B' : 'A') + blob.slice(1))).rejects.toThrow()
  })
  it('keeps the largest journey description within the server limit', async () => {
    const route = Array.from({ length: 100 }, () => [-19.12345, -172.12345])
    const info = { traveller: 'घ'.repeat(40), destination: { lat: -19.1234567, lng: -172.1234567, name: 'घ'.repeat(120) }, route }
    expect((await seal(newKey(), 'info', info)).length).toBeLessThanOrEqual(4096)
  })
})

describe('geo', () => {
  const home = { lat: 19.1, lng: 72.85 }
  it('measures distance', () => {
    expect(distance(home, { lat: 19.11, lng: 72.85 })).toBeCloseTo(1112, -1)
  })
  it('only trusts accurate fixes for arrival', () => {
    expect(isAtDestination({ ...home, acc: 20, at: 0 }, home)).toBe(true)
    expect(isAtDestination({ ...home, acc: 500, at: 0 }, home)).toBe(false)
    expect(isAtDestination({ lat: 19.101, lng: 72.85, acc: 20, at: 0 }, home)).toBe(false)
  })
  it('thins routes but keeps both ends', () => {
    const out = thin(Array.from({ length: 999 }, (_, i) => i), 100)
    expect([out.length, out[0], out.at(-1)]).toEqual([100, 0, 998])
  })
  it('formats distances', () => {
    expect([formatDistance(123), formatDistance(949), formatDistance(2400), formatDistance(15000)]).toEqual(['120 m', '950 m', '2.4 km', '15 km'])
  })
})

describe('Google Maps links', () => {
  it.each([
    ['https://www.google.com/maps/place/Gateway+Of+India/@18.9,72.8,17z/data=!3m1!4b1!4m6!3d18.9219841!4d72.8346543', 18.9219841, 72.8346543, 'Gateway Of India'],
    ['https://maps.google.com/?q=12.9716,77.5946', 12.9716, 77.5946, 'Pinned location'],
    ['https://www.google.com/maps/search/12.9716,+77.5946', 12.9716, 77.5946, 'Pinned location'],
    ['https://www.google.com/maps/search/?api=1&query=-33.86%2C151.20', -33.86, 151.2, 'Pinned location'],
    ['https://www.google.co.in/maps/@28.61,77.2,15z', 28.61, 77.2, 'Pinned location'],
  ])('parses %s', (url, lat, lng, name) => {
    expect(isGoogleMapsLink(url)).toBe(true)
    expect(parseMapsLink(url)).toEqual({ lat, lng, name })
  })
  it('returns null without usable coordinates', () => {
    expect(parseMapsLink('https://www.google.com/maps?q=Pune')).toBeNull()
    expect(parseMapsLink('https://maps.google.com/?q=123,456')).toBeNull()
  })
  it('recognises only real Google hosts', () => {
    expect(isShortLink('https://maps.app.goo.gl/abc')).toBe(true)
    expect(isGoogleMapsLink('https://google.com.evil.example/maps')).toBe(false)
    expect(isGoogleMapsLink('https://evil.example/?u=maps.app.goo.gl')).toBe(false)
    expect(findUrl('Meet here https://maps.app.goo.gl/abc now')).toBe('https://maps.app.goo.gl/abc')
  })
})

describe('sharing', () => {
  it.each([
    ['98765 43210', '+919876543210'], ['098765-43210', '+919876543210'], ['919876543210', '+919876543210'],
    ['+44 7700 900123', '+447700900123'], ['0044 7700 900123', '+447700900123'], ['12345', null], ['call me', null], ['', null],
  ])('normalizes %s', (input, output) => expect(normalizePhone(input)).toBe(output))
  it('accepts only complete watch links', () => {
    const id = 'a'.repeat(22), key = 'b'.repeat(43)
    expect(parseWatchHash(`#${id}.${key}`)).toEqual({ id, key })
    expect(parseWatchHash(`#${id}.${key.slice(1)}`)).toBeNull()
  })
  it('builds SOS messages with and without a location', () => {
    expect(sosText('Asha', { lat: 1, lng: 2 }, 'L')).toBe('EMERGENCY: Asha needs help. Location: https://maps.google.com/?q=1.000000,2.000000 Live: L')
    expect(sosText('', null, null)).toBe('EMERGENCY: I need help. Location not available yet.')
    expect(smsHref(['+911', '+912'], 'a&b', false)).toBe('sms:+911,+912?body=a%26b')
    expect(smsHref(['+911', '+912'], 'a b', true)).toBe('sms:/open?addresses=+911,+912&body=a%20b')
  })
})
