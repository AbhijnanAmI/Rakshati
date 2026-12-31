# Rakshati

A free personal safety app. Share a journey live with people you trust, and reach help fast.

**[Open the web app](https://rakshati.rakshati.workers.dev)** · **[Download for Android](https://github.com/AbhijnanAmI/Rakshati/raw/main/download/Rakshati-0.1.0.apk)** (Android 8 or later)

To install the Android app, open the downloaded file and allow installs from your browser when Android asks.

- **SafeWalk:** pick a destination, set when you expect to arrive, and share a private live link.
- **Overdue check:** the server marks you overdue 5 minutes after your expected time, even if your phone has died.
- **SOS:** call 112, or text your location to all your contacts, with no internet needed. It also turns your live link into an alert.
- **Private:** names, places and locations are encrypted on the phone. The server cannot read them, and deletes them 24 hours after the journey ends.
- **No accounts, API keys or paid services.**

## Limits to know about

- **In a browser, sharing pauses when the page is closed or the screen locks.** The Android app keeps sharing with the screen locked and shows a notification while it does. Some phone makers' battery savers can still stop it, and so can swiping the app away. Watchers always see how old the last update is.
- **There are no push notifications yet.** Watchers see SOS, overdue and arrival only while the link is open. The user sends SOS texts themselves with one tap, because browsers cannot send them automatically.
- **The map services are shared community servers** with fair-use limits. They suit a small launch. Before heavy use, change the providers in `web/src/lib/services.ts` and `web/src/lib/Map.tsx`, and the allowed hosts in `web/public/_headers`.

Rakshati does not replace the emergency services.

## Run it

Needs Node.js 22 or later.

```sh
npm install
npm run build
npm run preview     # the whole app at http://localhost:4173
```

To develop with live reload, run `npm run dev:api` and `npm run dev` in two terminals.

```sh
npm run typecheck
npm test
```

## Deploy for free

Create a free [Cloudflare](https://dash.cloudflare.com/sign-up) account, then:

```sh
npx wrangler login
npm run deploy
```

This publishes to a free `workers.dev` address with HTTPS, which phones require for location access.

## Android app

Needs Java 21 and the Android SDK. The app uses your deployed server, so deploy first, then build with its address (PowerShell):

```powershell
$env:VITE_SERVER_ORIGIN = "https://rakshati.YOUR-NAME.workers.dev"
npm run android:web
cd android
.\gradlew assembleRelease
```

The APK is `android/app/build/outputs/apk/release/app-release.apk`. If you leave the address out, the app asks for it in the You tab.

If Gradle stops with "Unable to establish loopback connection", give Java a short temp folder and try again: `$env:JAVA_TOOL_OPTIONS = "-Djdk.net.unixdomain.tmpdir=C:/Users/Public"`.

**Sign with your own key before giving the app to other people.** Without one, builds are signed with this PC's debug key. Android only installs an update signed with the same key, so changing keys later means everyone must uninstall first. Create a key with `keytool -genkeypair -v -keystore rakshati.jks -alias rakshati -keyalg RSA -keysize 4096 -validity 10000` in `android/`, then add `android/keystore.properties`:

```properties
storeFile=rakshati.jks
storePassword=...
keyAlias=rakshati
keyPassword=...
```

Neither file goes into git. Back both up: if you lose them, you cannot update the app.

## How it fits together

| Path | What it is |
| --- | --- |
| `web/index.html` | Landing page |
| `web/src/app` | The traveller's app, at `/app/` |
| `web/src/watch` | The live page contacts open, at `/watch/` |
| `web/src/lib` | Encryption, maps, sharing and storage |
| `android` | Android app: the traveller's screens plus background location |
| `worker` | API. Each journey is one Durable Object holding encrypted points, live connections and the overdue timer |
| `web/public/sw.js` | Lets the app open without a connection |

The live link is `/watch/#<journey id>.<key>`. Browsers never send the part after `#`, so the key stays out of the server and its logs.

The root `index.html` only forwards the old GitHub Pages address to the live site. `download/` holds the released APK.

`rakshati-landing.html` is the original landing page, kept for reference. It is not published.
