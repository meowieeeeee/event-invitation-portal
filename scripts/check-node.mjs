import { readFileSync } from "node:fs";

const [major, minor] = process.versions.node.split(".").map(Number);
const supported = major > 22 || (major === 22 && minor >= 13);
const pinned = readFileSync(new URL("../.nvmrc", import.meta.url), "utf8").trim();
let sqliteReady = false;
if (supported) {
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const database = new DatabaseSync(":memory:");
    sqliteReady = database.prepare("SELECT 1 AS ok").get().ok === 1;
    database.close();
  } catch { /* Report the required runtime before Vite loads its config. */ }
}
if (!supported || !sqliteReady) {
  console.error(`\nKhông khởi chạy được: Node ${process.version} tại ${process.execPath}.`);
  console.error("Dự án cần Node >=22.13.0 có node:sqlite. Đây là module tích hợp của Node.");
  console.error(`Phiên bản dự án được ghim trong .nvmrc: ${pinned}.`);
  console.error(process.platform === "win32"
    ? `Chuyển phiên bản rồi chạy lại: nvm install ${pinned}; nvm use ${pinned}`
    : "Trong thư mục dự án, chạy nvm install rồi nvm use; sau đó chạy lại lệnh npm.");
  process.exit(1);
}
console.log(`Node ${process.version} · SQLite OK · ${process.execPath}`);
