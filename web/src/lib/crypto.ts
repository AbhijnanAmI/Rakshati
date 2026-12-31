/** AES-256-GCM. The key lives only on the phone and in the link's #fragment, which browsers never send. */
export function toBase64Url(bytes: Uint8Array): string {
  let text = ''
  for (const b of bytes) text += String.fromCharCode(b)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export const newKey = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)))

const importKey = (key: string) =>
  crypto.subtle.importKey('raw', fromBase64Url(key), 'AES-GCM', false, ['encrypt', 'decrypt'])

/** `purpose` is authenticated, so the server cannot pass one kind of message off as another. */
export async function seal(key: string, purpose: 'info' | 'point', value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encoder = new TextEncoder()
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(purpose) },
    await importKey(key), encoder.encode(JSON.stringify(value)),
  )
  const out = new Uint8Array(iv.length + cipher.byteLength)
  out.set(iv)
  out.set(new Uint8Array(cipher), iv.length)
  return toBase64Url(out)
}

export async function open<T>(key: string, purpose: 'info' | 'point', blob: string): Promise<T> {
  const bytes = fromBase64Url(blob)
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(purpose) },
    await importKey(key), bytes.slice(12),
  )
  return JSON.parse(new TextDecoder().decode(plain)) as T
}
