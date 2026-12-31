import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { isEnded, type JourneyState, type LiveMessage, type SealedPoint } from '../../../shared/protocol'
import { open } from '../lib/crypto'
import { distance, formatAgo, formatDistance, formatTime, type Fix, type JourneyInfo } from '../lib/geo'
import { JourneyMap } from '../lib/Map'
import { parseWatchHash, pinUrl } from '../lib/share'
import { useNow } from '../lib/useNow'
import '../ui.css'

const QUIET_MS = 2 * 60_000

interface Live { info: JourneyInfo | null; state: JourneyState | null; fixes: Fix[]; heardAt: number | null; phase: 'connecting' | 'live' | 'offline' | 'gone' | 'badkey' }

function useLive(target: { id: string; key: string } | null): Live {
  const [live, setLive] = useState<Live>({ info: null, state: null, fixes: [], heardAt: null, phase: 'connecting' })
  useEffect(() => {
    if (!target) return
    let socket: WebSocket
    let retry: ReturnType<typeof setTimeout>
    let stopped = false
    let attempts = 0
    let queue = Promise.resolve()

    const decrypt = (p: SealedPoint) => open<Fix>(target.key, 'point', p.blob)
    async function handle(message: LiveMessage) {
      if (message.type === 'gone') {
        stopped = true
        setLive((l) => ({ ...l, phase: 'gone', fixes: [], info: null }))
      } else if (message.type === 'state') {
        setLive((l) => ({ ...l, state: message.state }))
      } else if (message.type === 'point') {
        const fix = await decrypt(message.point)
        setLive((l) => ({ ...l, fixes: [...l.fixes.slice(-499), fix], heardAt: message.point.at }))
      } else {
        const info = await open<JourneyInfo>(target!.key, 'info', message.info)
        const fixes = await Promise.all(message.points.map(decrypt))
        setLive({ info, fixes, state: message.state, heardAt: message.points.at(-1)?.at ?? null, phase: 'live' })
      }
    }
    function connect() {
      const url = new URL(`/api/journeys/${target!.id}/live`, location.href)
      url.protocol = url.protocol.replace('http', 'ws')
      socket = new WebSocket(url)
      socket.onopen = () => { attempts = 0 }
      // Decryption is asynchronous, so handle messages one at a time to keep them in order.
      socket.onmessage = (event: MessageEvent<string>) => {
        if (event.data === 'pong') return
        queue = queue.then(() => handle(JSON.parse(event.data) as LiveMessage)).catch(() => {
          stopped = true
          socket.close()
          setLive((l) => ({ ...l, phase: 'badkey' }))
        })
      }
      socket.onclose = () => {
        if (stopped) return
        // Wait for queued messages: the last one may say the journey is gone.
        queue = queue.then(() => {
          if (stopped) return
          setLive((l) => ({ ...l, phase: 'offline' }))
          retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempts++))
        })
      }
    }
    connect()
    const ping = setInterval(() => { if (socket.readyState === WebSocket.OPEN) socket.send('ping') }, 25_000)
    return () => { stopped = true; clearTimeout(retry); clearInterval(ping); socket.close() }
  }, [target])
  return live
}

function Message({ title, children }: { title: string; children: string }) {
  return <main className="doc"><h1>{title}</h1><p className="muted">{children}</p><p><a href="/">About Rakshati</a></p></main>
}

function Watch() {
  const target = useMemo(() => parseWatchHash(location.hash), [])
  const { info, state, fixes, heardAt, phase } = useLive(target)
  const now = useNow()
  const trail = useMemo(() => fixes.map((f): [number, number] => [f.lat, f.lng]), [fixes])
  const last = fixes.at(-1) ?? null
  const name = info?.traveller || 'Your contact'
  const kind = !state ? null : state.status === 'active' && state.overdue ? 'overdue' : state.status
  const title = kind && {
    active: `${name} is on the way`,
    overdue: `${name} is overdue`,
    sos: `${name} needs help`,
    arrived: info?.destination ? `${name} arrived safely` : `${name} is safe`,
    cancelled: `${name} stopped sharing`,
  }[kind]

  useEffect(() => {
    if (title) document.title = `${title} · Rakshati`
    if (kind === 'sos' || kind === 'overdue') navigator.vibrate?.([400, 200, 400])
  }, [title, kind])

  if (!target || phase === 'badkey') return <Message title="This link is incomplete">Ask the person who sent it to share it again, and open the whole link.</Message>
  if (phase === 'gone') return <Message title="This journey is no longer available">Journeys are deleted 24 hours after they end, or sooner if the traveller chooses.</Message>
  if (!state || !info || !kind) return <Message title="Connecting…">{phase === 'offline' ? 'No connection yet. Trying again.' : 'Opening the live journey.'}</Message>

  const ended = isEnded(state.status)
  const quiet = !ended && heardAt !== null && now - heardAt > QUIET_MS
  return (
    <div className="shell">
      <div className="stage">
        <header className="watch-head" aria-live="polite">
          <h1 className={`status ${kind}`}>{title}</h1>
          {info.destination && <p className="muted small truncate">To {info.destination.name}</p>}
        </header>
        <JourneyMap me={last} alert={kind === 'sos'} destination={info.destination} route={info.route} trail={trail} />
      </div>
      <div className="sheet" style={{ maxHeight: 'none' }}>
        {kind === 'sos' && <p className="notice bad" role="alert">They raised an SOS. Call them now. If you can't reach them, call <a href="tel:112">112</a> and give this location.</p>}
        {kind === 'overdue' && <p className="notice bad" role="alert">They haven't confirmed arriving. Call them to check they're OK.</p>}
        {quiet && <p className="notice warn">No update for over 2 minutes. Their screen may be locked, or they may have no signal.</p>}
        {phase === 'offline' && <p className="notice warn" role="status">You're offline. Reconnecting…</p>}
        <dl className="facts">
          <div><dt>{ended ? 'Ended' : 'Expected by'}</dt><dd>{ended ? formatTime(state.endedAt!) : state.etaAt ? formatTime(state.etaAt) : 'Not set'}</dd></div>
          <div><dt>Distance left</dt><dd>{state.status === 'arrived' ? 'None' : last && info.destination ? formatDistance(distance(last, info.destination)) : 'Unknown'}</dd></div>
          <div><dt>Last update</dt><dd>{heardAt ? formatAgo(heardAt, now) : 'Waiting'}</dd></div>
        </dl>
        {last && <a className="btn" href={pinUrl(last)} target="_blank" rel="noreferrer">Open last location in Google Maps</a>}
      </div>
    </div>
  )
}

window.addEventListener('hashchange', () => location.reload())
createRoot(document.getElementById('root')!).render(<Watch />)
