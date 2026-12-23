import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { portraitProxy } from "./server/portrait-handler.ts";
import { logoProxy } from "./server/logo-handler.ts";
import { dataProxy } from "./server/data-handler.ts";
import { cutoutProxy } from "./server/cutout-handler.ts";
import { resolve } from "node:path";
import { envNumber } from "./server/concurrency.ts";
export default defineConfig(({ mode }) => {
  // Đọc .env.local ở phía server (không có tiền tố VITE_ nên không lọt vào bản build).
  const env = loadEnv(mode, process.cwd(), "");
  // Domain public: dùng cho allowedHosts và kiểm tra Origin (server/request-url.ts đọc process.env).
  const publicOrigin = new URL(env.PUBLIC_ORIGIN?.trim() || "https://thumoi.agencykickoff.online");
  process.env.PUBLIC_ORIGIN = publicOrigin.origin;
  const credentials = {
    account: env.CLOUDFLARE_ACCOUNT_ID?.trim() || undefined,
    token: env.CLOUDFLARE_API_TOKEN?.trim() || undefined,
  };
  // Concurrency for many guests generating at once. Tune per host (CPU/RAM) and BFL quota.
  const portrait = {
    concurrency: envNumber(env.PORTRAIT_CONCURRENCY, 4, 1, 32),
    maxQueue: envNumber(env.PORTRAIT_MAX_QUEUE, 40, 0, 500),
    maxWaitMs: envNumber(env.PORTRAIT_MAX_WAIT_MS, 90_000, 5_000, 240_000),
  };
  const cutout = {
    workers: envNumber(env.CUTOUT_WORKERS, 2, 1, 8),
    threads: envNumber(env.CUTOUT_THREADS, 2, 1, 8),
    maxQueue: envNumber(env.CUTOUT_MAX_QUEUE, 24, 1, 200),
  };
  return {
    plugins: [react(), dataProxy(resolve(process.cwd(), env.EVENT_PORTAL_DB_PATH || "data/event-portal.sqlite"), env.EVENT_PORTAL_TEST_MODE === "1", { username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD, secondPassword: env.ADMIN_DELETE_PASSWORD }, env.EVENT_PORTAL_IMAGE_DIR?.trim() ? resolve(process.cwd(), env.EVENT_PORTAL_IMAGE_DIR.trim()) : undefined, env.CUTOUT_PYTHON), cutoutProxy(process.cwd(), env.CUTOUT_PYTHON, cutout), portraitProxy({ apiKey: env.BFL_API_KEY?.trim() || undefined }, portrait), logoProxy(credentials)],
    server: { allowedHosts: [publicOrigin.hostname], fs: { deny: [".env", ".env.*", "*.{crt,pem,key,p12,pfx,cer,der}", ".npmrc", ".yarnrc.yml", "**/.git/**", "**/data/**", "**/.venv-cutout/**", "**/.cutout-models/**"] } },
    // Prebundle the lazy LED dependencies before a tab opens mid-session.
    optimizeDeps: { include: ["gsap", "@gsap/react"] },
    build: { chunkSizeWarningLimit: 1000 },
  };
});
