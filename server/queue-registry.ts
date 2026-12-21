import type { QueueStage } from "../src/campaign/queue-status.ts";

export type QueueName = "portrait" | "cutout";
type Reader = () => QueueStage;

/** Process-wide registry so the admin endpoint can read limiters owned by other plugins
 * without threading instances through main.ts / vite.config.ts. */
const readers = new Map<QueueName, Reader>();

/** Returns an unregister function; only removes the entry if it is still ours (hot reload safe). */
export function registerQueue(name: QueueName, read: Reader): () => void {
  readers.set(name, read);
  return () => { if (readers.get(name) === read) readers.delete(name); };
}

export function readQueue(name: QueueName): QueueStage | null {
  const read = readers.get(name);
  if (!read) return null;
  try { return read(); }
  catch (error) {
    console.warn(JSON.stringify({ time: new Date().toISOString(), level: "warn", message: "Queue stats read failed", queue: name, error: error instanceof Error ? error.message : String(error) }));
    return null;
  }
}
