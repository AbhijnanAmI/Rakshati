import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { unstable_startWorker } from 'wrangler'
import type { CreateResponse, LiveMessage, UpdateResponse } from '../shared/protocol'

const GRACE_MS = 1000
const BLOB = 'x'.repeat(40)
let worker: Awaited<ReturnType<typeof unstable_startWorker>>
let base: string
let ip = 0

beforeAll(async () => {
  worker = await unstable_startWorker({
    config: 'wrangler.jsonc',
    // Not the built site: these tests are about the API.
    assets: 'web/public',
    bindings: { OVERDUE_GRACE_MS: { type: 'plain_text', value: String(GRACE_MS) } },
    dev: { server: { port: 0 }, inspector: false, persist: false, watch: false, logLevel: 'error' },
  })
  base = (await worker.url).origin
})
afterAll(() => worker?.dispose())

const call = (path: string, method = 'GET', body?: unknown, token?: string, from = `10.0.0.${++ip}`) =>
  fetch(`${base}/api${path}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'CF-Connecting-IP': from, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  })

async function create(etaAt: number | null = Date.now() + 60_000, sos = false): Promise<CreateResponse> {
  const reply = await call('/journeys', 'POST', { info: BLOB, etaAt, sos })
  expect(reply.status).toBe(201)
  return (await reply.json()) as CreateResponse
}

async function watch(id: string) {
  const messages: LiveMessage[] = []
  const socket = new WebSocket(`${base.replace('http', 'ws')}/api/journeys/${id}/live`)
  socket.onmessage = (e) => messages.push(JSON.parse(String(e.data)) as LiveMessage)
  const until = async (test: (m: LiveMessage) => boolean) => {
    for (let i = 0; i < 200; i++) {
      const hit = messages.find(test)
      if (hit) return hit
      await new Promise((r) => setTimeout(r, 50))
    }
    throw new Error(`Not received. Got: ${JSON.stringify(messages)}`)
  }
  return { until, close: () => socket.close() }
}

describe.concurrent('journeys', () => {
  it('streams the past and new points to a watcher, then the arrival', async () => {
    const j = await create()
    await call(`/journeys/${j.id}/location`, 'POST', { blob: 'a'.repeat(40) }, j.token)
    const w = await watch(j.id)
    expect(await w.until((m) => m.type === 'snapshot')).toMatchObject({ info: BLOB, points: [{ blob: 'a'.repeat(40) }], state: { status: 'active' } })
    const sent = await call(`/journeys/${j.id}/location`, 'POST', { blob: 'b'.repeat(40) }, j.token)
    expect(((await sent.json()) as UpdateResponse).watchers).toBe(1)
    await w.until((m) => m.type === 'point' && m.point.blob === 'b'.repeat(40))
    await call(`/journeys/${j.id}/status`, 'POST', { status: 'arrived' }, j.token)
    await w.until((m) => m.type === 'state' && m.state.status === 'arrived')
    w.close()
  })

  it('marks a silent journey overdue by itself, and clears that when extended', async () => {
    const j = await create(Date.now() + 2500)
    const w = await watch(j.id)
    await w.until((m) => m.type === 'state' && m.state.overdue)
    const reply = await call(`/journeys/${j.id}/status`, 'POST', { status: 'active', etaAt: Date.now() + 60_000 }, j.token)
    expect(((await reply.json()) as UpdateResponse).state.overdue).toBe(false)
    w.close()
  })

  it('raises and clears SOS, and can start in SOS', async () => {
    const j = await create()
    const w = await watch(j.id)
    await call(`/journeys/${j.id}/status`, 'POST', { status: 'sos' }, j.token)
    await w.until((m) => m.type === 'state' && m.state.status === 'sos')
    await call(`/journeys/${j.id}/status`, 'POST', { status: 'active' }, j.token)
    await w.until((m) => m.type === 'state' && m.state.status === 'active')
    w.close()
    expect((await create(null, true)).state).toMatchObject({ status: 'sos', etaAt: null })
  })

  it('only lets the owner change or erase a journey', async () => {
    const j = await create()
    const wrong = 'z'.repeat(43)
    expect((await call(`/journeys/${j.id}/location`, 'POST', { blob: BLOB }, wrong)).status).toBe(403)
    expect((await call(`/journeys/${j.id}/status`, 'POST', { status: 'arrived' }, wrong)).status).toBe(403)
    expect((await call(`/journeys/${j.id}`, 'DELETE', undefined, wrong)).status).toBe(403)
    expect((await call(`/journeys/${j.id}/location`, 'POST', { blob: BLOB })).status).toBe(401)
  })

  it('stays ended, but accepts a repeated final status', async () => {
    const j = await create()
    const status = (s: string) => call(`/journeys/${j.id}/status`, 'POST', { status: s }, j.token)
    expect((await status('arrived')).status).toBe(200)
    expect((await status('arrived')).status).toBe(200)
    expect((await status('active')).status).toBe(409)
    expect((await call(`/journeys/${j.id}/location`, 'POST', { blob: BLOB }, j.token)).status).toBe(409)
  })

  it('erases a journey and tells watchers it is gone', async () => {
    const j = await create()
    const w = await watch(j.id)
    await w.until((m) => m.type === 'snapshot')
    expect((await call(`/journeys/${j.id}`, 'DELETE', undefined, j.token)).status).toBe(200)
    await w.until((m) => m.type === 'gone')
    expect((await call(`/journeys/${j.id}/location`, 'POST', { blob: BLOB }, j.token)).status).toBe(404)
    const late = await watch(j.id)
    await late.until((m) => m.type === 'gone')
  })

  it('rejects bad input', async () => {
    const bad = async (body: unknown) => (await call('/journeys', 'POST', body)).status
    expect(await bad({ info: '<script>', etaAt: null })).toBe(400)
    expect(await bad({ info: 'x'.repeat(5000), etaAt: null })).toBe(400)
    expect(await bad({ info: 'x'.repeat(9000), etaAt: null })).toBe(413)
    expect(await bad({ info: BLOB, etaAt: 5 })).toBe(400)
    expect(await bad([])).toBe(400)
    expect((await call('/nope')).status).toBe(404)
  })

  it('will not fetch anything but Google short links', async () => {
    for (const url of ['http://maps.app.goo.gl/x', 'https://example.com/', 'https://maps.app.goo.gl.evil.example/', 'https://localhost/', 'https://maps.app.goo.gl:8443/x', 'x']) {
      expect((await call(`/expand?url=${encodeURIComponent(url)}`)).status, url).toBe(400)
    }
  })

  it('limits how fast one address can create journeys', async () => {
    const codes: number[] = []
    for (let i = 0; i < 25; i++) codes.push((await call('/journeys', 'POST', { info: BLOB, etaAt: null }, undefined, '10.9.9.9')).status)
    expect(codes[0]).toBe(201)
    expect(codes).toContain(429)
  })
})
