import { CapacitorHttp } from '@capacitor/core'
import type { CreateResponse, Status, UpdateResponse } from '../../../shared/protocol'
import { isNative, serverOrigin } from './platform'

const TIMEOUT_MS = 12_000

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}
export class NoServerError extends Error {
  constructor() { super('Live sharing needs a server address. Add it in the You tab.') }
}

async function call<T>(path: string, method: string, body?: unknown, token?: string): Promise<T> {
  const origin = serverOrigin()
  if (!origin) throw new NoServerError()
  const url = `${origin}/api${path}`
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  let status: number
  let data: unknown
  if (isNative) {
    // Android throttles a web view's own requests after 5 minutes in the background. Native ones keep going.
    const reply = await CapacitorHttp.request({
      url, method, headers, data: body, responseType: 'json', connectTimeout: TIMEOUT_MS, readTimeout: TIMEOUT_MS,
    })
    status = reply.status
    data = reply.data
  } else {
    const reply = await fetch(url, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    status = reply.status
    data = await reply.json().catch(() => null)
  }
  const result = data && typeof data === 'object' ? (data as T & { error?: string }) : null
  if (status < 200 || status > 299) throw new ApiError(status, result?.error ?? 'request_failed')
  if (!result) throw new ApiError(502, 'unexpected_reply')
  return result
}

export interface Credentials { id: string; token: string }

export const createJourney = (info: string, etaAt: number | null, sos: boolean) =>
  call<CreateResponse>('/journeys', 'POST', { info, etaAt, sos })
export const sendLocation = (c: Credentials, blob: string) =>
  call<UpdateResponse>(`/journeys/${c.id}/location`, 'POST', { blob }, c.token)
export const sendStatus = (c: Credentials, status: Status, etaAt?: number | null) =>
  call<UpdateResponse>(`/journeys/${c.id}/status`, 'POST', { status, etaAt }, c.token)
export const eraseJourney = (c: Credentials) => call<object>(`/journeys/${c.id}`, 'DELETE', undefined, c.token)
export const expandLink = (url: string) => call<{ url: string }>(`/expand?url=${encodeURIComponent(url)}`, 'GET')
