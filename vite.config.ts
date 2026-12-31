import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** The Android app holds only the traveller's screens. It has no server headers, so the policy goes in the page. */
const androidPage = {
  name: 'android-page',
  transformIndexHtml: (html: string) => html.replace('<head>', `<head>
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self' https://nominatim.openstreetmap.org https://routing.openstreetmap.de; base-uri 'self'; form-action 'self'">`),
}

const page = (name: string): Record<string, string> => ({ [name]: `web/${name}/index.html` })

export default defineConfig(({ mode }) => ({
  root: 'web',
  plugins: [react(), mode === 'android' && androidPage],
  build: {
    outDir: mode === 'android' ? '../dist-android' : '../dist',
    emptyOutDir: true,
    // The security policy forbids data: fonts.
    assetsInlineLimit: 0,
    rollupOptions: {
      input: mode === 'android'
        ? page('app')
        : { landing: 'web/index.html', ...page('app'), ...page('watch'), ...page('privacy') },
    },
  },
  // `npm run dev:api` serves the Worker on this port.
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
}))
