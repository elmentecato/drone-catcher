# SkyWatch

**Live demo: https://drone-catcher.drone-catcher.workers.dev** (runs on Cloudflare's free tier; if it ever shows SIMULATED, the free data feed's daily limit was reached)

**Demo video: https://youtu.be/9ysRlikyUp0**

A real-time **airspace-awareness dashboard**, built as a proof-of-concept. It shows live aircraft around Salt Lake City and simulated drones on a retro-arcade-styled map (I shamelessly borrowed the look and feel from Defender, the arcade game). When an airborne track enters a watch zone, it raises an alert that an operator can **Track**, **Acknowledge**, **Log**, **Dismiss** or **Flag for review**. Every connected viewer sees the same alerts and actions in real time.

> **This is a simulation.** Aircraft positions come from public ADS-B broadcasts (the same data flight-tracking websites show). The drones are simulated. The app only *displays and logs* information. It doesn't control or affect any aircraft.

## Why this project exists

1. **To learn** a modern real-time mapping frontend stack: SvelteKit, MapLibre/Mapbox, Cesium, browser video (WebRTC, HLS) and WebSockets.
2. **To show** what that stack can do in an operator-console-style UI: live tracks, geofence alerts, operator actions and a shared event log.

### Ground rules for the project

- **Free tools and services only.** Anything that needs a paid license is swapped for a free alternative (see the table below).
- **The only server code** is a tiny relay that runs on Cloudflare's free tier and is deployed together with the frontend in a single command.

## Tech stack

