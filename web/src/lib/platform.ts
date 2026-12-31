import type { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation'
import { Capacitor, registerPlugin, type PermissionState, type PluginListenerHandle } from '@capacitor/core'

/** True inside the Android app, false in any browser. */
export const isNative = Capacitor.isNativePlatform()

export const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation')

/** Our own small plugin: android/app/src/main/java/app/rakshati/PhonePlugin.java */
export const Phone = registerPlugin<{
  takeSharedText(): Promise<{ text: string }>
  requestPermissions(): Promise<{ notifications: PermissionState }>
  addListener(event: 'sharedText', listener: () => void): Promise<PluginListenerHandle>
}>('Phone')

const KEY = 'rakshati.server'
const BUILT_IN = (import.meta.env.VITE_SERVER_ORIGIN as string | undefined) || null

/** The Android app has no website of its own, so it must be told which server to use. */
export const canChooseServer = isNative && !BUILT_IN

export function serverOrigin(): string | null {
  if (!isNative) return location.origin
  return BUILT_IN ?? localStorage.getItem(KEY)
}

/** Accepts a pasted https address and keeps only its origin. An empty value clears it. */
export function setServer(input: string): boolean {
  const text = input.trim()
  if (!text) { localStorage.removeItem(KEY); return true }
  try {
    const url = new URL(text.includes('://') ? text : `https://${text}`)
    if (url.protocol !== 'https:' || !url.hostname.includes('.')) return false
    localStorage.setItem(KEY, url.origin)
    return true
  } catch {
    return false
  }
}
