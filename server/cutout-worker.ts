import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { BusyError } from "./concurrency.ts";

export class CutoutError extends Error {
  constructor(message: string, public status = 503) { super(message); }
}
export type FaceBounds = { x: number; y: number; width: number; height: number };
const isPng = (bytes: Uint8Array) => bytes.length >= 24 && Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
/** `cutout`: the cut-out PNG and where its face is. `face`: where the face is. `identity`: also returns the head crop sent to the AI, as PNG bytes. */
export type CutoutMode = "cutout" | "face" | "identity";
export type Cutout = { bytes: Uint8Array; elapsedMs: number; face?: FaceBounds | null; count?: number };
export class CutoutWorker {
  private child?: ChildProcessWithoutNullStreams;
  private output = "";
  private sequence = 0;
  private pending?: { id: number; resolve: (value: Cutout) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };
  private tail = Promise.resolve();
  private closed = false;
  private warm = false;
  /** Jobs queued or running on this process; the pool dispatches to the least loaded worker. */
  load = 0;
  constructor(private root: string, private python?: string, private threads = 2) {}

  ready(): Promise<void> {
    // Once the model has loaded, a status probe must not wait behind queued images.
    if (this.warm && this.child) return Promise.resolve();
    return this.enqueue(() => this.execute()).then(() => { this.warm = true; });
  }

