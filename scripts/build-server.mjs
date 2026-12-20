// Bundle server/main.ts (+ the src/ modules it imports) into one Node ESM file.
// Uses rolldown, which ships with Vite 8: no extra dependency, no runtime TypeScript.
import { rolldown } from "rolldown";

const bundle = await rolldown({
  input: "server/main.ts",
  platform: "node",
  external: [/^node:/],
  logLevel: "warn",
});
await bundle.write({ file: "dist-server/main.mjs", format: "esm", sourcemap: true });
await bundle.close();
console.log("Đã build server: dist-server/main.mjs");
