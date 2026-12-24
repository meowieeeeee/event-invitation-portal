import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { Worker } from "node:worker_threads";
import type { GenerationPose } from "../src/activate/types.ts";
import type { CardText } from "../src/campaign/draw.ts";
import type { FaceBounds } from "../src/campaign/face.ts";
import type { EventLocation } from "../src/campaign/locations.ts";

export type CardRequest = CardText & { kind: "card"; location: EventLocation; portrait: Uint8Array; face: FaceBounds | null };
export type ComposeRequest = CardRequest | { kind: "references"; pose: GenerationPose };
export type ComposeReply = { id: number; images?: Uint8Array[]; error?: string };
export type References = { shirt: Uint8Array; pose: Uint8Array; hand: Uint8Array };
type Job = { id: number; request: ComposeRequest; resolve: (images: Uint8Array[]) => void; reject: (error: Error) => void };
type Slot = { worker?: Worker; job?: Job; timer?: NodeJS.Timeout };
const TIMEOUT_MS = 60_000;

/** A few worker threads, one card at a time each; more cards wait in order. */
export class Composer {
  private slots: Slot[];
  private queue: Job[] = [];
  private sequence = 0;
  private closed = false;
  private references = new Map<GenerationPose, Promise<References>>();
  private file: string;
  constructor(private root: string, workers = 2) {
    this.slots = Array.from({ length: Math.max(1, workers) }, () => ({}));
    // The bundled server ships a bundled worker; development runs the TypeScript source.
    const bundled = resolve(root, "dist-server/compose-worker.mjs"), source = resolve(root, "server/compose-worker.ts");
    this.file = process.argv[1]?.includes("dist-server") || !existsSync(source) ? bundled : source;
  }
  /** Cards drawn at the same time. */
  get size() { return this.slots.length; }
  async card(request: Omit<CardRequest, "kind">): Promise<Uint8Array> {
    return (await this.run({ kind: "card", ...request }))[0]!;
  }
  /** Shirt, pose and hand images for the AI: the same for every guest, so made once per pose. */
  referencesFor(pose: GenerationPose): Promise<References> {
    let images = this.references.get(pose);
    if (!images) {
      images = this.run({ kind: "references", pose }).then(([shirt, body, hand]) => ({ shirt: shirt!, pose: body!, hand: hand! }));
      images.catch(() => this.references.delete(pose)); this.references.set(pose, images);
    }
    return images;
  }
  private run(request: ComposeRequest): Promise<Uint8Array[]> {
    if (this.closed) return Promise.reject(new Error("Máy chủ đang khởi động lại."));
    return new Promise((resolveJob, reject) => { this.queue.push({ id: ++this.sequence, request, resolve: resolveJob, reject }); this.next(); });
  }
  private next() {
    for (const slot of this.slots) {
      if (slot.job) continue;
      const job = this.queue.shift(); if (!job) return;
      slot.job = job; slot.worker ??= this.start(slot);
      slot.timer = setTimeout(() => this.crash(slot, new Error("Ghép thư mời quá thời gian chờ.")), TIMEOUT_MS);
      slot.worker.postMessage({ id: job.id, request: job.request });
    }
  }
  private start(slot: Slot) {
    const worker = new Worker(this.file, { workerData: { root: this.root } });
    worker.on("message", (reply: ComposeReply) => {
      const job = slot.job; if (slot.worker !== worker || job?.id !== reply.id) return;
      clearTimeout(slot.timer); slot.job = undefined;
      if (reply.images) job.resolve(reply.images); else job.reject(new Error(reply.error ?? "Chưa ghép được thư mời."));
      this.next();
    });
    worker.on("error", error => { if (slot.worker === worker) this.crash(slot, error); });
    worker.on("exit", () => { if (slot.worker === worker) this.crash(slot, new Error("Bộ ghép thư mời đã dừng.")); });
    return worker;
  }
  private crash(slot: Slot, error: unknown) {
    const { worker, job } = slot;
    clearTimeout(slot.timer); slot.worker = undefined; slot.job = undefined;
    void worker?.terminate(); job?.reject(error instanceof Error ? error : new Error(String(error)));
    if (!this.closed) this.next();
  }
  close() {
    this.closed = true;
    for (const job of this.queue.splice(0)) job.reject(new Error("Máy chủ đang khởi động lại."));
    for (const slot of this.slots) this.crash(slot, new Error("Máy chủ đang khởi động lại."));
  }
}
