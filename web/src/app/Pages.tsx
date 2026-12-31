import { useState, type FormEvent } from 'react'
import { canChooseServer, serverOrigin, setServer } from '../lib/platform'
import { normalizePhone } from '../lib/share'
import type { Data } from '../lib/store'
import type { Place } from '../lib/geo'

interface Props { data: Data; update: (change: (d: Data) => Data) => void }

export function Contacts({ data, update }: Props) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState<string | null>(null)

  function add(event: FormEvent) {
    event.preventDefault()
    const number = normalizePhone(phone)
    if (!name.trim()) return setError('Enter a name.')
    if (!number) return setError('Enter a 10-digit mobile number, or include the country code, like +44…')
    if (data.contacts.some((c) => c.phone === number)) return setError('That number is already in your contacts.')
    update((d) => ({ ...d, contacts: [...d.contacts, { id: crypto.randomUUID(), name: name.trim().slice(0, 60), phone: number }] }))
    setName(''); setPhone(''); setError(null)
  }

  return (
    <main className="page">
      <h1>Trusted contacts</h1>
      <p className="muted">People you can text or WhatsApp in one tap. Saved only on this phone.</p>
      {data.contacts.length > 0 && <ul className="list">
        {data.contacts.map((c) => (
          <li key={c.id}>
            <div style={{ flex: 1, minWidth: 0 }}><div className="truncate">{c.name}</div><div className="muted small">{c.phone}</div></div>
            <button className="btn slim" aria-label={`Remove ${c.name}`}
              onClick={() => update((d) => ({ ...d, contacts: d.contacts.filter((x) => x.id !== c.id) }))}>Remove</button>
          </li>
        ))}
      </ul>}
      <form onSubmit={add} noValidate style={{ display: 'grid', gap: 12 }}>
        <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
        <label className="field">Mobile number<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary">Add contact</button>
      </form>
    </main>
  )
}

export function Places({ data, update, onGo }: Props & { onGo: (p: Place) => void }) {
  return (
    <main className="page">
      <h1>Saved places</h1>
      {data.places.length === 0
        ? <p className="muted">Nothing saved yet. Pick a destination on the map, then choose Save place.</p>
        : <ul className="list">
          {data.places.map((p) => (
            <li key={p.id}>
              <input aria-label="Place name" value={p.name} maxLength={120}
                onChange={(e) => update((d) => ({ ...d, places: d.places.map((x) => (x.id === p.id ? { ...x, name: e.target.value } : x)) }))} />
              <button className="btn slim primary" onClick={() => onGo(p)}>Go</button>
              <button className="btn slim" aria-label={`Remove ${p.name}`}
                onClick={() => update((d) => ({ ...d, places: d.places.filter((x) => x.id !== p.id) }))}>Remove</button>
            </li>
          ))}
        </ul>}
    </main>
  )
}

function ServerAddress() {
  const [value, setValue] = useState(serverOrigin() ?? '')
  const [note, setNote] = useState<string | null>(null)
  return (
    <form style={{ display: 'grid', gap: 12 }} onSubmit={(e) => {
      e.preventDefault()
      if (setServer(value)) { setValue(serverOrigin() ?? ''); setNote('Saved.') }
      else setNote('Enter the full web address, starting with https://')
    }}>
      <label className="field">Server address, needed for live sharing
        <input value={value} onChange={(e) => { setValue(e.target.value); setNote(null) }} inputMode="url" autoCapitalize="none" autoComplete="off" placeholder="https://rakshati.example.workers.dev" />
      </label>
      {note && <p className="small" role="status">{note}</p>}
      <button className="btn">Save address</button>
    </form>
  )
}

const RESULT = { arrived: 'Safe', cancelled: 'Stopped', active: 'Ended', sos: 'SOS' }

export function You({ data, update, onErase }: Props & { onErase: () => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <main className="page">
      <h1>You</h1>
      <label className="field">Your name, shown to people you share with
        <input value={data.name} maxLength={40} onChange={(e) => update((d) => ({ ...d, name: e.target.value }))} />
      </label>
      {canChooseServer && <ServerAddress />}
      <h2>Past journeys</h2>
      {data.history.length === 0 ? <p className="muted">None yet. They stay on this phone for 30 days.</p>
        : <ul className="list">{data.history.map((h) => (
          <li key={h.id}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="truncate">{h.to}</div>
              <div className="muted small">{new Date(h.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · {Math.max(1, Math.round((h.endedAt - h.startedAt) / 60_000))} min</div>
            </div>
            <span className="small">{RESULT[h.status]}</span>
          </li>
        ))}</ul>}
      <h2>Your data</h2>
      <p className="muted small">Shared journeys are encrypted and leave the server 24 hours after they end. {serverOrigin() && <a href={`${serverOrigin()}/privacy/`}>Privacy</a>}</p>
      {asking ? <div className="notice bad" role="alert">
        <p>Delete your contacts, places, history{data.active ? ', and the journey you are sharing now' : ''}? This cannot be undone.</p>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn slim danger" onClick={() => onErase().then(() => setAsking(false), () => setError('Could not reach the server to delete your live journey. Try again when online.'))}>Delete everything</button>
          <button className="btn slim" onClick={() => setAsking(false)}>Keep it</button>
        </div>
        {error && <p style={{ marginTop: 8 }}>{error}</p>}
      </div> : <button className="btn" onClick={() => setAsking(true)}>Delete my data</button>}
    </main>
  )
}
