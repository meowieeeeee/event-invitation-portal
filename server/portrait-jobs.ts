/** Portrait jobs that outlive one HTTP request.
 * Cloudflare drops a request that has no response after ~120 s, and phones drop connections when the
 * network changes. The browser therefore submits once, then asks for the result with short requests. */
type Stored = { status: number; headers: Record<string, string>; bytes: Uint8Array };
type Job = { done: Promise<Stored>; abort: AbortController; polls: number; seenAt: number; finishedAt?: number };
export type PortraitJobOptions = {
  /** How long one status request may stay open; must be far below the proxy limit. */
  waitMs?: number;
  /** A job nobody has asked about for this long is cancelled, which frees its AI slot. */
  abandonedMs?: number;
  /** Finished results stay available this long, so a lost response can be requested again. */
  keepMs?: number;
  sweepMs?: number;
};
export const JOB_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
/** Marks answers of the job itself, as opposed to errors made up by a proxy on the way. */
export const JOB_RESULT_HEADER = "X-Portrait-Job";

export class PortraitJobs {
  private jobs = new Map<string, Job>();
  private timer: ReturnType<typeof setInterval>;
  private options: Required<PortraitJobOptions>;
  constructor(options: PortraitJobOptions = {}) {
    this.options = { waitMs: 20_000, abandonedMs: 90_000, keepMs: 5 * 60_000, sweepMs: 10_000, ...options };
    this.timer = setInterval(() => this.sweep(), this.options.sweepMs); this.timer.unref();
  }
  has(id: string) { return this.jobs.has(id); }
  /** Starts the job once: sending the same id again joins the running job instead of paying for a second image. */
  start(id: string, run: (signal: AbortSignal) => Promise<Response>) {
    if (this.jobs.has(id)) return;
    const abort = new AbortController();
    const done = run(abort.signal)
      .then(async response => ({ status: response.status, headers: Object.fromEntries(response.headers), bytes: new Uint8Array(await response.arrayBuffer()) }))
      .catch((): Stored => ({ status: 502, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, bytes: new TextEncoder().encode(JSON.stringify({ error: "Không kết nối được dịch vụ tạo chân dung." })) }));
    const job: Job = { done, abort, polls: 0, seenAt: Date.now() };
    this.jobs.set(id, job);
    void done.then(() => { job.finishedAt = Date.now(); });
  }
  /** The result, 202 while it is still being made, or 404 when the server does not know the job. */
  async result(id: string): Promise<Response> {
    const job = this.jobs.get(id), headers = { "Cache-Control": "no-store", [JOB_RESULT_HEADER]: "done" };
    if (!job) return Response.json({ error: "Phiên tạo ảnh bị gián đoạn. Hãy thử lại; lượt lỗi không bị trừ.", code: "PORTRAIT_JOB_LOST" }, { status: 404, headers });
    job.polls++;
    let timer: NodeJS.Timeout | undefined;
    try {
      const stored = await Promise.race([job.done, new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), this.options.waitMs); })]);
      if (!stored) return pendingJob(id);
      return new Response(new Uint8Array(stored.bytes), { status: stored.status, headers: { ...stored.headers, [JOB_RESULT_HEADER]: "done" } });
    } finally { clearTimeout(timer); job.polls--; job.seenAt = Date.now(); }
  }
  private sweep(now = Date.now()) {
    for (const [id, job] of this.jobs) {
      if (job.finishedAt !== undefined) { if (now - job.finishedAt > this.options.keepMs) this.jobs.delete(id); }
      else if (!job.polls && now - job.seenAt > this.options.abandonedMs) { this.jobs.delete(id); job.abort.abort(); }
    }
  }
  close() { clearInterval(this.timer); for (const job of this.jobs.values()) job.abort.abort(); this.jobs.clear(); }
}
export const pendingJob = (id: string) => Response.json({ id, status: "pending" }, { status: 202, headers: { "Cache-Control": "no-store" } });
