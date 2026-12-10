# Hosting sync & `/api/rtc` 500 fix (`torus.grok.me`)

`music-torus-instrument` is the public instrument source synchronized into the live Vercel / Grok App Builder deployment at `https://torus.grok.me/` (project ID `01a229a5-77f3-78e1-81c4-f6cccd820e9b`).

## Why live pairing failed on `torus.grok.me`

Direct checks against the deployed signaling route on 2026-12-10 returned:

- `GET https://torus.grok.me/api/rtc` → **HTTP 400** `{"error":"invalid query"}` (route is mounted and validation executes).
- `GET https://torus.grok.me/api/rtc?room=mt-DIAG&peer=pdiag123456&name=stage&since=0` → **HTTP 500** `{"error":"signaling failed"}`.
- `POST https://torus.grok.me/api/rtc` with `{"op":"leave","room":"mt-DIAG","peer":"pdiag123456"}` → **HTTP 500** `{"error":"signaling failed"}`.

Both failing endpoints pass Zod validation and then immediately invoke `getSql()` and `ensureSchema(sql)`. That pinpoints the failure to the server's Postgres connection or schema access behind `src/lib/multiplayer/signaling.server.ts` (for example: missing/unlinked `DATABASE_URL`, a suspended/disabled Neon branch, or driver row-shape mismatch). In addition, the stock signaling template only accepts `kind: "offer" | "answer" | "ice"`, while `torus.grok.me`'s client `P2PRoom` relays packets with `kind: "state"`.

## 1. Files to sync into the host app

Copy these flat instrument files from this repo into the host app's torus module folder (replacing existing copies; `pairing.ts` is new):

| Source in this repo | Destination in host app | Notes |
| --- | --- | --- |
| `app.tsx` | existing `app.tsx` | Keeps `import("@/lib/multiplayer")` intact |
| `audio.ts` | existing `audio.ts` | Safari `webkitAudioContext` + `interrupted` resume |
| `cavity.ts` | existing `cavity.ts` | Accepts screen-world gravity + radial velocity clamp |
| `gestures.ts` | existing `gestures.ts` | Adds `HandRig.reset()` and `count()` |
| `motion.ts` | existing `motion.ts` | Adds `deviceGravity()`, `gravityToTiltOffset()`, `screenDragInRoll()`, `topSpawnUv()` |
| `pairing.ts` | **new** `pairing.ts` (next to `app.tsx`) | Pure signaling/seat/liveness helpers |
| `protocol.ts` | existing `protocol.ts` | Wire `v: 1` compatible (unchanged schema) |
| `stage.ts` | existing `stage.ts` | Portrait-vertical home pose + fit/far camera helpers |
| `styles.css` | existing `styles.css` | Mobile full-bleed layout, thumb rail, scroll-fade hint |
| `theory.ts` | existing `theory.ts` | Unchanged |
| `types.ts` | existing `types.ts` | Unchanged |
| `view.ts` | existing `view.ts` | Auto-fit framing, exponential zoom, roll-safe transforms |
| `xero.tsx` & `xero-icons.json` | existing copies | Unchanged |

Do **not** copy `index.html`, `main.tsx`, `vite.config.ts`, `multiplayer.ts`, or `rtc-dev.ts` over the host app's own shell unless moving off Grok App Builder — those files power standalone `npm run dev` / `npm run build` in this repo.

## 2. Repair `/api/rtc` in the host project

1. Replace `src/lib/multiplayer/signaling.server.ts` with [`server/signaling.server.ts`](./server/signaling.server.ts) (allows `kind: "state"`, handles array and `{ rows }` query results, logs `503` vs `500` cleanly, and keeps pruning best-effort).
2. Confirm `src/routes/api/rtc.ts` matches [`server/rtc.route.ts`](./server/rtc.route.ts).
3. In the host project's database / environment settings, confirm Postgres (`DATABASE_URL`) is provisioned, active (not suspended), and permitted to create `webrtc_peers` and `webrtc_signals`.

Optional copy-paste prompt for Grok App Builder (`01a229a5-77f3-78e1-81c4-f6cccd820e9b`):

> Sync the instrument files (`app.tsx`, `audio.ts`, `cavity.ts`, `gestures.ts`, `motion.ts`, new `pairing.ts`, `stage.ts`, `styles.css`, `view.ts`) from `github.com/maximusmaximus/music-torus-instrument` `main`. Replace `src/lib/multiplayer/signaling.server.ts` with `server/signaling.server.ts` from that repo so `kind: "state"` relay payloads are allowed and DB failures log clearly. Check the Vercel/Neon `DATABASE_URL` logs for why `GET /api/rtc?room=mt-DIAG&peer=pdiag123456&name=stage&since=0` is returning HTTP 500 `{"error":"signaling failed"}`, restore the DB connection/tables (`webrtc_peers`, `webrtc_signals`), rebuild, and publish.

## 3. Verify after publishing

```bash
# 1. Poll should return HTTP 200 with peer "pdiag123456" listed:
curl -si "https://torus.grok.me/api/rtc?room=mt-DIAG&peer=pdiag123456&name=stage&since=0"

# 2. Relay signal kind="state" should return HTTP 200 {"ok":true}:
curl -si -X POST -H "content-type: application/json" \
  -d '{"op":"signal","room":"mt-DIAG","from":"pdiag123456","to":"pdiag999999","kind":"state","payload":{"d":{"kind":"ack"}}}' \
  "https://torus.grok.me/api/rtc"

# 3. Leave cleanup should return HTTP 200 {"ok":true}:
curl -si -X POST -H "content-type: application/json" \
  -d '{"op":"leave","room":"mt-DIAG","peer":"pdiag123456"}' \
  "https://torus.grok.me/api/rtc"
```

## GitHub Pages deployment & Cloudflare signaling Worker

The GitHub Pages build (`https://maximusmaximus.github.io/music-torus-instrument/`) is deployed automatically by [`.github/workflows/pages.yml`](./.github/workflows/pages.yml) using `VITE_RTC_URL=https://music-torus-rtc.maxinfeld-artshow.workers.dev/api/rtc`, backed by the per-room SQLite Durable Object Worker in [`worker/index.ts`](./worker/index.ts) and [`worker/wrangler.jsonc`](./worker/wrangler.jsonc). Its CORS allowlist permits `https://maximusmaximus.github.io`, `https://torus.grok.me`, and `localhost` / `127.0.0.1`. Redeploy the Worker with:

```bash
npx wrangler deploy -c worker/wrangler.jsonc
```

Once `https://torus.grok.me/` serves the redeployed bundle in portrait mode, merge the waiting PR on `maximusmaximus/top-projects-showcase` so the showcase picks up the live mobile screenshot.
