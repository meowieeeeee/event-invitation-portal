import { rawDataCall } from "./data-client";

export type MigrationState = { phase: "idle" | "moving" | "done" | "error"; completed: number; total: number; conflicts: number; error?: string };
let state: MigrationState = { phase: "idle", completed: 0, total: 0, conflicts: 0 };
let pending: Promise<void> | undefined;
export const getMigrationState = () => state;
export function subscribeMigration(listener: () => void) {
  window.addEventListener("storage-migration", listener);
  return () => window.removeEventListener("storage-migration", listener);
}
function update(next: Partial<MigrationState>) { state = { ...state, ...next }; window.dispatchEvent(new Event("storage-migration")); }
const saved = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const remember = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* Server migration ledger still prevents duplicate records. */ } };

async function readLegacy(name: string): Promise<Record<string, { key: IDBValidKey; value: any }[]>> {
  if (typeof indexedDB === "undefined") return {};
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(name);
    let absent = false;
    open.onupgradeneeded = () => { absent = true; open.transaction?.abort(); };
    open.onerror = () => absent ? resolve({}) : reject(new Error("Không đọc được dữ liệu IndexedDB cũ. Dữ liệu cũ vẫn được giữ."));
    open.onsuccess = async () => {
      const db = open.result;
      try {
        const result: Record<string, { key: IDBValidKey; value: any }[]> = {};
        for (const store of Array.from(db.objectStoreNames)) {
          const tx = db.transaction(store, "readonly"), object = tx.objectStore(store);
          const [keys, values] = await Promise.all([
            new Promise<IDBValidKey[]>((ok,no) => { const r = object.getAllKeys(); r.onsuccess = () => ok(r.result); r.onerror = no; }),
            new Promise<any[]>((ok,no) => { const r = object.getAll(); r.onsuccess = () => ok(r.result); r.onerror = no; }),
          ]);
          result[store] = keys.map((key,i) => ({ key, value: values[i] }));
        }
        resolve(result);
      } catch { reject(new Error("Không đọc được dữ liệu cũ để chuyển sang máy chủ. Hãy tải lại trang.")); }
      finally { db.close(); }
    };
  });
}
async function migrate() {
  const status = await rawDataCall<{ instanceId: string }>("status");
  const marker = `event-portal-sqlite:${status.instanceId}`;
  if (saved(marker) === "done") { update({ phase: "done" }); return; }
  const [demo, employees] = await Promise.all([readLegacy("manulife-activate-next-v1"), readLegacy("activate-employees-v1")]);
  const allKeys = Object.entries({ demo, employees }).flatMap(([name, stores]) => Object.entries(stores).map(([store, rows]) => [name, store, rows.map(row => String(row.key))]));
  const fingerprint = await rawDataCall<string>("migration/identify", { manifest: allKeys });
  const sourceKey = "event-portal-migration-source";
  const source = saved(sourceKey) ?? `browser-${fingerprint}`;
  remember(sourceKey, source);
  const jobs: { kind: string; key: string; value: any }[] = [];
  const byEmployee = (store: string) => {
    const map = new Map<string,any[]>();
    for (const { value } of employees[store] ?? []) map.set(value.employeeId, [...(map.get(value.employeeId) ?? []), value]);
    return map;
  };
  const images = byEmployee("invitations"), attempts = byEmployee("attempts"), employeeIds = new Set<string>();
  for (const { key, value } of employees.employees ?? []) {
    employeeIds.add(value.id);
    jobs.push({ kind: "employee", key: String(key), value: { employee: value, invitations: images.get(value.id) ?? [], attempts: attempts.get(value.id) ?? [] } });
  }
  for (const { key, value } of employees.imports ?? []) jobs.push({ kind: "import", key: String(key), value });
  for (const store of ["invitations","attempts"]) for (const { key, value } of employees[store] ?? []) if (!employeeIds.has(value.employeeId)) jobs.push({ kind: "archive", key: `${store}:${String(key)}`, value });
  for (const { key, value } of demo.invitations ?? []) jobs.push({ kind: "invitation", key: String(key), value });
  for (const { key, value } of demo.settings ?? []) if (!String(key).startsWith("_")) jobs.push({ kind: "setting", key: String(key), value });
  for (const { key, value } of demo.batches ?? []) jobs.push({ kind: "archive", key: `batch:${String(key)}`, value });
  for (const [database, stores, known] of [
    ["demo", demo, ["invitations", "settings", "batches"]],
    ["employees", employees, ["employees", "invitations", "attempts", "imports"]],
  ] as const) for (const [store, rows] of Object.entries(stores)) {
    if ((known as readonly string[]).includes(store)) continue;
    for (const { key, value } of rows) jobs.push({ kind: "archive", key: `${database}:${store}:${String(key)}`, value });
  }
  update({ phase: "moving", total: jobs.length, completed: 0, conflicts: 0 });
  for (const job of jobs) {
    const result = await rawDataCall<{ conflicts: number }>("migration/import", { source, ...job });
    update({ completed: state.completed + 1, conflicts: state.conflicts + result.conflicts });
  }
  remember(marker, "done"); update({ phase: "done" });
}
export function ensureLegacyMigration(): Promise<void> {
  if (!pending) pending = (navigator.locks ? navigator.locks.request("event-portal-sqlite-migration", migrate) : migrate())
    .catch(error => { update({ phase: "error", error: error instanceof Error ? error.message : "Chưa chuyển được dữ liệu cũ." }); throw error; });
  return pending;
}

export async function downloadLegacyArchive() {
  const records = await rawDataCall<unknown[]>("migration/archive");
  const files: { id: number; type: string; data: string }[] = [];
  const known = new Map<Blob, number>();
  async function encode(value: any): Promise<any> {
    if (value instanceof Blob) {
      let id = known.get(value);
      if (id === undefined) {
        id = known.size; known.set(value, id);
        const data = await new Promise<string>((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(value); });
        files.push({ id, type: value.type, data });
      }
      return { $backupAsset: id };
    }
    if (Array.isArray(value)) return Promise.all(value.map(encode));
    if (value && typeof value === "object") return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key,item]) => [key, await encode(item)])));
    return value;
  }
  const snapshot = await encode(records);
  const { download } = await import("./image-utils");
  download(new Blob([JSON.stringify({ version: 1, records: snapshot, assets: files }, null, 2)], { type: "application/json" }), "du-lieu-cu.json");
}
