import { useEffect, useState } from 'react'
import { NoServerError } from '../lib/api'
import { formatDistance, formatTime, type Place } from '../lib/geo'
import { findRoute, type Mode, type Route } from '../lib/services'
import { locate, type JourneyControls } from './useJourney'

const MODES: [Mode, string][] = [['foot', 'Walk'], ['bike', 'Cycle'], ['car', 'Drive']]
const BUFFER_S = 5 * 60

interface Props {
  destination: Place
  journey: JourneyControls
  onRoute: (route: Route | null) => void
  onSave: () => void
  saved: boolean
  onCancel: () => void
}

export function Planner({ destination, journey, onRoute, onSave, saved, onCancel }: Props) {
  const [mode, setMode] = useState<Mode>('foot')
  const [route, setRoute] = useState<Route | null>(null)
  const [minutes, setMinutes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { accept, fix, start } = journey

  useEffect(() => {
    let current = true
    setRoute(null)
    onRoute(null)
    ;(async () => {
      const from = fix && Date.now() - fix.at < 60_000 ? fix : await locate()
      if (!current) return
      accept(from)
      const next = await findRoute(from, destination, mode)
      if (!current) return
      setError(null)
      setRoute(next)
      onRoute(next)
      setMinutes(String(Math.min(1430, Math.ceil((next.seconds + BUFFER_S) / 60))))
    })().catch((e: Error) => current && setError(e.message))
    return () => { current = false }
    // Replan for a new destination or mode, not for every movement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination, mode])

  const amount = Number(minutes)
  const valid = Number.isInteger(amount) && amount >= 1 && amount <= 1430

  async function begin() {
    setBusy(true)
    setError(null)
    try {
      await start({ destination, route: route?.path ?? [], etaAt: Date.now() + amount * 60_000 })
    } catch (e) {
      setError(e instanceof NoServerError ? e.message : 'Could not start. Check your connection and try again.')
      setBusy(false)
    }
  }

  return (
    <div className="sheet">
      <div className="row">
        <h2 className="grow truncate">{destination.name}</h2>
        <button className="btn slim" onClick={onSave} disabled={saved}>{saved ? 'Saved' : 'Save place'}</button>
      </div>
      <div className="seg" role="group" aria-label="How are you travelling?">
        {MODES.map(([value, label]) => <button key={value} aria-pressed={mode === value} onClick={() => setMode(value)}>{label}</button>)}
      </div>
      {error ? <p className="error" role="alert">{error}</p>
        : <p className="muted small">{route
          ? `${formatDistance(route.metres)}, about ${Math.max(1, Math.round(route.seconds / 60))} min${route.estimated ? ' (rough estimate, no route found)' : ''}`
          : 'Finding a route…'}</p>}
      <label className="field">
        Minutes until you should be there{valid && `, by ${formatTime(Date.now() + amount * 60_000)}`}
        <input inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
      </label>
      <div className="row">
        <button className="btn" onClick={onCancel}>Back</button>
        <button className="btn primary grow" onClick={begin} disabled={!valid || busy}>{busy ? 'Starting…' : 'Start SafeWalk'}</button>
      </div>
    </div>
  )
}
