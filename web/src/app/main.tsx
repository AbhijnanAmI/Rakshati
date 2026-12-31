import { createRoot } from 'react-dom/client'
import '../ui.css'
import { isNative } from '../lib/platform'
import { App } from './App'

createRoot(document.getElementById('root')!).render(<App />)

if ('serviceWorker' in navigator && import.meta.env.PROD && !isNative) {
  navigator.serviceWorker.register('/sw.js').catch((e: unknown) => console.warn('Offline mode unavailable', e))
}
