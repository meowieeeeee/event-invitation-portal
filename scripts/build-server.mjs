// Bundle server/main.ts (+ the src/ modules it imports) into one Node ESM file.
// Uses rolldown, which ships with Vite 8: no extra dependency, no runtime TypeScript.
import { rolldown } from "rolldown";

// compose-worker runs in its own threads, so it is a separate file; its native canvas module stays outside the bundle.
for (const [input, file] of [["server/main.ts", "dist-server/main.mjs"], ["server/compose-worker.ts", "dist-server/compose-worker.mjs"]]) {
  const bundle = await rolldown({ input, platform: "node", external: [/^node:/, "@napi-rs/canvas"], logLevel: "warn" });
  await bundle.write({ file, format: "esm", sourcemap: true });
  await bundle.close();
  console.log(`Đã build server: ${file}`);
}
