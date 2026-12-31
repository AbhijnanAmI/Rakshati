import { MAX_JOURNEY_MS, type CreateResponse, type Status } from '../shared/protocol'
import type { Result } from './journey'

export { Journey } from './journey'

const ID = /^[A-Za-z0-9_-]{22}$/
const BLOB = /^[A-Za-z0-9_-]{16,4096}$/
const STATUSES: readonly Status[] = ['active', 'sos', 'arrived', 'cancelled']
const SHORT_LINK_HOSTS = ['maps.app.goo.gl', 'goo.gl']

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })

function randomId(bytes: number): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes))
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('Content-Length') ?? 0) > 8192) throw new HttpError(413, 'too_large')
  try {
    const body: unknown = await request.json()
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>
  } catch { /* reported below */ }
  throw new HttpError(400, 'invalid_json')
}

function readBlob(value: unknown): string {
  if (typeof value !== 'string' || !BLOB.test(value)) throw new HttpError(400, 'invalid_blob')
  return value
}

function readEta(value: unknown): number | null {
  if (value === null) return null
  const now = Date.now()
  if (typeof value !== 'number' || !Number.isFinite(value) || value < now - 60_000 || value > now + MAX_JOURNEY_MS) {
    throw new HttpError(400, 'invalid_eta')
  }
  return Math.round(value)
}

function readToken(request: Request): string {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') ?? '')
  if (!match?.[1]) throw new HttpError(401, 'unauthorized')
  return match[1]
}

function respond<T>(result: Result<T>): Response {
  return result.ok ? json(result.value ?? {}) : json({ error: result.error }, result.status)
}

/** Follows one Google short link. Only Google's short-link hosts are ever contacted. */
async function expandLink(raw: string | null): Promise<Response> {
  let url: URL
  try { url = new URL(raw ?? '') } catch { throw new HttpError(400, 'invalid_url') }
  if (url.protocol !== 'https:' || url.port || !SHORT_LINK_HOSTS.includes(url.hostname)) {
    throw new HttpError(400, 'unsupported_url')
  }
  const reply = await fetch(url.href, { redirect: 'manual' })
  const location = reply.headers.get('Location')
  if (!location) throw new HttpError(422, 'link_not_resolved')
  return json({ url: location })
}

async function limit(limiter: RateLimit, request: Request): Promise<void> {
  const { success } = await limiter.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'local' })
  if (!success) throw new HttpError(429, 'rate_limited')
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const [, api, resource, id, action, extra] = url.pathname.split('/')
  if (api !== 'api' || extra !== undefined) throw new HttpError(404, 'not_found')
  const { method } = request

  if (resource === 'expand' && id === undefined && method === 'GET') {
    await limit(env.EXPAND_LIMIT, request)
    return expandLink(url.searchParams.get('url'))
  }
  if (resource !== 'journeys') throw new HttpError(404, 'not_found')

  if (id === undefined && method === 'POST') {
    await limit(env.CREATE_LIMIT, request)
    const body = await readBody(request)
    const info = readBlob(body.info)
    const etaAt = readEta(body.etaAt ?? null)
    const newId = randomId(16)
    const token = randomId(32)
    const state = await env.JOURNEYS.getByName(newId).create(token, info, etaAt, body.sos === true)
    return json({ id: newId, token, state } satisfies CreateResponse, 201)
  }

  if (!id || !ID.test(id)) throw new HttpError(404, 'not_found')
  const journey = env.JOURNEYS.getByName(id)

  if (action === 'live' && method === 'GET') return journey.fetch(request)
  if (action === 'location' && method === 'POST') {
    const token = readToken(request)
    return respond(await journey.addPoint(token, readBlob((await readBody(request)).blob)))
  }
  if (action === 'status' && method === 'POST') {
    const token = readToken(request)
    const body = await readBody(request)
    const status = STATUSES.find((s) => s === body.status)
    if (!status) throw new HttpError(400, 'invalid_status')
    return respond(await journey.setStatus(token, status, body.etaAt === undefined ? undefined : readEta(body.etaAt)))
  }
  if (action === undefined && method === 'DELETE') return respond(await journey.erase(readToken(request)))
  throw new HttpError(404, 'not_found')
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env)
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status)
      console.error(error)
      return json({ error: 'internal' }, 500)
    }
  },
} satisfies ExportedHandler<Env>
