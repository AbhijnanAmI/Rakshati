/** Types shared by the browser and the Worker. The server never sees decrypted content. */
export type Status = 'active' | 'sos' | 'arrived' | 'cancelled'

export interface JourneyState {
  status: Status
  overdue: boolean
  createdAt: number
  etaAt: number | null
  endedAt: number | null
}

/** An encrypted location. `at` is when the server received it. */
export interface SealedPoint {
  at: number
  blob: string
}

export type LiveMessage =
  | { type: 'snapshot'; info: string; state: JourneyState; points: SealedPoint[] }
  | { type: 'state'; state: JourneyState }
  | { type: 'point'; point: SealedPoint }
  | { type: 'gone' }

export interface CreateResponse {
  id: string
  token: string
  state: JourneyState
}

export interface UpdateResponse {
  state: JourneyState
  watchers: number
}

export const isEnded = (s: Status) => s === 'arrived' || s === 'cancelled'
export const MAX_JOURNEY_MS = 24 * 60 * 60 * 1000
