import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * The web app's build. `npm --workspace web run dev` serves it; the service answers `/v1/...` through the proxy,
 * so the app calls relative paths in development and in a hosted copy alike.
 * TRAMP_API_URL: where the service runs (default: the service's own default, http://127.0.0.1:3210).
 * TRAMP_WEB_PORT: the port of the web app (default 5173).
 */
const api = process.env.TRAMP_API_URL ?? "http://127.0.0.1:3210";
const port = Number(process.env.TRAMP_WEB_PORT ?? 5173);
const proxy = { "/v1": { target: api, changeOrigin: true } };

export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", port, strictPort: true, proxy },
  preview: { host: "127.0.0.1", port, strictPort: true, proxy },
  build: { outDir: "dist", emptyOutDir: true, sourcemap: true },
  test: { include: ["src/**/*.test.ts", "src/**/*.test.tsx"], environment: "node" },
});
