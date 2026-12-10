# Music torus instrument

The ring starts empty. Tap Sphere, Prism, or Cube in the bottom corner to drop a shape from the upper rim into the glass (up to nine shapes). The note follows each shape across the triangles. Drag a shape onto a triangle and release to pin it in place with its note label floating above it; tap a pinned shape (or tap **Drop**) to release it back to gravity. Drag past the ring, drag its chip off the row, tap **×**, or press Delete to remove a shape.

Five voices: Glass, Mallet, Air, Bell, and String. Each voice has its own color on the shape and on its button. Pick a voice before or after adding a shape. Adjust volume or size in the bottom strip, or press and hold a shape chip (or scroll on it) for a fine vertical slider. Mute quiets the active screen. A paired phone stays silent so only the paired host screen makes sound.

In portrait mode on mobile, the app works fully standalone out of the box—no pairing required. The torus starts standing vertical and automatically fits inside the screen width without clipping. Real 3D gravity from device orientation (`deviceGravity`, gimbal-continuous in portrait and landscape) rolls shapes toward whichever side of the phone tilts lower while smoothly tilting the glass, without overriding thumb drags, flick momentum, or spin lock. Use the **Tilt** pill to grant or toggle motion sensors (including iOS `requestPermission`), and the crosshair button on the left rail to recenter the pose, refit zoom, and recalibrate your holding angle.

Drag anywhere on the screen with one finger or thumb to tumble and flick the ring (touching the rim pulls that exact point; dragging past a grazing edge or on empty space rotates smoothly in screen direction, honoring current roll). Left and right arrows step spin speed by 1%, and the lock button holds the current spin. Two fingers pinch-zoom closely into the glass or back out to a quarter of the screen width, slide the ring vertically, and twist to roll. On-screen **+** / **−** buttons (tap or press-and-hold) and double-tap on the background also zoom cleanly one-handed.

A computer opens with a four-character pairing code and QR link (touch devices can also host a code via the link dialog). Paired controllers switch to a touch pad and button deck with direct **Recenter** and **Play solo** controls. If the host’s `/api/rtc` signaling endpoint fails, times out, or WebRTC is blocked by a firewall, the UI reports the reason and lets you retry, switch codes, or stay in solo mode instead of stalling on “Connecting”.

The triangle slider runs from 4 to 36 (`△4`–`△36`), and merge buttons `1` / `2` / `3` voice a single note, minor third, or minor triad.

Physics is [Rapier](https://github.com/dimforge/rapier). The shell is a fixed trimesh cavity whose gravity vector tracks both ring pose and phone orientation.

The playable screen is `app.tsx`, `view.ts`, `pairing.ts`, and `styles.css`. Icons are [Xero Emoji](https://github.com/maximusmaximus/xeroemoji) by Max Infeld, CC BY 4.0. A standalone Vite runner (`index.html`, `main.tsx`, `vite.config.ts`, `multiplayer.ts`, and an in-memory `/api/rtc` relay in `rtc-dev.ts`) is included for direct local development and LAN testing without altering the hosted app's `@/lib/multiplayer` import.

```bash
npm install
npm run dev        # starts Vite on port 5173 (exposed to LAN) with local /api/rtc pairing
npm test           # runs unit tests via node --experimental-strip-types
npm run typecheck  # strict TypeScript check
npm run build      # production bundle in dist/
```

Hosted deployment sync instructions and the drop-in Postgres signaling handler (fixing `/api/rtc` HTTP 500 handling and adding `kind: "state"` relay support for `torus.grok.me`) are documented in [`HOST_SYNC.md`](./HOST_SYNC.md) alongside [`server/signaling.server.ts`](./server/signaling.server.ts).

Pattern source: [secret-pattern-music](https://github.com/maximusmaximus/secret-pattern-music).
Paper: [DOI 10.5281/zenodo.24096984](https://doi.org/10.5281/zenodo.24096984).
