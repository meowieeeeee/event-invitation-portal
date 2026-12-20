import { DatabaseSync } from "node:sqlite";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
if (process.argv.slice(2).join(" ") !== "--yes") {
  console.error("Dừng server trước. Lệnh xóa toàn bộ nhân viên, ảnh, lượt tạo, cấu hình và lịch sử migration: npm run reset:data -- --yes");
  process.exit(1);
}
if (existsSync(resolve(root, ".env.local"))) process.loadEnvFile(resolve(root, ".env.local"));
const path = resolve(root, process.env.EVENT_PORTAL_DB_PATH || "data/event-portal.sqlite");
if (!existsSync(path)) { console.log("Chưa có SQLite để reset; server sẽ tạo mới khi chạy."); process.exit(0); }
const db = new DatabaseSync(path);
try {
  const checkpoint = () => {
    const state = db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
    if (Number(state.busy)) throw new Error("Database còn bị tiến trình khác giữ. Dừng tất cả server dùng SQLite này rồi chạy lại.");
  };
  checkpoint();
  db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE;");
  try { db.exec("DELETE FROM records; DELETE FROM assets; DELETE FROM migrations; COMMIT;"); }
  catch (error) { db.exec("ROLLBACK;"); throw error; }
  db.exec("VACUUM;");
  checkpoint();
  const result = db.prepare("PRAGMA integrity_check").get();
  if (result.integrity_check !== "ok") throw new Error("SQLite integrity check failed");
  console.log(`Đã reset SQLite: ${path}. Dữ liệu và ảnh đã xóa; schema được giữ, integrity_check=ok.`);
  // Image files written when EVENT_PORTAL_IMAGE_DIR is set: remove only the 2-hex shard folders the app created.
  const imageDir = process.env.EVENT_PORTAL_IMAGE_DIR?.trim() ? resolve(root, process.env.EVENT_PORTAL_IMAGE_DIR.trim()) : undefined;
  if (imageDir && existsSync(imageDir)) {
    let removed = 0;
    for (const name of readdirSync(imageDir)) if (/^[0-9a-f]{2}$/.test(name)) { rmSync(resolve(imageDir, name), { recursive: true, force: true }); removed++; }
    console.log(`Đã xóa ${removed} thư mục ảnh trong ${imageDir}.`);
  }
} finally { db.close(); }
