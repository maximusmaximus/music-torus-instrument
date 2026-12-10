# Music Torus Instrument

A playable 3D neon glass musical torus powered by Web Audio and [Rapier](https://github.com/dimforge/rapier) physics. Drop glowing shapes inside the hollow ring, tilt your phone or spin the shell with your thumb, zoom right into the facets, or pair a phone as a wireless tilt-and-touch controller for a computer screen.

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

### Mobile (Standalone Portrait, Physics, Zoom & Paired Controller)

| Vertical start (standalone) | Tilted gravity & voices | Macro pinch zoom | Paired phone controller |
| :---: | :---: | :---: | :---: |
| ![Mobile portrait starting vertical](docs/screenshots/mobile-portrait.png) | ![Mobile portrait tilted with three shapes](docs/screenshots/mobile-tilted.png) | ![Mobile portrait zoomed closely into the torus](docs/screenshots/mobile-zoomed.png) | ![Paired phone touch controller pad](docs/screenshots/mobile-paired.png) |

<details>
<summary>More views (Vol/Size scroll controls &amp; phone landscape)</summary>

<br />

| Scrolled bottom strip (`Vol` &amp; `Size`) | Phone landscape (`844×390`) |
| :---: | :---: |
| ![Scrolled mobile controls showing Vol and Size](docs/screenshots/mobile-controls.png) | ![Music Torus Instrument in mobile landscape](docs/screenshots/mobile-landscape.png) |

</details>

---

## How to Play

### Option 1 — Play directly on your phone (standalone)

1. Open **https://maximusmaximus.github.io/music-torus-instrument/** on your phone (portrait or landscape — no pairing or account needed).
2. Tap **Sphere**, **Prism**, or **Cube** in the bottom-right corner to drop up to **9** shapes from the top rim inside the glass. Audio unlocks automatically on your first tap.
3. Tap **Use tilt** in the top bar if your browser prompts for gyroscope/motion permission (iOS Safari and modern mobile browsers).
4. **Tilt your phone** in any direction to shift real 3D gravity inside the tube so shapes roll smoothly across the triangles. Tap the **crosshair (`◎`)** button anytime to recenter the ring and recalibrate your holding angle.
5. **Drag anywhere** with one thumb to tumble and flick the glass — thumb spin works alongside tilt without snapping back. Tap the **lock** button in the top-right corner to freeze the current spin rate.
6. **Zoom in or out** by pinching with two fingers, tapping/holding **`+`** and **`−`**, or double-tapping the background to jump between close-up and full-fit framing.
7. Swipe the active bottom bar (or tap the amber **`›`** arrow) to reach **Vol** and **Size** controls for the selected shape.

### Option 2 — Pair a phone to control a computer

1. Open **https://maximusmaximus.github.io/music-torus-instrument/** on your computer. A 4-character pairing code appears in the top-left pill; click it to show a large **QR code**.
2. Scan the QR code with your phone — or open the same URL on your phone, tap the **link** icon, enter the 4 characters, and tap **Steer that screen**.
   - Touch devices can also host a room by choosing **Show a code on this screen** inside the link dialog.
3. Once connected, your phone turns into a silent **tilt-and-touch controller** while the computer renders the ring and plays all spatial audio.
   - Pairing on GitHub Pages uses a dedicated per-room Cloudflare Durable Object signaling Worker (`worker/index.ts`) supporting direct WebRTC data channels with automatic HTTP relay fallback when a mobile network blocks peer-to-peer UDP.
   - Tap **Recenter** to re-zero tilt, or **Play solo** anytime to disconnect and return immediately to the standalone 3D torus on your phone.
   - Open the headphone link beside the desktop code to join a room in **listen-only** mode.

---

## Controls Reference

### Mobile & Touch

| Action | Gesture / Control |
| --- | --- |
| Drop a shape inside | Tap **+ Sphere**, **+ Prism**, or **+ Cube** (bottom-right) |
| Spin & flick the torus | Drag anywhere with one finger or thumb |
| Zoom in / out | Pinch with two fingers, tap/hold **`+` / `−`**, or double-tap empty background |
| Lift torus up / down | Drag vertically with two fingers |
| Roll torus on screen | Twist clockwise / counter-clockwise with two fingers |
| Enable / toggle tilt gravity | Tap **Use tilt** / **Tilt** pill (top bar) |
| Recenter view & neutral tilt | Tap the crosshair **`◎`** button |
| Pin a note in place | Drag a shape onto a triangle and release |
| Release a pinned shape | Tap the pinned shape once, or tap **Drop** in the bottom strip |
| Quick voice / drop / remove menu | Press and hold a shape inside the glass |
| Fine volume slider | Press and hold a shape chip or voice button |
| Remove a shape | Tap **`×`**, drag the shape past the outer rim, or drag its chip off the row |
| Lock spin speed / Mute / Fullscreen | Top-right corner buttons |
| About, help & GitHub links | Tap the **`i`** icon (top-left) |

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

## Five Voices & Harmony

Pick a voice before or after adding a shape — each voice shares its neon hue between the button and the 3D shape inside the glass:

| Voice | Character | Default shape | Color |
| --- | --- | --- | --- |
| **Glass** | Singing bowl | Sphere | Cyan |
| **Mallet** | Soft bar | Prism | Amber |
| **Air** | Breath / flute | Cube | Lime |
| **Bell** | Chime | — | Violet |
| **String** | Bowed tone | — | Magenta |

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

Vite starts on port `5173` bound to all interfaces (`host: true`) with an in-memory `/api/rtc` relay (`rtc-dev.ts`) active in both `dev` and `preview`, so you can open it on a computer and a phone on the same LAN immediately.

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
| `app.tsx`, `styles.css` | React UI, touch/gyro orchestration, pairing flow, and About/GitHub modal |
| `view.ts` | Three.js glass torus renderer, auto-fit camera, exponential zoom, and picking |
| `motion.ts`, `cavity.ts` | Torus geometry, W3C screen-space gravity, top-rim spawning, and Rapier physics |
| `gestures.ts`, `stage.ts` | Multi-touch `HandRig`, viewport framing math, and layout helpers |
| `audio.ts`, `theory.ts`, `types.ts` | Spatial Web Audio engine and star-to-torus triangular pitch lattice |
| `pairing.ts`, `protocol.ts` | Pairing URL resolver, peer/seat/liveness state logic, and wire snapshot codec |
| `index.html`, `main.tsx`, `vite.config.ts` | Standalone Vite app entrypoint with local `/api/rtc` middleware |
| `multiplayer.ts`, `rtc-dev.ts` | Browser `P2PRoom` client (WebRTC + HTTP relay) and in-memory dev signaling |
| `worker/` | Cloudflare Worker + per-room SQLite Durable Object deployed for GitHub Pages pairing |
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
