import { useEffect, useRef, useState } from 'react'
import { serverOrigin } from '../lib/platform'
import { pinUrl, smsHref, sosText, watchUrl, whatsappHref } from '../lib/share'
import type { Data } from '../lib/store'
import { locate, type JourneyControls } from './useJourney'

const COUNTDOWN_S = 5

/** Calling and texting work at once and without data. Only the live alert waits for the countdown. */
export function Sos({ data, journey, onClose }: { data: Data; journey: JourneyControls; onClose: () => void }) {
  const live = journey.active?.status === 'sos'
  const [left, setLeft] = useState(live ? 0 : COUNTDOWN_S)
  const [failed, setFailed] = useState(false)
  const { raiseSos, accept, fix } = journey
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    heading.current?.focus()
    locate().then(accept).catch(() => {})
  }, [accept])

  useEffect(() => {
    if (left <= 0) return
    const timer = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(timer)
  }, [left])

  useEffect(() => {
    if (left > 0 || live) return
    const raise = () => raiseSos().then(() => setFailed(false), () => setFailed(true))
    void raise()
    const timer = setInterval(raise, 5000)
    return () => clearInterval(timer)
  }, [left, live, raiseSos])

  const active = journey.active
  const link = active && (live || left > 0) ? watchUrl(active.id, active.key) : null
  const text = sosText(data.name, fix, link)
  const sending = live && active?.pending === true

  return (
    <div className="sos-screen" role="dialog" aria-modal="true" aria-labelledby="sos-title">
      <div>
        <h1 id="sos-title" ref={heading} tabIndex={-1}>
          {left > 0 ? `Live SOS starts in ${left}` : live && !sending ? 'Live SOS is on' : serverOrigin() ? 'Starting live SOS…' : 'Get help now'}
        </h1>
        <p aria-live="polite">
          {left > 0 ? 'You can call or text for help now.'
            : !serverOrigin() ? 'Live sharing is not set up on this phone. Call or text for help: those need no internet.'
            : failed || (sending && journey.problem) ? 'No connection yet, still trying. Call or text instead: those need no internet.'
              : live && !sending ? 'Anyone who opens your live link sees your location and this alert. Send it to your contacts below.'
                : 'Connecting…'}
        </p>
        <a className="btn danger call" href="tel:112">Call 112</a>
        {data.contacts.length > 0 ? <>
          <a className="btn primary call" href={smsHref(data.contacts.map((c) => c.phone), text)}>Text all my contacts</a>
          <ul className="list">
            {data.contacts.map((c) => (
              <li key={c.id}>
                <span className="grow truncate" style={{ flex: 1 }}>{c.name}</span>
                <a className="btn slim" href={`tel:${c.phone}`} aria-label={`Call ${c.name}`}>Call</a>
                <a className="btn slim" href={whatsappHref(c.phone, text)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${c.name}`}>WhatsApp</a>
              </li>
            ))}
          </ul>
        </> : <a className="btn primary call" href={smsHref([], text)}>Text someone my location</a>}
        <p className="small">
          {fix ? <>Your location: <a href={pinUrl(fix)} target="_blank" rel="noreferrer">{fix.lat.toFixed(5)}, {fix.lng.toFixed(5)}</a> (within {fix.acc} m)</>
            : 'Finding your location…'}
        </p>
        <button className="btn" onClick={onClose}>{left > 0 ? 'Cancel' : 'Back to map'}</button>
      </div>
    </div>
  )
}
