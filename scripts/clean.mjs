import { lstat, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
if (args.some(arg => arg !== "--dry-run")) {
  console.error("Cách dùng: npm run clean [-- --dry-run]");
  process.exit(1);
}
const dryRun = args.includes("--dry-run");
// Fixed generated paths only. Never include data, credentials, dependencies,
// model weights, test fixtures or historical image-generation outputs here.
const generated = [
  "dist",
  "test-results",
  "playwright-report",
  "tsconfig.tsbuildinfo",
  "server/__pycache__",
  ".DS_Store",
];
for (const name of generated) {
  const path = resolve(root, name);
  try {
    await lstat(path);
  } catch (error) {
    if (error.code === "ENOENT") continue;
    throw error;
  }
  if (!dryRun) await rm(path, { recursive: true, force: true });
  console.log(`${dryRun ? "Sẽ dọn" : "Đã dọn"}: ${name}`);
}
console.log("Giữ nguyên dữ liệu SQLite, .env.local, thư viện Node/Python và model tách nền.");
