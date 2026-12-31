import type { Status } from '../../../shared/protocol'
import type { Place } from './geo'
import type { Contact } from './share'

export interface SavedPlace extends Place { id: string }
export interface ActiveJourney {
  id: string
  token: string
  key: string
  status: Status
  etaAt: number | null
  startedAt: number
  destination: Place | null
  route: [number, number][]
  /** A status the server has not confirmed yet. It is retried until it has. */
  pending: boolean
}
export interface PastJourney { id: string; to: string; startedAt: number; endedAt: number; status: Status }
export interface Data {
  name: string
  contacts: Contact[]
  places: SavedPlace[]
  history: PastJourney[]
  active: ActiveJourney | null
}

const KEY = 'rakshati.v1'
const EMPTY: Data = { name: '', contacts: [], places: [], history: [], active: null }
const HISTORY_MS = 30 * 24 * 60 * 60 * 1000

export function load(): Data {
  try {
    const data: Data = { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Data>) }
    return { ...data, history: data.history.filter((h) => h.endedAt > Date.now() - HISTORY_MS) }
  } catch {
    return EMPTY
  }
}

export function save(data: Data): void {
  try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { /* storage blocked: keep going in memory */ }
}
