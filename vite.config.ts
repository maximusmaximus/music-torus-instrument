import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  createMemoryPopular,
  createMemoryRtc,
  handleMemoryPopular,
  handleMemoryRtc,
  MAX_RTC_BODY_BYTES,
} from "./rtc-dev.ts";
import { PRESET_IDS } from "./presets.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function attachRtcMiddleware(middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }) {
  const store = createMemoryRtc();
  const popularStore = createMemoryPopular();
  middlewares.use((req, res, next) => {
    const rawUrl = req.url ?? "/";
    const isRtc = rawUrl.startsWith("/api/rtc");
    const isPopular = rawUrl.startsWith("/api/presets/popular");
    if (!isRtc && !isPopular) {
      next();
      return;
    }
    void (async () => {
      let bodyText: string | undefined;
      if (req.method === "POST") {
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of req) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.length;
          if (total > MAX_RTC_BODY_BYTES) {
            res.writeHead(413, {
              "content-type": "application/json",
              "cache-control": "no-store",
            });
            res.end(JSON.stringify({ error: "payload too large" }));
            return;
          }
          chunks.push(buf);
        }
        bodyText = Buffer.concat(chunks).toString("utf8");
      }
      const reply = isPopular
        ? handleMemoryPopular(popularStore, {
            method: req.method ?? "GET",
            bodyText,
            allowedIds: PRESET_IDS,
          })
        : handleMemoryRtc(store, {
            method: req.method ?? "GET",
            url: new URL(rawUrl, "http://127.0.0.1"),
            bodyText,
          });
      res.writeHead(reply.status, {
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify(reply.body));
    })();
  });
}

function localRtcPlugin(): Plugin {
  return {
    name: "torus-local-rtc",
    configureServer(server) {
      attachRtcMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachRtcMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  root: __dirname,
  base: "./",
  plugins: [react(), tailwindcss(), localRtcPlugin()],
  resolve: {
    alias: {
      // Keeps app.tsx drop-in compatible with the hosted app's "@/lib/multiplayer" module.
      "@/lib/multiplayer": path.resolve(__dirname, "multiplayer.ts"),
    },
  },
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
