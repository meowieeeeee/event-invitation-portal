/** FIFO concurrency limiter shared by the portrait relay and the cutout pool.
 * Requests wait in order instead of being rejected while a slot is busy. */
export type BusyCode = "QUEUE_FULL" | "QUEUE_TIMEOUT";
export class BusyError extends Error {
  constructor(message: string, public code: BusyCode, public retryAfterSec: number) { super(message); }
}
export type LimiterOptions = { concurrency: number; maxQueue: number; maxWaitMs: number };
type Waiter = { start: () => void; fail: (error: unknown) => void };

export class Limiter {
  private running = 0;
  private queue: Waiter[] = [];
  constructor(private options: LimiterOptions) {
    if (!(options.concurrency >= 1)) throw new RangeError("concurrency must be >= 1");
  }
  get stats() { return { running: this.running, queued: this.queue.length, concurrency: this.options.concurrency, maxQueue: this.options.maxQueue }; }
  /** Roughly how long a newcomer would wait; used for Retry-After. */
  private retryAfter() { return Math.min(60, 5 + Math.ceil(this.queue.length / this.options.concurrency) * 10); }

  async run<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    if (this.running < this.options.concurrency && !this.queue.length) this.running++;
    else await this.wait(signal);
    try { return await work(); }
    finally { this.release(); }
  }
  private wait(signal?: AbortSignal) {
    if (this.queue.length >= this.options.maxQueue)
      return Promise.reject(new BusyError("Đang có nhiều người tạo ảnh cùng lúc. Hệ thống sẽ tự thử lại; lượt tạo không bị trừ.", "QUEUE_FULL", this.retryAfter()));
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        start: () => { cleanup(); resolve(); },
        fail: error => { cleanup(); reject(error); },
      };
      const remove = () => { const index = this.queue.indexOf(waiter); if (index >= 0) this.queue.splice(index, 1); };
      const timer = setTimeout(() => { remove(); waiter.fail(new BusyError("Hàng chờ tạo ảnh đang dài. Hệ thống sẽ tự thử lại; lượt tạo không bị trừ.", "QUEUE_TIMEOUT", this.retryAfter())); }, this.options.maxWaitMs);
      const onAbort = () => { remove(); waiter.fail(signal!.reason); };
      const cleanup = () => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.queue.push(waiter);
    });
  }
  private release() {
    const next = this.queue.shift();
    if (next) next.start(); // Slot passes directly to the next waiter; running stays the same.
    else this.running--;
  }
}

export function envNumber(value: string | undefined, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && value?.trim() ? Math.min(max, Math.max(min, Math.floor(parsed))) : fallback;
}
