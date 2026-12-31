import { useCallback, useEffect, useRef, useState } from 'react'
import { isEnded, MAX_JOURNEY_MS, type Status } from '../../../shared/protocol'
import { ApiError, NoServerError, createJourney, sendLocation, sendStatus } from '../lib/api'
import { newKey, seal } from '../lib/crypto'
import { distance, isAtDestination, thin, type Fix, type JourneyInfo, type Place } from '../lib/geo'
import { BackgroundGeolocation, isNative, Phone } from '../lib/platform'
import type { ActiveJourney, Data } from '../lib/store'

const TICK_MS = 5_000
const RESEND_MS = 30_000
const MOVED_M = 10

const toFix = (p: GeolocationPosition): Fix => ({
  lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), at: p.timestamp,
})

export function locate(): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('This browser has no location support.'))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(toFix(p)),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED
        ? 'Location is blocked. Allow it for this site in your browser settings.'
        : 'Your location could not be found. Try near a window or outdoors.')),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 10_000 },
    )
  })
}

function watchBrowser(onFix: (f: Fix) => void, onError: (e: GeolocationPositionError) => void, options: PositionOptions): () => void {
  const watch = navigator.geolocation?.watchPosition((p) => onFix(toFix(p)), onError, options)
  return () => { if (watch !== undefined) navigator.geolocation.clearWatch(watch) }
}

/** Runs as an Android foreground service, so it continues with the screen locked. */
function watchNative(onFix: (f: Fix) => void, onBlocked: () => void): () => void {
  let stopped = false
  const watch = (async () => {
    // Refusing notifications only hides the notice. Sharing still works.
    await Phone.requestPermissions().catch(() => null)
    if (stopped) return null
    return BackgroundGeolocation.addWatcher({
      backgroundTitle: 'Sharing your live location',
      backgroundMessage: 'People with your link can see where you are. Tap to open Rakshati.',
      requestPermissions: true, stale: false, distanceFilter: 0,
    }, (p, error) => {
      if (error?.code === 'NOT_AUTHORIZED') onBlocked()
      else if (p) onFix({ lat: p.latitude, lng: p.longitude, acc: Math.round(p.accuracy), at: p.time ?? Date.now() })
    })
  })()
  watch.catch(onBlocked)
  return () => {
    stopped = true
    watch.then((id) => { if (id) void BackgroundGeolocation.removeWatcher({ id }) }, () => {})
  }
}

interface StartOptions { destination: Place | null; route: [number, number][]; etaAt: number | null; sos?: boolean }

