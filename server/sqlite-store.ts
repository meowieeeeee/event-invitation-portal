import { DatabaseSync } from "node:sqlite";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { SmallSize } from "./thumbnail.ts";

export type StoreName = "employees" | "attempts" | "invitations" | "imports" | "settings" | "archive";
export type AssetRef = { $asset: string; type: string; size: number };
export type StoreOptions = {
  /** When set, image/video bytes are written as files under this folder (e.g. a NAS share)
   * and SQLite keeps only metadata. Unset keeps the original BLOB storage. */
  imageDir?: string;
};
const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/webm": "webm" };
const SHARD = /^[0-9a-f]{2}$/;
export class StoreError extends Error {
  constructor(message: string, public status = 400, public code?: string) { super(message); }
}

export class SqliteStore {
  /** Image files to unlink once the current transaction commits. */
  private discarded: string[] = [];
  readonly db: DatabaseSync;
  readonly instanceId: string;
  readonly imageDir?: string;
  constructor(path: string, options: StoreOptions = {}) {
    this.imageDir = options.imageDir ? resolve(options.imageDir) : undefined;
    if (this.imageDir) mkdirSync(this.imageDir, { recursive: true });
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=5000;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS records (
        store TEXT NOT NULL, id TEXT NOT NULL, event_id TEXT, employee_id TEXT,
        code TEXT, status TEXT, created_at INTEGER, document TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (store,id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS employee_code ON records(event_id,code) WHERE store='employees';
      CREATE UNIQUE INDEX IF NOT EXISTS invitation_code ON records(code) WHERE store='invitations';
      CREATE INDEX IF NOT EXISTS employee_records ON records(store,employee_id);
      CREATE INDEX IF NOT EXISTS event_records ON records(store,event_id,created_at);
      CREATE INDEX IF NOT EXISTS pending_attempts ON records(store,status);
      CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, type TEXT NOT NULL, size INTEGER NOT NULL, bytes BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS migrations (source TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(source,kind,id));
      PRAGMA user_version=1;
    `);
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('assets') WHERE name='path'").get()) this.db.exec("ALTER TABLE assets ADD COLUMN path TEXT");
    if (this.imageDir) this.moveBlobsToFiles();
    this.instanceId = this.get<string>("settings", "_instance") ?? randomUUID();
    if (!this.get("settings", "_instance")) this.put("settings", this.instanceId, "_instance");
  }
  transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    this.discarded = [];
    let value: T;
    try { value = work(); this.db.exec("COMMIT"); }
    catch (error) { this.discarded = []; this.db.exec("ROLLBACK"); throw error; }
    // Files go last: a rollback must never leave a record pointing at a missing image.
    for (const file of this.discarded.splice(0)) {
      try { rmSync(file, { force: true }); }
      catch (error) { console.error("Không xóa được file ảnh:", error instanceof Error ? error.message : "Unknown error"); }
    }
    return value;
  }
  get<T = any>(store: StoreName, id: string): T | undefined {
    const row = this.db.prepare("SELECT document,version FROM records WHERE store=? AND id=?").get(store, id);
    if (!row) return undefined;
    const value = JSON.parse(row.document as string);
    return value && typeof value === "object" && !Array.isArray(value) ? { ...value, _version: row.version } : value;
  }
  all<T = any>(store: StoreName, clause = "", args: (string | number)[] = []): T[] {
    return this.db.prepare(`SELECT document,version FROM records WHERE store=? ${clause}`).all(store, ...args).map(row => {
      const value = JSON.parse(row.document as string);
      return value && typeof value === "object" && !Array.isArray(value) ? { ...value, _version: row.version } : value;
    });
  }
  put(store: StoreName, value: any, key?: string) {
    const id = key ?? value?.id;
    if (typeof id !== "string" || !id || id.length > 250) throw new StoreError("Mã dữ liệu không hợp lệ.");
    const clean = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : value;
    if (clean && typeof clean === "object") delete clean._version;
    this.db.prepare(`INSERT INTO records(store,id,event_id,employee_id,code,status,created_at,document)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(store,id) DO UPDATE SET
      event_id=excluded.event_id,employee_id=excluded.employee_id,code=excluded.code,
      status=excluded.status,created_at=excluded.created_at,document=excluded.document,version=records.version+1`).run(
      store, id, clean?.eventId ?? null, clean?.employeeId ?? null, clean?.code ?? null,
      clean?.status ?? null, clean?.createdAt ?? null, JSON.stringify(clean),
    );
    return this.get(store, id);
  }
  delete(store: StoreName, id: string) { this.db.prepare("DELETE FROM records WHERE store=? AND id=?").run(store, id); }
  clear(store: StoreName) { this.db.prepare("DELETE FROM records WHERE store=?").run(store); }
  count(store: StoreName) { return Number(this.db.prepare("SELECT count(*) AS n FROM records WHERE store=?").get(store)?.n ?? 0); }
  asset(bytes: Uint8Array, type: string): AssetRef {
    const id = createHash("sha256").update(type).update(bytes).digest("hex");
    if (this.imageDir && bytes.length) {
      // Content-addressed, immutable file: same bytes always map to the same name.
      const path = this.writeAssetFile(id, type, bytes);
      this.db.prepare("INSERT INTO assets(id,type,size,bytes,path) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET path=excluded.path, bytes=excluded.bytes WHERE assets.path IS NULL")
        .run(id, type, bytes.length, Buffer.alloc(0), path);
      return { $asset: id, type, size: bytes.length };
    }
    // An empty ArrayBuffer-backed Uint8Array binds as SQL NULL in node:sqlite.
    // Buffer preserves an actual zero-byte BLOB and keeps missing-image checks intact.
    this.db.prepare("INSERT INTO assets(id,type,size,bytes) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING").run(id, type, bytes.length, Buffer.from(bytes));
    return { $asset: id, type, size: bytes.length };
  }
  /** Drops the assets that no remaining record mentions; identical images are shared between records. Call inside `transaction`. */
  removeUnusedAssets(ids: Iterable<string>) {
    const used = this.db.prepare("SELECT 1 FROM records WHERE instr(document, ?) LIMIT 1"), select = this.db.prepare("SELECT path FROM assets WHERE id=?"), remove = this.db.prepare("DELETE FROM assets WHERE id=?");
    for (const id of new Set(ids)) {
      if (used.get(id)) continue;
      const path = select.get(id)?.path;
      remove.run(id);
      if (path && this.imageDir) this.discarded.push(join(this.imageDir, String(path)), this.smallPath(id, "thumbnail")!, this.smallPath(id, "preview")!);
    }
  }
  assetIds(): string[] { return this.db.prepare("SELECT id FROM assets").all().map(row => String(row.id)); }
  /** Metadata only: does not read the image. */
  assetInfo(id: string): { type: string; size: number } | undefined {
    const row = this.db.prepare("SELECT type,size FROM assets WHERE id=?").get(id);
    return row ? { type: String(row.type), size: Number(row.size) } : undefined;
  }
  /** Absolute file path when the asset is stored on disk, for streaming. */
  assetFile(id: string): { type: string; size: number; file: string } | undefined {
    const row = this.db.prepare("SELECT type,size,path FROM assets WHERE id=?").get(id);
    if (!row?.path || !this.imageDir) return undefined;
    const file = join(this.imageDir, String(row.path));
    return existsSync(file) ? { type: String(row.type), size: Number(row.size), file } : undefined;
  }
  /** Small preview next to the original file; derived, so it can be deleted at any time. */
  private smallPath(id: string, size: SmallSize) { return this.imageDir ? join(this.imageDir, id.slice(0, 2), `${id}.${size === "thumbnail" ? "thumb" : size}.jpg`) : undefined; }
  readSmall(id: string, size: SmallSize): Uint8Array | undefined {
    const file = this.smallPath(id, size);
    return file && existsSync(file) ? readFileSync(file) : undefined;
  }
  saveSmall(id: string, size: SmallSize, bytes: Uint8Array) {
    const file = this.smallPath(id, size);
    if (!file || !this.assetInfo(id)) return; // Deleted while the preview was being made.
    const temp = `${file}.${randomUUID()}.tmp`;
    try { writeFileSync(temp, bytes, { mode: 0o640 }); renameSync(temp, file); }
    catch (error) { rmSync(temp, { force: true }); throw error; }
  }
  getAsset(id: string) {
    const row = this.db.prepare("SELECT type,size,bytes,path FROM assets WHERE id=?").get(id);
    if (!row?.path) return row;
    const file = this.imageDir ? join(this.imageDir, String(row.path)) : undefined;
    if (!file || !existsSync(file)) return undefined;
    return { type: row.type, size: row.size, bytes: readFileSync(file) };
  }
  private writeAssetFile(id: string, type: string, bytes: Uint8Array) {
    const relative = `${id.slice(0, 2)}/${id}.${EXTENSIONS[type] ?? "bin"}`, file = join(this.imageDir!, relative);
    if (existsSync(file) && statSync(file).size === bytes.length) return relative;
    mkdirSync(dirname(file), { recursive: true });
    // Write + fsync a temp file, then rename: readers never see a half-written image.
    const temp = `${file}.${process.pid}.${randomUUID()}.tmp`, fd = openSync(temp, "wx", 0o640);
    try {
      for (let offset = 0; offset < bytes.length;) offset += writeSync(fd, bytes, offset);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    renameSync(temp, file);
    return relative;
  }
  /** One-time move of existing BLOB assets to files when imageDir is enabled. */
  private moveBlobsToFiles() {
    const select = this.db.prepare("SELECT id,type,bytes FROM assets WHERE path IS NULL AND length(bytes)>0 LIMIT 20");
    const update = this.db.prepare("UPDATE assets SET path=?, bytes=? WHERE id=?");
    let moved = 0;
    for (let rows = select.all(); rows.length; rows = select.all()) {
      for (const row of rows) {
        const bytes = row.bytes as Uint8Array, id = String(row.id);
        update.run(this.writeAssetFile(id, String(row.type), bytes), Buffer.alloc(0), id);
        moved++;
      }
    }
    if (moved) { console.log(`Đã chuyển ${moved} ảnh từ SQLite sang ${this.imageDir}.`); this.db.exec("VACUUM"); }
  }
  migrationResult(source: string, kind: string, id: string) {
    const row = this.db.prepare("SELECT result FROM migrations WHERE source=? AND kind=? AND id=?").get(source, kind, id);
    return row ? JSON.parse(row.result as string) : undefined;
  }
  saveMigration(source: string, kind: string, id: string, result: unknown) {
    this.db.prepare("INSERT INTO migrations(source,kind,id,result) VALUES(?,?,?,?)").run(source, kind, id, JSON.stringify(result));
  }
  reset() {
    this.db.exec("DELETE FROM records WHERE NOT(store='settings' AND id='_instance'); DELETE FROM assets; DELETE FROM migrations;");
    // Only the content-addressed shard folders this store created; other files in the share are untouched.
    if (this.imageDir) for (const name of readdirSync(this.imageDir)) if (SHARD.test(name)) rmSync(join(this.imageDir, name), { recursive: true, force: true });
  }
  close() { this.db.close(); }
}
