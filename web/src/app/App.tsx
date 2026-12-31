import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ApiError, eraseJourney, NoServerError } from '../lib/api'
import type { LatLng, Place } from '../lib/geo'
import { JourneyMap } from '../lib/Map'
import { isNative, Phone } from '../lib/platform'
import { findPlaces, type Route } from '../lib/services'
import { load, save, type Data } from '../lib/store'
import { JourneyPanel } from './JourneyPanel'
import { Contacts, Places, You } from './Pages'
import { Planner } from './Planner'
import { Sos } from './Sos'
import { locate, useJourney } from './useJourney'

type Tab = 'map' | 'contacts' | 'places' | 'you'

/** Text handed over by the phone's share sheet, such as a Google Maps link. */
function takeSharedText(): string {
  const params = new URLSearchParams(location.search)
  const text = [params.get('url'), params.get('text')].filter(Boolean).join(' ')
  if (location.search) history.replaceState(null, '', '/app/')
  return text
}
const sharedText = takeSharedText()

export function App() {
  const [data, setData] = useState<Data>(load)
  const update = useCallback((change: (d: Data) => Data) => setData(change), [])
  useEffect(() => save(data), [data])

  const journey = useJourney(data, update)
  const { active, fix, accept } = journey
  const [tab, setTab] = useState<Tab>('map')
  const [sos, setSos] = useState(false)
  const [destination, setDestination] = useState<Place | null>(null)
  const [route, setRoute] = useState<Route | null>(null)
  const [query, setQuery] = useState(sharedText)
  const [results, setResults] = useState<Place[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)

  const choose = useCallback((place: Place) => {
    setDestination(place)
    setRoute(null)
    setResults(null)
    setQuery('')
    setMessage(null)
    setTab('map')
  }, [])

  const search = useCallback(async (text: string) => {
    if (!text.trim()) return
    setSearching(true)
    setMessage(null)
    try {
      const found = await findPlaces(text.trim(), fix)
      if (found.length === 1 && /https?:/.test(text)) choose(found[0]!)
      else setResults(found)
    } catch (e) {
      setMessage(e instanceof Error && (e instanceof NoServerError || e.message.startsWith('That Google')) ? e.message
        : 'Search is unavailable right now. You can tap the map to choose a place.')
    } finally {
      setSearching(false)
    }
  }, [choose, fix])

  useEffect(() => { if (sharedText) void search(sharedText) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const searchRef = useRef(search)
  searchRef.current = search
  useEffect(() => {
    if (!isNative) return
    const take = () => void Phone.takeSharedText().then(({ text }) => {
      if (!text) return
      setTab('map')
      setQuery(text)
      void searchRef.current(text)
    })
    const listener = Phone.addListener('sharedText', take)
    take()
    return () => { void listener.then((l) => l.remove()) }
  }, [])
  useEffect(() => { if (active) { setDestination(null); setRoute(null) } }, [active?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const pick = useCallback((p: LatLng) => choose({ ...p, name: 'Pinned location' }), [choose])
  const target = active ? active.destination : destination
  const path = active ? active.route : route?.path
  const saved = useMemo(() => target !== null && data.places.some((p) => p.lat === target.lat && p.lng === target.lng), [target, data.places])

  async function erase() {
    if (data.active) {
      try { await eraseJourney(data.active) } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) throw e
      }
    }
    setData({ name: '', contacts: [], places: [], history: [], active: null })
  }

  const tabButton = (value: Tab, label: string) =>
    <button aria-current={tab === value ? 'page' : undefined} onClick={() => setTab(value)}>{label}</button>

  return (
    <div className="shell">
      <div className="stage">
        {tab === 'map' && <>
          <JourneyMap me={fix} alert={active?.status === 'sos'} destination={target} route={path} saved={data.places} onPick={active ? undefined : pick} />
          {!active && !destination && <div className="search">
            <form role="search" onSubmit={(e: FormEvent) => { e.preventDefault(); void search(query) }}>
              <input type="search" aria-label="Destination" placeholder="Where to? Or paste a Maps link" value={query} onChange={(e) => { setQuery(e.target.value); setResults(null) }} />
              <button className="btn primary" disabled={searching}>{searching ? '…' : 'Search'}</button>
            </form>
            {results && <ul className="results">
              {results.length === 0 && <li><p className="muted">No matches. Try adding the city, or tap the map.</p></li>}
              {results.map((r) => <li key={`${r.lat},${r.lng},${r.name}`}><button onClick={() => choose(r)}>{r.name}</button></li>)}
            </ul>}
          </div>}
          {active ? <JourneyPanel data={data} journey={journey} />
            : destination ? <Planner destination={destination} journey={journey} onRoute={setRoute} saved={saved}
              onSave={() => update((d) => ({ ...d, places: [...d.places, { ...destination, id: crypto.randomUUID() }] }))}
              onCancel={() => { setDestination(null); setRoute(null) }} />
              : <div className="sheet">
                {message && <p className="error" role="alert">{message}</p>}
                {journey.problem && <p className="notice warn" role="status">{journey.problem}</p>}
                <div className="row">
                  <p className="grow muted small">Search, or tap the map to choose where you're going.</p>
                  <button className="btn slim" onClick={() => locate().then(accept, (e: Error) => setMessage(e.message))}>Find me</button>
                </div>
                {data.contacts.length === 0 && <button className="btn" onClick={() => setTab('contacts')}>Add a trusted contact</button>}
              </div>}
        </>}
        {tab === 'contacts' && <Contacts data={data} update={update} />}
        {tab === 'places' && <Places data={data} update={update} onGo={(p) => {
          if (active) setTab('map')
          else choose({ lat: p.lat, lng: p.lng, name: p.name || 'Saved place' })
        }} />}
        {tab === 'you' && <You data={data} update={update} onErase={erase} />}
      </div>
      <nav className="tabs" aria-label="Main">
        {tabButton('map', 'Map')}
        {tabButton('places', 'Places')}
        <button className="sos" onClick={() => setSos(true)} aria-label="SOS, get help">SOS</button>
        {tabButton('contacts', 'Contacts')}
        {tabButton('you', 'You')}
      </nav>
      {sos && <Sos data={data} journey={journey} onClose={() => setSos(false)} />}
    </div>
  )
}
