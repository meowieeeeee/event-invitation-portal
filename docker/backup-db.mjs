// Consistent online SQLite backup (WAL-safe). Run inside the container:
//   docker compose exec app node docker/backup-db.mjs
// Writes /app/data/backups/event-portal-YYYYMMDD-HHMMSS.sqlite and keeps the newest BACKUP_KEEP (default 14).
import { DatabaseSync, backup } from "node:sqlite";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const source = resolve(process.env.EVENT_PORTAL_DB_PATH || "/app/data/event-portal.sqlite");
const folder = join(dirname(source), "backups"), keep = Math.max(1, Number(process.env.BACKUP_KEEP) || 14);
mkdirSync(folder, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const target = join(folder, `event-portal-${stamp}.sqlite`);
const db = new DatabaseSync(source, { readOnly: true });
try { await backup(db, target); } finally { db.close(); }
// Self-contained single file: fold the copied WAL in and switch the backup out of WAL mode.
const check = new DatabaseSync(target);
try {
  check.exec("PRAGMA journal_mode=DELETE");
  if (check.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") throw new Error("integrity_check failed");
} finally { check.close(); }
const old = readdirSync(folder).filter(name => /^event-portal-\d{8}-\d{6}\.sqlite$/.test(name)).sort().slice(0, -keep);
for (const name of old) for (const suffix of ["", "-wal", "-shm"]) rmSync(join(folder, name + suffix), { force: true });
console.log(`Backup OK: ${target} (xóa ${old.length} bản cũ)`);
