# Music Torus Instrument

A playable 3D neon glass musical torus powered by Web Audio and [Rapier](https://github.com/dimforge/rapier) physics. Drop glowing shapes inside the hollow ring, attach any of **15 distinct voices** to each shape independently, tilt your phone or spin the shell with your thumb, zoom right into the facets, or pair a phone over **Wi-Fi or cellular** as a wireless tilt-and-touch controller for another screen.

[![Play Live on GitHub Pages](https://img.shields.io/badge/Play%20Live-GitHub%20Pages-3dfff2?style=for-the-badge&logo=githubpages&logoColor=05060a)](https://maximusmaximus.github.io/music-torus-instrument/)
[![GitHub Repo](https://img.shields.io/badge/GitHub-music--torus--instrument-c084fc?style=for-the-badge&logo=github&logoColor=white)](https://github.com/maximusmaximus/music-torus-instrument)
[![CI](https://github.com/maximusmaximus/music-torus-instrument/actions/workflows/ci.yml/badge.svg)](https://github.com/maximusmaximus/music-torus-instrument/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/maximusmaximus/music-torus-instrument?color=d6ff3a)](https://github.com/maximusmaximus/music-torus-instrument/releases)

- **Live App (GitHub Pages):** https://maximusmaximus.github.io/music-torus-instrument/
- **Repository:** https://github.com/maximusmaximus/music-torus-instrument
- **Issues & Feedback:** https://github.com/maximusmaximus/music-torus-instrument/issues

---

## Screenshots

### Desktop

![Music Torus Instrument on desktop](docs/screenshots/desktop.png)

### Mobile (Standalone Portrait, Voices & Selection, Zoom & Paired Controller)

| Vertical start (standalone) | Selected shape, tilt & voices | Macro pinch zoom | Paired phone controller |
| :---: | :---: | :---: | :---: |
| ![Mobile portrait starting vertical](docs/screenshots/mobile-portrait.png) | ![Mobile portrait tilted with distinct selected voices](docs/screenshots/mobile-tilted.png) | ![Mobile portrait zoomed closely into the torus](docs/screenshots/mobile-zoomed.png) | ![Paired phone touch controller pad with centered LINKED toast](docs/screenshots/mobile-paired.png) |

<details>
<summary>More views (scrolled 15-voice strip &amp; phone landscape)</summary>

<br />

| Scrolled 15-voice strip (bidirectional fade cues) | Phone landscape (`844×390`) |
| :---: | :---: |
| ![Scrolled mobile voice row with left and right fade gradients](docs/screenshots/mobile-controls.png) | ![Music Torus Instrument in mobile landscape](docs/screenshots/mobile-landscape.png) |

</details>

---

## How to Play

### Option 1 — Play directly on your phone (standalone)

1. Open **https://maximusmaximus.github.io/music-torus-instrument/** on your phone (portrait or landscape — no pairing or account needed).
2. Tap any of the **15 voices** along the scrollable voice bar to audition a quick D4 preview chime and pre-pick a starting sound, or jump straight in by tapping **+ Sphere**, **+ Prism**, or **+ Cube** along the bottom row to drop up to **9** shapes inside the glass. Audio unlocks automatically on your first tap.
3. Tap a **numbered shape pill** in the **Select** row — or tap a shape directly inside the 3D glass — to highlight it (marked with a bright white halo both in the bar and around the 3D object) without changing its current voice. Then tap any voice in the full-width voice row to attach that sound immediately. Tap the already-selected pill again to mute or wake that shape.
4. Use **Size** (`−` / `+`) and **Vol** (`−` / `+`) right beside it on the same row to sculpt the selected object, and drag the full-width **triangle density slider** (`△4`–`△36`) beside the `1 / 2 / 3` chord buttons to change harmonic resolution.
5. Tap **TILT OFF** directly beneath the top bar to enable gyroscope gravity (switches to **TILT ON** when active). Tilt your phone to shift real 3D gravity inside the tube, and tap **RECENTER** anytime to re-fit the ring and recalibrate your holding angle.
6. **Drag anywhere** with one thumb to tumble and flick the glass — thumb spin blends cleanly with tilt without snapping back. Use the top-right **lock** icon to freeze spin speed and the **sound** emoji (`🔊` / `🔇`) next to it to mute.
7. **Zoom in or out** by pinching with two fingers, tapping/holding the left-edge **`+`** and **`−`** rail, or double-tapping empty background space.

### Option 2 — Pair a phone to control a computer (Wi-Fi or cellular)

1. Open **https://maximusmaximus.github.io/music-torus-instrument/** on your computer. Tap the 4-character pairing code beside the **`i`** icon on the top left to show a large **QR code** and a one-tap **Copy link** button.
2. Scan the QR code with your phone — or open the same URL on your phone (on Wi-Fi or cellular), tap the **link** icon next to **`i`**, enter the 4 characters, and tap **Steer that screen**.
   - Touch devices can also host a room via **Show a code on this screen** inside the link dialog.
3. Once connected, a glowing **LINKED** badge appears top-center between the link and lock buttons, and your phone becomes a silent **tilt-and-touch controller** while the host screen renders the ring and plays all spatial audio (if the host browser kept autoplay muted, tap the **Tap to enable sound** pill at the top of the host screen).
   - Pairing on GitHub Pages runs through a per-room Cloudflare Durable Object using **WebSocket Hibernation** (`/api/ws`) with zero SQLite row writes, transparent **HTTP polling fallback** (`/api/rtc`) bridged bidirectionally with WebSocket peers, support for browsers/WebViews without `RTCPeerConnection`, and opportunistic upgrade to a **ping/pong-verified direct WebRTC DataChannel** that drops cleanly back to cloud relay during Wi-Fi ↔ cellular switches.
   - Locking your phone or briefly switching apps automatically reconnects you to the same room code when you return.
   - Tap **RECENTER** to re-zero tilt, or **PLAY SOLO** right beside **TILT ON / OFF** to disconnect and return to standalone 3D mode.
   - Desktop also includes a headphone icon beside the code pill to open a **listen-only** tab.

---

## Controls Reference

### Top Bar & Sub-Bar

| Location | Control | Action |
| --- | --- | --- |
| Top-left | **`i`** | About, quick help & GitHub links |
| Top-left | **Link** / **4-letter code** | Join a room or show the host QR code & **Copy link** button |
| Top-center | **LINKED** toast | Live connection indicator (plus room code and `Direct` / `Relay` mode on controllers) |
| Top-right | **Lock** (`🔓` / `🔒`) | Freeze or release the current torus spin velocity |
| Top-right | **Sound** (`🔊` / `🔇`) | Mute or unmute audio (also mutes the paired host screen when controlling remotely) |
| Top-right (desktop) | **Fullscreen** | Enter or exit fullscreen |
| Second row | **RECENTER** | Fit the ring to the viewport and recalibrate neutral tilt angle |
| Second row | **TILT OFF** / **TILT ON** | Toggle gyroscope tilt gravity (with **PLAY SOLO** alongside while controlling remotely) |

### Mobile & Touch

| Action | Gesture / Control |
| --- | --- |
| Audition a voice (0 shapes) | Tap any button in the full-width 15-voice strip |
| Drop a shape inside | Tap **+ Sphere**, **+ Prism**, or **+ Cube** along the bottom row |
| Select an existing shape | Tap its numbered chip in the **Select** row or tap it directly in the 3D glass |
| Mute / wake selected shape | Tap its already-selected chip in the **Select** row |
| Change selected shape's sound | Swipe the full-width 15-voice row (edge fades & **`‹` / `›`** cues show more voices) and tap a voice |
| Adjust size & volume | Use **Size** (`−` / `+`) and **Vol** (`−` / `+`) side-by-side on the same row |
| Adjust triangle density & chords | Drag the full-width **`△4`–`△36`** slider or tap **`1`**, **`2`**, **`3`** |
| Spin & flick the torus | Drag anywhere with one finger or thumb |
| Zoom in / out | Pinch with two fingers, tap/hold left-edge **`+` / `−`**, or double-tap empty background |
| Lift torus up / down | Drag vertically with two fingers |
| Roll torus on screen | Twist clockwise / counter-clockwise with two fingers |
| Pin / release a note in place | Drag a shape onto a triangle to pin; tap it once or tap **Drop** to release |
| Quick voice / drop / remove menu | Press and hold a shape inside the glass |
| Fine vertical volume slider | Press and hold a shape chip or voice button |
| Remove a shape | Tap **`×`**, drag the shape past the outer rim, or drag its chip off the row |

### Desktop (Mouse & Keyboard)

| Input | Action |
| --- | --- |
| Left-drag & flick | Turn and spin the ring |
| Scroll wheel / **`+`** **`-`** | Zoom in and out |
| Double-click background / **`0`** | Toggle zoom / recenter & fit view |
| **`←`** / **`→`** | Slow down or speed up spin by 1% |
| **`↑`** / **`↓`** | Nudge free shapes upward / downward |
| Scroll over a shape chip or voice | Adjust that shape's volume |
| **`Delete`** / **`Backspace`** | Remove the selected shape |
| **`Escape`** | Close open dialogs or popovers |

---

## Fifteen Voices & Harmony

Tap a voice before placing a shape to hear a short D4 preview, or select any placed shape to switch its voice instantaneously — each voice shares its neon color between the button, the `Select` chip, and the 3D glass shape inside the ring:

| Voice | Character | Default shape | Color |
| --- | --- | --- | --- |
| **Glass** | Crystalline singing bowl | Sphere | Cyan (`#3dfff2`) |
| **Mallet** | Warm wooden marimba bar | Prism | Amber (`#ffe14a`) |
| **Air** | Soft breath / flute | Cube | Lime (`#d6ff3a`) |
| **Bell** | Shimmering harmonic chime | — | Violet (`#c084fc`) |
| **String** | Bowed detuned ensemble | — | Magenta (`#ff2bd6`) |
| **Organ** | Drawbar pipe organ | — | Sky (`#60a5fa`) |
| **Synth** | Warm detuned saw pad | — | Rose (`#fb7185`) |
| **Bass** | Deep sub-octave tone | — | Emerald (`#34d399`) |
| **Harp** | Bright plucked shimmer | — | Gold (`#fbbf24`) |
| **Brass** | Bold resonant horn | — | Orange (`#f97316`) |
| **Reed** | Hollow woody clarinet / oboe | — | Chartreuse (`#a3e635`) |
| **Choir** | Ethereal vocal formant pad | — | Fuchsia (`#e879f9`) |
| **Kalimba** | Sparkly thumb-piano tines | — | Teal (`#2dd4bf`) |
| **Pad** | Wide blooming cosmic shimmer | — | Indigo (`#818cf8`) |
| **Pulse** | Punchy retro square lead | — | Coral (`#f43f5e`) |

- **Triangle density (`△4`–`△36`):** Rebuilds both the rendered glass shell and the Rapier trimesh cavity collider to match.
- **Chord merge (`1` / `2` / `3`):** `1` plays the single triangle under each shape, `2` adds the minor third across the shared diagonal, and `3` completes the minor triad using the adjacent fifth column.
- **Right-edge dots:** Show active pitch classes around the circle of fifths.

---

## Run Locally

Requires **Node.js 22+**.

```bash
git clone https://github.com/maximusmaximus/music-torus-instrument.git
cd music-torus-instrument
npm install
npm run dev
```

Vite starts on port `5173` bound to all interfaces (`host: true`) with an in-memory `/api/rtc` relay (`rtc-dev.ts`) active in both `dev` and `preview` (which the browser client falls back to automatically when `/api/ws` is absent), so you can open it on a computer and a phone on the same LAN immediately.

| Script | Description |
| --- | --- |
| `npm run dev` | Start local Vite dev server with built-in `/api/rtc` pairing |
| `npm run build` | Build static production bundle into `dist/` (uses `VITE_RTC_URL` if set) |
| `npm run preview` | Preview the production `dist/` bundle with local `/api/rtc` pairing |
| `npm test` | Run all Node unit tests (`node --experimental-strip-types --test *.test.ts`) |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |

> Note: Mobile browsers typically require **HTTPS** (or `localhost`) for gyroscope (`DeviceOrientationEvent`) sensors. Use the live GitHub Pages URL or a local HTTPS tunnel when testing tilt from a physical phone.

---

## Project Layout & Deployment

| File / Folder | Purpose |
| --- | --- |
| `app.tsx`, `styles.css` | React UI, touch/gyro orchestration, unified top chrome, pairing flow, and About/GitHub modal |
| `view.ts` | Three.js glass torus renderer, camera-facing selection ring, auto-fit camera, exponential zoom, and picking |
| `motion.ts`, `cavity.ts` | Torus geometry, W3C screen-space gravity, top-rim spawning, and Rapier physics |
| `gestures.ts`, `stage.ts` | Multi-touch `HandRig`, viewport framing math, and layout helpers |
| `audio.ts`, `theory.ts`, `types.ts` | 15-voice spatial Web Audio engine (with D4 audition preview) and star-to-torus pitch lattice |
| `pairing.ts`, `protocol.ts` | HTTP/WebSocket signaling URL resolver, transport/peer/seat logic, and `v: 1` wire snapshot codec |
| `index.html`, `main.tsx`, `vite.config.ts` | Standalone Vite app entrypoint with local `/api/rtc` middleware |
| `multiplayer.ts`, `rtc-dev.ts` | Browser `P2PRoom` client (WebSocket relay, HTTP fallback, ping-verified WebRTC DataChannel) and local dev signaling |
| `worker/` | Cloudflare Worker + per-room Durable Object WebSocket Hibernation relay (`/api/ws`) bridged with in-memory `/api/rtc` |
| `server/` & [`HOST_SYNC.md`](./HOST_SYNC.md) | Drop-in Postgres `/api/rtc` handler and sync checklist for custom TanStack Start hosts |
| `.github/workflows/pages.yml` | Builds `dist/` with `VITE_RTC_URL` and publishes to GitHub Pages on pushes to `main` |

To redeploy the Cloudflare signaling Worker:

```bash
npx wrangler deploy -c worker/wrangler.jsonc
```

---

## Credits & Links

- **Repository:** [github.com/maximusmaximus/music-torus-instrument](https://github.com/maximusmaximus/music-torus-instrument)
- **Pattern source:** [github.com/maximusmaximus/secret-pattern-music](https://github.com/maximusmaximus/secret-pattern-music)
- **Paper:** Áureo Puerta Carreño — [DOI 10.5281/zenodo.24096984](https://doi.org/10.5281/zenodo.24096984) · [thesecretpatternofmusic.com](https://thesecretpatternofmusic.com)
- **Physics:** [Rapier](https://github.com/dimforge/rapier) (`@dimforge/rapier3d-compat`)
- **Icons:** [Xero Emoji](https://github.com/maximusmaximus/xeroemoji) by Max Infeld (CC BY 4.0)
