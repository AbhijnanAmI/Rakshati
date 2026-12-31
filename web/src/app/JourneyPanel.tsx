import { Share } from '@capacitor/share'
import { useState } from 'react'
import { isEnded } from '../../../shared/protocol'
import { distance, formatAgo, formatDistance, formatTime } from '../lib/geo'
import { isNative } from '../lib/platform'
import { smsHref, watchUrl, whatsappHref } from '../lib/share'
import type { Data } from '../lib/store'
import { useNow } from '../lib/useNow'
import type { JourneyControls } from './useJourney'

const EXTEND_MS = 15 * 60_000

export function JourneyPanel({ data, journey }: { data: Data; journey: JourneyControls }) {
  const now = useNow()
  const [sharing, setSharing] = useState(false)
  const [copied, setCopied] = useState(false)
  const active = journey.active!
  const { status, destination, etaAt } = active
  const link = watchUrl(active.id, active.key)
  const text = destination
    ? `Follow my journey live on Rakshati${etaAt ? `. I expect to arrive by ${formatTime(etaAt)}` : ''}: ${link}`
    : `Follow my location live on Rakshati: ${link}`

  if (isEnded(status)) {
    return <div className="sheet" aria-live="polite"><h2>Telling your watchers…</h2>
      <p className="muted small">{journey.problem ?? 'One moment.'}</p></div>
  }

  const sos = status === 'sos'
  const late = !sos && etaAt !== null && now > etaAt

  async function share() {
    if (isNative) {
      await Share.share({ title: 'My live journey', text }).catch(() => {})
    } else if (navigator.share) {
      // Closing the share sheet rejects, which is not an error.
      await navigator.share({ title: 'My live journey', text }).catch(() => {})
    } else {
      await navigator.clipboard.writeText(text).then(() => setCopied(true), () => window.prompt('Copy your live link:', link))
    }
  }

  return (
    <div className="sheet">
      <div className="row">
        <div className="grow">
          <h2 className="truncate">{sos ? 'Live SOS is on' : `To ${destination?.name ?? 'your destination'}`}</h2>
          <p className="muted small">
            {[
              etaAt !== null && !sos && `Expected by ${formatTime(etaAt)}`,
              destination && journey.fix && `${formatDistance(distance(journey.fix, destination))} away`,
              `${journey.watchers} watching`,
              journey.sentAt ? `shared ${formatAgo(journey.sentAt, now)}` : 'waiting for location',
            ].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      {journey.problem && <p className="notice warn" role="status">{journey.problem}</p>}
      {late && <div className="notice warn" role="alert">
        <p>You're past your expected time. Are you OK? Watchers see you as overdue 5 minutes after it.</p>
        <button className="btn slim" style={{ marginTop: 8 }} onClick={() => journey.setStatus('active', now + EXTEND_MS)}>I'm OK, add 15 min</button>
      </div>}
      <button className="btn primary" onClick={() => setSharing(!sharing)} aria-expanded={sharing}>Share live link</button>
      {sharing && <>
        <div className="row">
          <button className="btn slim grow" onClick={share}>{copied ? 'Link copied' : 'Share or copy'}</button>
          {data.contacts.length > 0 && <a className="btn slim grow" href={smsHref(data.contacts.map((c) => c.phone), text)}>Text all</a>}
        </div>
        {data.contacts.map((c) => (
          <a key={c.id} className="btn slim" href={whatsappHref(c.phone, text)} target="_blank" rel="noreferrer">WhatsApp {c.name}</a>
        ))}
      </>}
      <div className="row">
        {sos && destination && <button className="btn grow" onClick={() => journey.setStatus('active')}>I'm safe, keep going</button>}
        <button className="btn good grow" onClick={() => journey.setStatus('arrived')}>{sos ? "I'm safe, stop sharing" : "I've arrived"}</button>
        {!sos && <button className="btn grow" onClick={() => journey.setStatus('cancelled')}>Stop</button>}
      </div>
      <p className="muted small">{isNative
        ? 'Sharing continues with the screen locked. Swiping the app away may stop it.'
        : 'Keep this screen open. Phones stop sharing location when a web app is closed or the screen locks.'}</p>
    </div>
  )
}
