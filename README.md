# Music Torus Instrument

A playable 3D neon glass musical torus powered by click-free binaural Web Audio (**A = 432 Hz** default concert pitch + sweepable 3-band parametric EQ) and [Rapier](https://github.com/dimforge/rapier) physics. Drop glowing shapes inside the hollow ring, attach any of **15 distinct voices** to each shape independently, audition **20 multi-key presets** right from the stage or **`i`** menu (or save your own personal setups), **share any preset slug or full custom setup via URL**, tilt your phone sideways into **full-bleed landscape play mode**, listen in **binaural 3D spatial audio** (`3D Wide` / `3D Inside`), or pair a phone over **Wi-Fi or cellular** to steer and sculpt the desktop sound live.

[![Play Live on GitHub Pages](https://img.shields.io/badge/Play%20Live-GitHub%20Pages-3dfff2?style=for-the-badge&logo=githubpages&logoColor=05060a)](https://maximusmaximus.github.io/music-torus-instrument/)
[![GitHub Repo](https://img.shields.io/badge/GitHub-music--torus--instrument-c084fc?style=for-the-badge&logo=github&logoColor=white)](https://github.com/maximusmaximus/music-torus-instrument)
[![CI](https://github.com/maximusmaximus/music-torus-instrument/actions/workflows/ci.yml/badge.svg)](https://github.com/maximusmaximus/music-torus-instrument/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/maximusmaximus/music-torus-instrument?color=d6ff3a)](https://github.com/maximusmaximus/music-torus-instrument/releases)

- **Live App (GitHub Pages):** https://maximusmaximus.github.io/music-torus-instrument/
- **Try Direct Preset Links:** [Aurora Vortex (432 Hz)](https://maximusmaximus.github.io/music-torus-instrument/?preset=aurora-vortex) · [Glass Rain Wheel (432 Hz)](https://maximusmaximus.github.io/music-torus-instrument/?preset=glass-rain-wheel) · [Starlight Harp (444 Hz / C5=528)](https://maximusmaximus.github.io/music-torus-instrument/?preset=starlight-harp-cascade) · [Deep Space Monolith (428 Hz)](https://maximusmaximus.github.io/music-torus-instrument/?preset=deep-space-monolith)
- **Repository:** https://github.com/maximusmaximus/music-torus-instrument
- **Issues & Feedback:** https://github.com/maximusmaximus/music-torus-instrument/issues

---

## Screenshots

### Desktop Stage, Presets & Advanced Studio Tools (`432 Hz` Tuning + Live 3-Band EQ)

| Desktop Stage (`3D Inside` + Prev/Next Preset Stepper) | 20 Presets, Global Most Popular & My Presets | Advanced Tab (`432 Hz` Shift, Live EQ Curve & Share URL) |
| :---: | :---: | :---: |
| ![Music Torus Instrument on desktop](docs/screenshots/desktop.png) | ![Presets menu with Most Popular and My Presets on desktop](docs/screenshots/desktop-presets.png) | ![Advanced tab with 432 Hz concert pitch and interactive 3-band EQ](docs/screenshots/desktop-advanced.png) |

### Mobile (Portrait, Presets, Advanced EQ & Paired Controller)

| Vertical start + Preset Stepper | Presets & Most Popular (`i`) | Advanced `432 Hz` & Live EQ (`i`) | Paired Phone Controller |
| :---: | :---: | :---: | :---: |
| ![Mobile portrait starting vertical with preset stepper](docs/screenshots/mobile-portrait.png) | ![Mobile Info modal showing Most Popular presets](docs/screenshots/mobile-presets.png) | ![Mobile Advanced tab with 432 Hz concert pitch and draggable EQ curve](docs/screenshots/mobile-advanced.png) | ![Paired phone touch controller pad with preset stepper and LINKED toast](docs/screenshots/mobile-paired.png) |

### Mobile Landscape Play Mode (Auto-Hidden Controls)

Tilting a phone sideways automatically hides all buttons, menus, and steppers so you can perform full-bleed with your active setup; rotating back upright restores every menu immediately.

![Full-bleed mobile landscape play mode with controls hidden](docs/screenshots/mobile-landscape.png)

<details>
<summary>More views (tilted voices, macro pinch zoom &amp; scrolled 15-voice strip)</summary>

<br />

| Selected shape, tilt &amp; voices | Macro pinch zoom | Scrolled 15-voice strip (bidirectional fade cues) |
| :---: | :---: | :---: |
| ![Mobile portrait tilted with distinct selected voices](docs/screenshots/mobile-tilted.png) | ![Mobile portrait zoomed closely into the torus](docs/screenshots/mobile-zoomed.png) | ![Scrolled mobile voice row with left and right fade gradients](docs/screenshots/mobile-controls.png) |

</details>

---

## How to Play

### Option 1 — Play directly on your phone (standalone)

1. Open **https://maximusmaximus.github.io/music-torus-instrument/** on your phone (no pairing or account needed).
2. Step straight through all **20 multi-key presets** using the **`‹` / `›`** preset switcher pill beneath the top bar — or tap its label (or **`i`** top-left) to open the **Presets** tab with globally synced **Most Popular** top 3 (+ **More popular** `#4–#8`) and **My Presets** custom saves. Every preset smoothly crossfades in with its own concert tuning (`415`–`444 Hz`), sculpted 3-band EQ, Circle-of-Fifths pins, and tangential launch physics.
3. Open **`i` → Advanced** to fine-tune **Concert Pitch (`A4 = 432 Hz` default)** anywhere from `392–480 Hz` (with `±1 / ±0.5 Hz` nudges, `415 / 432 / 440 / 444 / 448 Hz` presets, and **Reset 432 Hz**), sculpt **Low / Mid (Q) / High** gain and frequency right on the **interactive draggable EQ curve** with live FFT harmonic spectrum, and copy your exact **Share This Setup** URL.
4. Or build from scratch: tap any of the **15 voices** along the scrollable voice bar to audition a quick preview chime and pre-pick a starting sound, then tap **+ Sphere**, **+ Prism**, or **+ Cube** to drop up to **9** shapes inside the glass. Audio unlocks automatically on your first tap.
5. Tap a **numbered shape pill** in the **Select** row — or tap a shape directly inside the 3D glass — to highlight it without changing its current voice, then tap any voice to assign it immediately. Tap the already-selected pill again to mute or wake that shape.
6. Use **Size** (`−` / `+`) and **Vol** (`−` / `+`) side by side, and drag the full-width **triangle density slider** (`△4`–`△36`) beside the `1 / 2 / 3` chord buttons.
7. **Tilt sideways to landscape** anytime to hide all menus and perform full-screen with your active shapes, pinned chords, and spin pattern; rotate back upright to bring the menus back.
8. Choreographed demos keep gyroscope tilt off by default (with 3 dedicated **Tilt On** showcases); tap **TILT OFF / ON** anytime to toggle live gyroscope gravity, **RECENTER** to re-fit and recalibrate, **drag anywhere** to spin/flick (lock icon freezes speed), and **pinch / `+` `−` / double-tap** to zoom.
9. Wearing earbuds or headphones on mobile? Open **`i` → Settings** to switch **Spatial Audio** from loud phone-speaker **Off** mode into full-range binaural **3D Wide** or **3D Inside** (`28 Hz` bass, per-ear ITD/ILD/head-shadow spatialization, zoom depth, and glass-hall reverb).

### Shareable Preset Slugs & Full-Setup URLs

- Selecting any built-in preset updates the address bar automatically to a clean link such as `?preset=aurora-vortex`.
- Modifying **any** setting — shapes, voices, sizes, volumes, pins, grid density, chords, spin, zoom, spatial mode, `A4 Hz` tuning, or 3-band EQ — automatically generates a compact URL-safe `?s=...` snapshot right in the address bar and inside **`i` → Share / Advanced**.
- Copy and paste that link to anyone to recreate your exact ring, voices, pins, concert pitch, and EQ immediately on load.

### Option 2 — Pair a phone to control a computer (Wi-Fi or cellular)

1. Open **https://maximusmaximus.github.io/music-torus-instrument/** on your computer. Tap the 4-character pairing code beside the **`i`** icon on the top left to show a large **QR code** and a one-tap **Copy link** button.
2. Scan the QR code with your phone — or open the same URL on your phone (on Wi-Fi or cellular), tap the **link** icon next to **`i`**, enter the 4 characters, and tap **Steer that screen**.
   - Touch devices can also host a room via **Show a code on this screen** inside the link dialog.
3. Once connected, a glowing **LINKED** badge appears top-center between the link and lock buttons, and your phone becomes a silent **tilt-and-touch controller** while the host screen renders the ring and plays all spatial audio (if the host browser kept autoplay muted, tap the **Tap to enable sound** pill at the top of the host screen).
   - **Live Remote Tuning & EQ:** Adjusting **Concert Pitch (`A4 Hz`)**, dragging the **3-band EQ**, or stepping through presets (`‹` / `›`) on the paired phone updates the host desktop speakers in real time with zero clicks.
   - Pairing on GitHub Pages runs through a per-room Cloudflare Durable Object using **WebSocket Hibernation** (`/api/ws`) with zero SQLite row writes, transparent **HTTP polling fallback** (`/api/rtc`) bridged bidirectionally with WebSocket peers, support for browsers/WebViews without `RTCPeerConnection`, and opportunistic upgrade to a **ping/pong-verified direct WebRTC DataChannel** that drops cleanly back to cloud relay during Wi-Fi ↔ cellular switches.
   - Locking your phone or briefly switching apps automatically reconnects you to the same room code when you return.
   - Tap **RECENTER** to re-zero tilt, or **PLAY SOLO** right beside the preset stepper to disconnect and return to standalone 3D mode.
   - Desktop also includes a headphone icon beside the code pill to open a **listen-only** tab.

---

## Controls Reference

### Top Bar & Sub-Bar

| Location | Control | Action |
| --- | --- | --- |
| Top-left | **`i`** | **Presets** (20 multi-key presets, live **Most Popular** + **My Presets**), **Advanced** (`432 Hz` tuning shift, interactive 3-band EQ & live spectrum, **Share This Setup** URL), **Settings** (Spatial Audio, Guide), plus one-tap **Share** & **GitHub** buttons |
| Top-left | **Link** / **4-letter code** | Join a room or show the host QR code & **Copy link** button |
| Top-center | **LINKED** toast | Live connection indicator (plus room code and `Direct` / `Relay` mode on controllers) |
| Top-right | **Lock** (`🔓` / `🔒`) | Freeze or release the current torus spin velocity or preset rotation pattern |
| Top-right | **Sound** (`🔊` / `🔇`) | Mute or unmute audio (also mutes the paired host screen when controlling remotely) |
| Top-right (desktop) | **Fullscreen** | Enter or exit fullscreen |
| Second row | **RECENTER** | Fit the ring to the viewport and recalibrate neutral tilt angle |
| Second row | **TILT OFF** / **TILT ON** | Toggle gyroscope tilt gravity |
| Second row (desktop / wide) | **3D Wide** / **3D Inside** / **3D Off** | Cycle click-free binaural spatial audio mode (available for mobile earbuds under **`i` → Settings**) |
| Second row | **`‹` Preset `›`** | Step directly through all 20 presets (updating the URL slug automatically), or tap the label to open the Presets catalog |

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
| **`[`** / **`]`** | Switch to previous / next preset |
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
| `app.tsx`, `styles.css` | React UI, touch/gyro orchestration, mobile landscape auto-hide, Prev/Next preset stepper, tabbed Presets / Advanced / Settings modal, and pairing flow |
| `eq-graph.tsx` | Interactive draggable 3-band EQ Bode plot (`20 Hz–20 kHz`) with real-time FFT harmonic spectrum backdrop |
| `share.ts` | Live URL preset slug (`?preset=...`) and compact URL-safe full-setup (`?s=...`) serializer/restorer |
| `presets.ts` | 20 multi-key presets (all 12 Circle-of-Fifths roots, all 15 voices, custom concert pitches & EQ curves, tangential launch physics), live popularity ranking, and personal `My Presets` storage |
| `view.ts` | Three.js glass torus renderer, camera-facing selection ring, full-bleed landscape camera framing, exponential zoom, and picking |
| `motion.ts`, `cavity.ts` | Torus geometry, choreographed rotation patterns, W3C screen-space gravity, top-rim spawning, tangential velocity kicks, and Rapier physics |
| `gestures.ts`, `stage.ts` | Multi-touch `HandRig`, viewport framing math, and mobile landscape detection |
| `audio.ts`, `theory.ts`, `types.ts` | Click-free binaural 3D spatial Web Audio engine (`A = 432 Hz` default shift, 3-band sweepable parametric EQ, glass-hall reverb, polyphony headroom, phone-speaker vs. earbud EQ) and star-to-torus pitch lattice |
| `pairing.ts`, `protocol.ts` | HTTP/WebSocket/popular-stats URL resolver, transport/peer/seat logic, and `v: 1` wire snapshot codec (including live A4 tuning & 3-band EQ sync) |
| `index.html`, `main.tsx`, `vite.config.ts` | Standalone Vite app entrypoint with local `/api/rtc` and `/api/presets/popular` middleware |
| `multiplayer.ts`, `rtc-dev.ts` | Browser `P2PRoom` client (WebSocket relay, HTTP fallback, ping-verified WebRTC DataChannel) and local dev signaling/stats |
| `worker/` | Cloudflare Worker + Durable Object WebSocket Hibernation relay (`/api/ws`), `/api/rtc` bridge, and SQLite-backed global `/api/presets/popular` counter |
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