export function useJourney(data: Data, update: (change: (d: Data) => Data) => void) {
  const [fix, setFix] = useState<Fix | null>(null)
  const [watchers, setWatchers] = useState(0)
  const [sentAt, setSentAt] = useState<number | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const active = data.active
  const activeRef = useRef(active)
  activeRef.current = active
  const fixRef = useRef<Fix | null>(null)
  const sent = useRef<Fix | null>(null)
  const flushing = useRef(false)
  const starting = useRef<Promise<ActiveJourney> | null>(null)

  const accept = useCallback((next: Fix) => { fixRef.current = next; setFix(next) }, [])

  const patch = useCallback((id: string, change: (a: ActiveJourney) => ActiveJourney | null) => {
    update((d) => (d.active?.id === id ? { ...d, active: change(d.active) } : d))
  }, [update])

  const close = useCallback((journey: ActiveJourney) => {
    update((d) => (d.active?.id !== journey.id ? d : {
      ...d, active: null,
      history: [{
        id: journey.id, to: journey.destination?.name ?? 'SOS alert',
        startedAt: journey.startedAt, endedAt: Date.now(), status: journey.status,
      }, ...d.history],
    }))
  }, [update])

  /** Sends whatever the server has not confirmed. Safe to call at any time; failures retry on the next tick. */
  const flush = useCallback(async () => {
    const journey = activeRef.current
    if (!journey || flushing.current) return
    flushing.current = true
    try {
      if (journey.pending) {
        const eta = journey.etaAt === null ? null : Math.max(journey.etaAt, Date.now())
        const reply = await sendStatus(journey, journey.status, journey.status === 'active' ? eta : undefined)
        setWatchers(reply.watchers)
        // The user may have pressed something else while this was in flight.
        patch(journey.id, (a) => (a.status === journey.status && a.etaAt === journey.etaAt ? { ...a, pending: false } : a))
        if (isEnded(journey.status)) return close(journey)
      }
      if (isEnded(journey.status)) return close(journey)
      const latest = fixRef.current
      const last = sent.current
      if (latest && (!last || distance(last, latest) > MOVED_M || latest.at - last.at >= RESEND_MS)) {
        const reply = await sendLocation(journey, await seal(journey.key, 'point', latest))
        sent.current = latest
        setSentAt(Date.now())
        setWatchers(reply.watchers)
      }
      setProblem(null)
    } catch (error) {
      if (error instanceof ApiError && [403, 404, 409].includes(error.status)) {
        close(journey)
        setProblem(isEnded(journey.status) ? null : 'This journey has ended on the server. Start a new one to keep sharing.')
      } else if (error instanceof NoServerError) {
        setProblem(error.message)
      } else {
        setProblem('No connection. Your watchers see your last location. Retrying…')
      }
    } finally {
      flushing.current = false
    }
  }, [close, patch])

  const setStatus = useCallback((status: Status, etaAt?: number | null) => {
    const journey = activeRef.current
    if (!journey) return
    const next = { ...journey, status, etaAt: etaAt === undefined ? journey.etaAt : etaAt, pending: true }
    activeRef.current = next
    patch(journey.id, () => next)
    void flush()
  }, [flush, patch])

  const start = useCallback((options: StartOptions): Promise<ActiveJourney> => {
    starting.current ??= (async () => {
      const key = newKey()
      const destination = options.destination && { ...options.destination, name: options.destination.name.slice(0, 120) }
      const route = thin(options.route, 100).map(([a, b]): [number, number] => [Number(a.toFixed(5)), Number(b.toFixed(5))])
      const info: JourneyInfo = { traveller: data.name.slice(0, 40), destination, route }
      const now = Date.now()
      const etaAt = options.etaAt && Math.min(Math.max(options.etaAt, now), now + MAX_JOURNEY_MS - 60_000)
      const created = await createJourney(await seal(key, 'info', info), etaAt, options.sos ?? false)
      const journey: ActiveJourney = {
        id: created.id, token: created.token, key, status: created.state.status, etaAt,
        startedAt: created.state.createdAt, destination, route, pending: false,
      }
      sent.current = null
      activeRef.current = journey
      update((d) => ({ ...d, active: journey }))
      void flush()
      return journey
    })().finally(() => { starting.current = null })
    return starting.current
  }, [data.name, flush, update])

  /** Raises SOS on the current journey, or opens a new one that has no destination. */
  const raiseSos = useCallback(async () => {
    // If a SafeWalk is being created right now, raise SOS on that one.
    await starting.current?.catch(() => null)
    const journey = activeRef.current
    if (journey?.status === 'sos') return
    if (journey && !isEnded(journey.status)) return setStatus('sos')
    if (journey) sendStatus(journey, journey.status).catch(() => {})
    await start({ destination: null, route: [], etaAt: null, sos: true })
  }, [setStatus, start])

  const id = active?.id
  useEffect(() => {
    if (!id) { setWatchers(0); setSentAt(null); return }
    let hits = 0
    let flushedAt = 0
    let stopped = false
    const onFix = (next: Fix) => {
      if (stopped) return
      accept(next)
      const journey = activeRef.current
      if (journey?.destination && journey.status === 'active') {
        hits = isAtDestination(next, journey.destination) ? hits + 1 : 0
        if (hits >= 2) return setStatus('arrived')
      }
      // Timers slow down in the background, so new positions drive sending too.
      if (Date.now() - flushedAt >= TICK_MS) {
        flushedAt = Date.now()
        void flush()
      }
    }
    const blocked = () => setProblem('Location is blocked, so watchers cannot see you move. Allow it in your phone settings.')
    const onError = (e: GeolocationPositionError) => {
      if (e.code === e.PERMISSION_DENIED) blocked()
    }
    const options = { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 }
    const stopWatching = isNative ? watchNative(onFix, blocked) : watchBrowser(onFix, onError, options)
    const timer = setInterval(() => {
      // Standing still produces no new positions, so ask, or watchers would think the phone died.
      if (!isNative && Date.now() - (fixRef.current?.at ?? 0) > RESEND_MS - TICK_MS) {
        navigator.geolocation?.getCurrentPosition((p) => onFix(toFix(p)), () => {}, { ...options, maximumAge: 0 })
      }
      void flush()
    }, TICK_MS)
    const onOnline = () => void flush()
    window.addEventListener('online', onOnline)

    let lock: WakeLockSentinel | null = null
    const keepAwake = async () => {
      // The Android app keeps sharing with the screen off.
      if (isNative || document.visibilityState !== 'visible' || stopped) return
      const next = await navigator.wakeLock?.request('screen').catch(() => null)
      if (stopped) void next?.release()
      else lock = next ?? null
    }
    void keepAwake()
    document.addEventListener('visibilitychange', keepAwake)
    void flush()
    return () => {
      stopped = true
      stopWatching()
      clearInterval(timer)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', keepAwake)
      void lock?.release()
    }
  }, [id, accept, flush, setStatus])

  return { active, fix, accept, watchers, sentAt, problem, start, setStatus, raiseSos }
}

export type JourneyControls = ReturnType<typeof useJourney>