| Area | Technology | What it does here | License / cost |
|---|---|---|---|
| Frontend framework | **SvelteKit 3 + Svelte 5** (runes) | File-based routing and components. State lives in `.svelte.ts` classes using `$state` / `$derived`. Built as a static single-page app. | MIT, free |
| Language | **TypeScript** | Shared types between the Worker and the UI (`src/lib/shared`) | Free |
| Styling | **Tailwind CSS v4** | Utility classes plus theme variables for the arcade palette | MIT, free |
| UI components | **shadcn-svelte** (built on Bits UI) and **Lucide** icons | Buttons, cards, badges, tabs and toasts. Components are copied into `src/lib/components/ui`, so they can be read and edited. | MIT, free |
| Toasts | **svelte-sonner** | Pop-up notifications on zone entries | MIT, free |
| 2D map | **MapLibre GL JS** | WebGL vector map. A GeoJSON source holds the tracks and a symbol layer draws the pixel sprites, rotated to each aircraft's heading. | BSD-3, free |
| Map tiles | **OpenFreeMap** (OpenStreetMap data) | Vector base map, recoloured into an arcade style at runtime | Free, no API key |
| Mapbox | **Mapbox GL JS** *(optional, not used by default)* | MapLibre began as a copy of Mapbox GL JS v1, so the code is nearly identical. Mapbox needs an account and an access token. | Proprietary, free tier |
| Geospatial math | **Turf.js** | Point-in-polygon test for the watch zone | MIT, free |
| 3D globe | **CesiumJS** | Lazy-loaded 3D view (toggle "3D GLOBE"): aircraft and drones at true altitude with drop lines, the zone as an extruded 3D volume, 2-minute trails, smooth motion between updates, and a chase camera. Uses OpenStreetMap tiles on a flat globe by default; real terrain with an optional free Cesium ion token. | Apache 2.0, free. Terrain needs a free ion token. |
| Video | **hls.js** (HLS camera feed), and the browser's **WebRTC** API | Selecting a track opens a "camera" in the Camera panel: a sample clip of real aerial footage, converted to HLS (360p and 720p) and played with hls.js (native playback in Safari), with a HUD showing the track's live altitude, heading and speed. The **WEBCAM** switch in the Camera panel is a WebRTC demo: one viewer shares their webcam and the other viewers of the same area watch it, peer to peer (the video never goes through our server; the WebSocket only relays the setup messages, and Google's public STUN server helps browsers find each other) | Apache 2.0 / built into browsers, free |
| Real-time transport | **WebSockets** | The server pushes snapshots and alerts; clients send operator actions | Free |
| Hosting and relay | **Cloudflare Workers**, static assets and a **Durable Object** | One Worker serves the built site and the `/ws` endpoint. One Durable Object per watch area polls the data feed, detects zone entries, stores alerts and broadcasts to every viewer. | Free tier |
| Fonts | **Press Start 2P** (pixel font), **Geist** | Arcade titles and numbers; Geist for readable body text | OFL, free |
| Data | **[adsb.lol](https://adsb.lol) API** | Live ADS-B aircraft positions | Free, no key ([ODbL](https://opendatacommons.org/licenses/odbl/) data) |

## Architecture

```
            every 15 s, only while someone is connected
 adsb.lol  ◀──────────────────────────────────────┐
 (ADS-B)                                           │
                                       ┌───────────┴────────────┐
                                       │  Cloudflare Worker     │
 Browser ── GET /, /_app/* ──────────▶ │  · static assets       │
    │                                  │  · /ws ──▶ Durable     │
    └──── WebSocket /ws ◀────────────▶ │           Object       │
          snapshot · alert ·           │   "TrackHub"           │
          alert-update · init          │  · merges sim drones   │
          ▶ action (track/ack/…)       │  · zone-entry detection│
                                       │  · alerts in storage   │
                                       └────────────────────────┘
```

- **Why a relay?** adsb.lol doesn't allow requests from browsers on other sites (it sends no CORS headers). It also allows only **500 requests per day**. The Durable Object makes **one** upstream request every 15 seconds for *all* viewers of an area, and stops polling when nobody is watching it.
- **Watch areas:** the default is Salt Lake City. The **AREA** button (top right of the map) switches to a preset city or to any point you click, by reloading the page with `?lat=..&lon=..`. Each area is its own Durable Object with its own alerts, and the link can be shared (**COPY LINK**). adsb.lol is asked only for aircraft within a circle around that point (40 nm for SLC, 25 nm for custom areas), never for the whole world. Each area being watched at the same time uses its own share of the 500 requests/day, so a public deployment with many areas open at once can reach the limit sooner; the app then falls back to simulated traffic.
- **Fallback:** if the live feed fails or the daily quota is nearly used up, the relay switches to a **simulated** aircraft feed. The header then shows `SIMULATED` instead of `LIVE`.
- **WebSocket Hibernation API:** connections stay open while the Durable Object sleeps between updates, so idle time costs nothing.
- **Shared state:** an operator action (for example *Acknowledge*) goes to the Durable Object, which saves it and broadcasts an `alert-update`, so every open browser stays in sync.
- **Messages:** server → client: `init`, `snapshot`, `alert`, `alert-update`. Client → server: `action`. They're defined in `src/lib/shared/types.ts`.

## Project structure

```
worker/
  index.ts          Worker entry: /ws → Durable Object, everything else → static assets
  track-hub.ts      Durable Object: polling, zone-entry detection, alerts, broadcast
  sim.ts            Simulated aircraft (fallback) and simulated drones
src/lib/shared/     Code shared by the Worker and the UI (types, watch zone)
src/lib/state/      Client state (Svelte 5 runes): connection, tracks, alerts, selection, event log
src/lib/map/        Pixel-art sprites and the arcade map-style transform
src/lib/components/ Map, status bar, alert list/cards, event log (+ shadcn-svelte ui/)
src/routes/         The single dashboard page and layout
wrangler.jsonc      Cloudflare config (assets, Durable Object binding, migrations)
```

## Running locally

**Requirements:** Node.js 22 or newer, and npm.

```bash
npm install
```

Recent npm versions ask before running packages' install scripts. If `wrangler` or `vite` complain about missing binaries, allow the two that are needed:

```bash
npm install-scripts approve esbuild workerd && npm rebuild esbuild workerd
```

Start the app:

```bash
npm run dev
```

Then open http://localhost:5173.

**Optional: real 3D terrain.** The 3D globe works with no setup (flat globe, OpenStreetMap tiles). To see real mountains, get a free token at [cesium.com/ion](https://cesium.com/ion/) (create an account, then *Access Tokens*), and put it in a `.env.local` file in the project root:

```bash
VITE_CESIUM_ION_TOKEN=your-token-here
```

Restart `npm run dev` afterwards. The token ends up in the built JavaScript, so use a token restricted to your site if you deploy publicly.

**Trying the webcam demo.** Open the app in two tabs (or two browsers) on the same area. In one, open the Camera panel, switch to **WEBCAM** and press **SHARE MY WEBCAM** (the browser asks for camera permission; it needs `localhost` or https). In the other, switch to **WEBCAM** and the video appears. The viewers of each area see only that area's webcam. Video only, no microphone. If two machines on different networks can't connect, a strict firewall is blocking peer-to-peer and a TURN relay would be needed (not included).

**Optional: a different camera stream.** The Camera panel plays the sample clip in `static/camera/` (made with ffmpeg; the command is in `static/camera/CREDITS.txt`). To use your own `.m3u8` URL (it must allow cross-origin requests), set `VITE_HLS_URL=https://example.com/stream.m3u8` in `.env.local`.

`npm run dev` starts two processes together:
- **Vite** (port 5173) serves the SvelteKit app with hot reload.
- **`wrangler dev`** (port 8787) runs the Worker and Durable Object locally. Vite forwards `/ws` to it, so the browser always connects to `/ws` on the same site, in development and in production.

> **Use port 5173 while developing.** Port 8787 also serves the site, but from the last production build in `build/`, the way Cloudflare will. It doesn't pick up code changes until you run `npm run build` again.

> **Mind the quota:** each open tab keeps the relay polling adsb.lol, which allows 500 requests per day. Close the tab or stop the server when you're done. If the quota runs out, the app keeps working with simulated data.

### Other scripts

| Command | What it does |
|---|---|
| `npm run check` | Type-checks the app (svelte-check) and the Worker (`tsc`) |
| `npm run build` | Builds the static site into `build/` |
| `npm run deploy` | Builds, then deploys the site and the Worker to Cloudflare |

## Deploying to Cloudflare (free)

1. Create a free Cloudflare account.
2. Log in from the terminal (this opens a browser):
   ```bash
   npx wrangler login
   ```
3. Deploy:
   ```bash
   npm run deploy
   ```
   Wrangler prints the public URL, `https://drone-catcher.<your-subdomain>.workers.dev`.

The Durable Object uses SQLite-backed storage (`new_sqlite_classes` in `wrangler.jsonc`), which the free plan requires.

## Roadmap

- [x] SvelteKit scaffold with Tailwind and shadcn-svelte
- [x] WebSocket relay on a Cloudflare Durable Object, with live ADS-B data and a simulated fallback
- [x] MapLibre 2D map, watch zone, zone-entry alerts and operator actions shared between viewers
- [x] Event log with CSV export
- [x] Retro arcade restyle: thick blue panel borders, pixel font, original pixel sprites, recoloured base map, scanner minimap
- [x] Simulated drones shown as saucer sprites, with their own zone alerts
- [x] Pick another watch area (presets or click the map), shareable by link
- [x] CesiumJS 3D view: true altitude, a 3D zone volume, trails, a chase camera
- [x] HLS "camera feed" with hls.js in the Camera panel (a looping sample clip of real aerial footage, labelled SAMPLE FEED; it isn't a real aircraft camera)
- [x] WebRTC webcam-to-tab demo (Camera panel, WEBCAM switch)
- [ ] Record and replay for demos when real traffic is quiet
- [ ] Public deployment on Cloudflare

## Credits

- Aircraft data: [adsb.lol](https://adsb.lol) (ODbL).
- Map data: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [OpenMapTiles](https://www.openmaptiles.org/), served by [OpenFreeMap](https://openfreemap.org).
- Camera feed footage: "Tree covered mountains" from [Mixkit](https://mixkit.co/free-stock-video/tree-covered-mountains-1762/) (Mixkit Free Video License).
- 3D globe: [CesiumJS](https://cesium.com/platform/cesiumjs/) (Apache 2.0). Base imagery: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, tiles from tile.openstreetmap.org (see the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/); fine for demos, not heavy traffic). Optional terrain: Cesium ion.
- Visual style: inspired by early-1980s Defender arcade game. All sprites are original pixel art drawn for this project.
