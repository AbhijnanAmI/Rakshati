import { DurableObject } from 'cloudflare:workers'
import {
  isEnded, MAX_JOURNEY_MS,
  type JourneyState, type LiveMessage, type SealedPoint, type Status, type UpdateResponse,
} from '../shared/protocol'

interface Meta extends JourneyState {
  tokenHash: string
  info: string
  touchedAt: number
}

export type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string }

const RETAIN_MS = 24 * 60 * 60 * 1000
const MAX_POINTS = 500
const MAX_WATCHERS = 50

const fail = (status: number, error: string): Result<never> => ({ ok: false, status, error })

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** One Durable Object per journey: its state, encrypted trail, live watchers and overdue timer. */
export class Journey extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  async create(token: string, info: string, etaAt: number | null, sos: boolean): Promise<JourneyState> {
    const now = Date.now()
    const meta: Meta = {
      status: sos ? 'sos' : 'active', overdue: false, createdAt: now, etaAt, endedAt: null,
      tokenHash: await sha256(token), info, touchedAt: now,
    }
    this.ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS points (seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, blob TEXT NOT NULL)',
    )
    await this.save(meta)
    return publicState(meta)
  }

  async addPoint(token: string, blob: string): Promise<Result<UpdateResponse>> {
    const auth = await this.authorize(token)
    if (!auth.ok) return auth
    const meta = auth.value
    if (isEnded(meta.status)) return fail(409, 'journey_ended')

    const point: SealedPoint = { at: Date.now(), blob }
    this.ctx.storage.sql.exec('INSERT INTO points (at, blob) VALUES (?, ?)', point.at, blob)
    this.ctx.storage.sql.exec('DELETE FROM points WHERE seq <= (SELECT MAX(seq) FROM points) - ?', MAX_POINTS)
    meta.touchedAt = point.at
    await this.save(meta)
    this.broadcast({ type: 'point', point })
    return { ok: true, value: this.update(meta) }
  }

  async setStatus(token: string, status: Status, etaAt?: number | null): Promise<Result<UpdateResponse>> {
    const auth = await this.authorize(token)
    if (!auth.ok) return auth
    const meta = auth.value
    // Repeating a final status is fine: the phone retries when it never saw the reply.
    if (isEnded(meta.status)) {
      return meta.status === status ? { ok: true, value: this.update(meta) } : fail(409, 'journey_ended')
    }
    const now = Date.now()
    meta.status = status
    meta.touchedAt = now
    if (etaAt !== undefined) meta.etaAt = etaAt
    if (status !== 'active' || meta.etaAt === null || meta.etaAt > now) meta.overdue = false
    if (isEnded(status)) meta.endedAt = now
    await this.save(meta)
    this.broadcast({ type: 'state', state: publicState(meta) })
    return { ok: true, value: this.update(meta) }
  }

  async erase(token: string): Promise<Result<null>> {
    const auth = await this.authorize(token)
    if (!auth.ok) return auth
    await this.purge()
    return { ok: true, value: null }
  }

  /** Watchers connect here. Holding the link is the permission; its key never reaches the server. */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 })
    const meta = await this.ctx.storage.get<Meta>('meta')
    const pair = new WebSocketPair()
    if (!meta) {
      // Browsers hide HTTP errors on WebSockets, so accept and say why instead.
      pair[1].accept()
      pair[1].send(JSON.stringify({ type: 'gone' } satisfies LiveMessage))
      pair[1].close(1000, 'gone')
      return new Response(null, { status: 101, webSocket: pair[0] })
    }
    if (this.ctx.getWebSockets().length >= MAX_WATCHERS) return new Response('Too many watchers', { status: 429 })
    this.ctx.acceptWebSocket(pair[1])
    const points = this.ctx.storage.sql
      .exec<{ at: number; blob: string }>('SELECT at, blob FROM points ORDER BY seq').toArray()
    pair[1].send(JSON.stringify({ type: 'snapshot', info: meta.info, state: publicState(meta), points } satisfies LiveMessage))
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  webSocketMessage(): void {
    // Watchers are read-only.
  }

  webSocketClose(ws: WebSocket): void {
    try { ws.close() } catch { /* already closed */ }
  }

  async alarm(): Promise<void> {
    const meta = await this.ctx.storage.get<Meta>('meta')
    if (!meta) return
    const now = Date.now()
    if (now >= purgeAt(meta)) return this.purge()
    const due = this.overdueAt(meta)
    if (due !== null && now >= due) {
      meta.overdue = true
      this.broadcast({ type: 'state', state: publicState(meta) })
    }
    await this.save(meta)
  }

  private async authorize(token: string): Promise<Result<Meta>> {
    const meta = await this.ctx.storage.get<Meta>('meta')
    if (!meta) return fail(404, 'not_found')
    if ((await sha256(token)) !== meta.tokenHash) return fail(403, 'forbidden')
    return { ok: true, value: meta }
  }

  private overdueAt(meta: Meta): number | null {
    if (meta.status !== 'active' || meta.overdue || meta.etaAt === null) return null
    return meta.etaAt + Number(this.env.OVERDUE_GRACE_MS)
  }

  private async save(meta: Meta): Promise<void> {
    await this.ctx.storage.put('meta', meta)
    const next = Math.min(purgeAt(meta), this.overdueAt(meta) ?? Infinity)
    if ((await this.ctx.storage.getAlarm()) !== next) await this.ctx.storage.setAlarm(next)
  }

  private async purge(): Promise<void> {
    this.broadcast({ type: 'gone' })
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, 'gone')
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  private update(meta: Meta): UpdateResponse {
    return { state: publicState(meta), watchers: this.ctx.getWebSockets().length }
  }

  private broadcast(message: LiveMessage): void {
    const text = JSON.stringify(message)
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(text) } catch { /* socket is closing */ }
    }
  }
}

function publicState({ status, overdue, createdAt, etaAt, endedAt }: Meta): JourneyState {
  return { status, overdue, createdAt, etaAt, endedAt }
}

/** Data goes 24 hours after a journey ends, or after its phone was last heard from. */
function purgeAt(meta: Meta): number {
  if (meta.endedAt !== null) return meta.endedAt + RETAIN_MS
  return Math.max(meta.touchedAt, Math.min(meta.etaAt ?? 0, meta.createdAt + MAX_JOURNEY_MS)) + RETAIN_MS
}