  /** One persistent Python process handles one image at a time; extra jobs wait in its tail. */
  run(bytes: Uint8Array, mode: CutoutMode = "cutout"): Promise<Cutout> {
    return this.enqueue(() => this.execute(bytes, mode));
  }
  private enqueue(work: () => Promise<Cutout>): Promise<Cutout> {
    this.load++;
    const job = this.tail.then(work).finally(() => { this.load--; });
    this.tail = job.then(() => {}, () => {});
    return job;
  }
  private execute(bytes?: Uint8Array, mode: CutoutMode = "cutout"): Promise<Cutout> {
    if (this.closed) return Promise.reject(new CutoutError("Dịch vụ tách nền đang khởi động lại. Hãy thử lại."));
    if (!this.child) this.start();
    return new Promise((resolveJob, reject) => {
      const id = ++this.sequence;
      const timer = setTimeout(() => this.reset(new CutoutError("Tách nền quá thời gian chờ. Lượt tạo không bị trừ.", 504)), 120_000);
      this.pending = { id, resolve: resolveJob, reject, timer };
      this.child!.stdin.write(`${JSON.stringify(bytes ? { id, image: Buffer.from(bytes).toString("base64"), analyze: mode !== "cutout", identity: mode === "identity" } : { id, probe: true })}\n`, error => {
        if (error) this.reset(new CutoutError("Không gửi được ảnh tới bộ tách nền local."));
      });
    });
  }
  private start() {
    const python = this.python || resolve(this.root, ".venv-cutout", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
    const child = spawn(python, ["-u", resolve(this.root, "server/background_worker.py")], {
      cwd: this.root, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
      env: { ...process.env, U2NET_HOME: resolve(this.root, ".cutout-models"), OMP_NUM_THREADS: String(this.threads), OPENBLAS_NUM_THREADS: String(this.threads), NUMBA_NUM_THREADS: String(this.threads), PYTHONUNBUFFERED: "1" },
    });
    this.child = child; this.output = "";
    // Provider/library diagnostics can contain local file paths. Do not echo them to clients.
    child.stderr.on("data", () => {});
    child.stdin.on("error", () => { if (this.child === child) this.reset(new CutoutError("Không kết nối được bộ tách nền local.")); });
    child.on("error", () => { if (this.child === child) this.reset(new CutoutError("Chưa cài bộ tách nền local. Chạy npm run setup:cutout trên máy chủ rồi thử lại.")); });
    child.on("exit", () => { if (this.child === child) this.reset(new CutoutError("Bộ tách nền local đã dừng. Hãy kiểm tra cài đặt hoặc bộ nhớ rồi thử lại.")); });
    child.stdout.on("data", (data: Buffer) => {
      if (this.child !== child) return;
      this.output += data.toString("utf8");
      if (this.output.length > 32 * 1024 * 1024) return this.reset(new CutoutError("Ảnh tách nền vượt giới hạn.", 502));
      let newline: number;
      while ((newline = this.output.indexOf("\n")) >= 0) {
        const line = this.output.slice(0, newline); this.output = this.output.slice(newline + 1);
        if (!line.trim()) continue;
        const pending = this.pending; if (!pending) continue;
        try {
          const value = JSON.parse(line);
          if (value.id !== pending.id) throw new Error("Invalid worker response");
          clearTimeout(pending.timer); this.pending = undefined;
          if (value.error) {
            pending.reject(new CutoutError(value.error === "NOT_READY" ? "Chưa cài đủ model tách nền. Chạy npm run setup:cutout trên máy chủ rồi thử lại." : value.error === "INVALID_IMAGE" ? "Ảnh tách nền không hợp lệ hoặc quá lớn." : value.error === "EMPTY_MASK" ? "Chưa nhận diện được chủ thể để tách nền. Lượt tạo không bị trừ." : "Bộ tách nền chưa xử lý được ảnh. Lượt tạo không bị trừ.", value.error === "INVALID_IMAGE" ? 400 : 503));
          } else if ("face" in value) {
            const { face } = value, image = value.png ?? value.identity;
            if (face !== null && (![face.x, face.y, face.width, face.height].every(n => Number.isFinite(n) && n >= 0 && n <= 1) || face.width <= 0 || face.height <= 0)) throw new Error("Invalid face bounds");
            const bytes = typeof image === "string" ? Buffer.from(image, "base64") : new Uint8Array();
            if (value.png !== undefined && !isPng(bytes)) { pending.reject(new CutoutError("Bộ tách nền trả ảnh không hợp lệ.", 502)); continue; }
            pending.resolve({ bytes, face, count: value.count, elapsedMs: Number(value.elapsedMs) || 0 });
          } else if (value.ready === true) {
            pending.resolve({ bytes: new Uint8Array(), elapsedMs: 0 });
          } else throw new Error("Invalid worker response");
        } catch {
          const error = new CutoutError("Bộ tách nền trả phản hồi không hợp lệ.", 502);
          clearTimeout(pending.timer); pending.reject(error); this.reset(error);
        }
      }
    });
  }
  private reset(error: Error) {
    const child = this.child; this.child = undefined; this.output = ""; this.warm = false;
    if (this.pending) { clearTimeout(this.pending.timer); this.pending.reject(error); this.pending = undefined; }
    child?.kill();
  }
  close() { this.closed = true; this.reset(new CutoutError("Dịch vụ tách nền đang khởi động lại.")); }
}

export type CutoutPoolOptions = { workers?: number; threads?: number; maxQueue?: number };
/** Several Python processes so guests generating at the same time are cut out in parallel.
 * Each process holds its own U²-Net-P session (~300–500 MB RAM): size `workers` to the host. */
export class CutoutPool {
  private workers: CutoutWorker[];
  private jobs = new Map<string, Promise<Cutout>>();
  private cache = new Map<string, Cutout>();
  private maxQueue: number;
  constructor(root: string, python?: string, options: CutoutPoolOptions = {}) {
    const count = Math.max(1, options.workers ?? 2);
    this.workers = Array.from({ length: count }, () => new CutoutWorker(root, python, Math.max(1, options.threads ?? 2)));
    this.maxQueue = Math.max(count, options.maxQueue ?? 24);
  }
  get stats() { return { workers: this.workers.length, load: this.workers.map(worker => worker.load), deduped: this.jobs.size, maxQueue: this.maxQueue }; }
  /** Each Python process runs one job at a time; anything beyond that is waiting. */
  get queueStage() {
    const running = this.workers.filter(worker => worker.load > 0).length;
    const total = this.workers.reduce((sum, worker) => sum + worker.load, 0);
    return { running, queued: total - running, capacity: this.workers.length, maxQueue: this.maxQueue };
  }
  ready(): Promise<void> { return Promise.all(this.workers.map(worker => worker.ready())).then(() => {}); }
  run(bytes: Uint8Array, mode: CutoutMode = "cutout"): Promise<Cutout> {
    const key = `${mode}:${createHash("sha256").update(bytes).digest("hex")}`, cached = this.cache.get(key);
    if (cached) return Promise.resolve(cached);
    const existing = this.jobs.get(key); if (existing) return existing;
    const total = this.workers.reduce((sum, worker) => sum + worker.load, 0);
    if (total >= this.maxQueue) return Promise.reject(new BusyError("Máy chủ đang quá tải, vui lòng thử lại sau", "QUEUE_FULL", 10));
    const worker = this.workers.reduce((best, next) => next.load < best.load ? next : best);
    const job = worker.run(bytes, mode).then(value => {
      this.cache.set(key, value);
      if (this.cache.size > 16) this.cache.delete(this.cache.keys().next().value!);
      return value;
    }).finally(() => this.jobs.delete(key));
    this.jobs.set(key, job);
    return job;
  }
  close() { this.cache.clear(); for (const worker of this.workers) worker.close(); }
}
