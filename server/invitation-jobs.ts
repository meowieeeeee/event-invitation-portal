/** Makes a whole invitation on the server: face check, AI portrait, cutout, card, saving.
 * The guest uploads one photo and may close the page; the attempt finishes or is refunded either way. */
import { randomInt, randomUUID } from "node:crypto";
import { CAMPAIGN, MODELS, type GenerationPose } from "../src/activate/types.ts";
import { PORTRAIT_MATTE_VERSION } from "../src/activate/matte-version.ts";
import type { Employee, GenerationAttempt } from "../src/activate/employees/types.ts";
import { JOB_STAGES, JobRequestSchema, MAX_JOB_PHOTO, type JobRequest, type JobStatus, type RunningJob, type TimingKey, type Timings } from "../src/campaign/invitation-job.ts";
import { CAMPAIGN_COMPOSITION_VERSION, CAMPAIGN_LAYOUT_VERSION } from "../src/campaign/layout.ts";
import { printedAgency } from "../src/campaign/guest-type.ts";
import { eventPortraitPrompt } from "../src/campaign/prompt.ts";
import { BusyError } from "./concurrency.ts";
import type { Composer } from "./composer.ts";
import { CutoutError } from "./cutout-worker.ts";
import type { PortalAuth } from "./portal-auth.ts";
import type { Services } from "./services.ts";
import { SqliteStore, StoreError, type AssetRef } from "./sqlite-store.ts";
import { storeService } from "./store-service.ts";

/** A failure whose text is written for the guest. */
class JobError extends Error {
  /** `detail`: short technical reason, shown to the admin only. */
  constructor(message: string, readonly detail?: string) { super(message); }
}
type Job = { id: string; attempt: GenerationAttempt; status: JobStatus; stageAt: number; endedAt?: number };
export type JobOptions = {
  maxJobs?: number;
  /** Total time to keep asking while a queue is full or the provider is overloaded. */
  busyWaitMs?: number;
  busyDelayMs?: number;
  renewMs?: number;
  /** How long a finished job can still be asked about. */
  keepMs?: number;
};
type Parts = Pick<Services, "cutout" | "generate"> & {
  /** Called with the asset id of every finished card. */
  onCard?: (id: string) => void;
  composer: Pick<Composer, "card" | "referencesFor"> };
const RETRYABLE = new Set(["QUEUE_FULL", "QUEUE_TIMEOUT", "PROVIDER_BUSY"]);
const RESTARTED = "Máy chủ vừa khởi động lại nên lượt tạo bị dừng. Lượt đã được hoàn lại, hãy thử lại.";
const sleep = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms).unref(); });

export class InvitationJobs {
  /** Latest job of each guest. A guest can only run one at a time. */
  private jobs = new Map<string, Job>();
  private options: Required<JobOptions>;
  private closed = false;
  constructor(private db: SqliteStore, private parts: Parts, options: JobOptions = {}) {
    this.options = { maxJobs: 300, busyWaitMs: 10 * 60_000, busyDelayMs: 2_000, renewMs: 30_000, keepMs: 30 * 60_000, ...options };
  }
  /** Attempts still pending when the server starts belong to a process that is gone: refund them now, not in five minutes. */
  recover() {
    for (const attempt of this.db.all<GenerationAttempt>("attempts", "AND status='pending'")) storeService(this.db, "attempts/fail", { id: attempt.id, error: RESTARTED });
  }
  status(employeeId: string): JobStatus {
    const job = this.jobs.get(employeeId); if (!job) return { state: "none" };
    return job.status.state === "running" ? { ...job.status, stageMs: Date.now() - job.stageAt } : job.status;
  }
  /** Live step of an attempt this server is working on. */
  stageOf(attemptId: string) {
    for (const { attempt, status } of this.jobs.values()) if (attempt.id === attemptId && status.state === "running") return status.stage;
    return undefined;
  }
  get maxJobs() { return this.options.maxJobs; }
  /** Guests at each step right now, in order of work. */
  load(now = Date.now()) {
    const running = [...this.jobs.values()].flatMap(({ status, stageAt }) => status.state === "running" ? [{ stage: status.stage, ms: now - stageAt }] : []);
    return JOB_STAGES.map(stage => {
      const here = running.filter(job => job.stage === stage);
      return { stage, people: here.length, longestMs: Math.max(0, ...here.map(job => job.ms)) };
    });
  }
  /** Reserves the attempt and starts working. Sending the same request again only returns its status. */
  start(employeeId: string, request: JobRequest, photo: Uint8Array, uploadMs = 0): JobStatus {
    const current = this.jobs.get(employeeId);
    if (current?.id === request.requestId) return this.status(employeeId);
    this.forgetOld();
    if (this.closed) throw new StoreError(RESTARTED, 503);
    if ([...this.jobs.values()].filter(job => job.status.state === "running").length >= this.options.maxJobs) throw new StoreError("Máy chủ đang quá tải, vui lòng thử lại sau", 429, "QUEUE_FULL");
    const reserved = storeService(this.db, "attempts/reserve", { employeeId, requestId: request.requestId, registration: { agencyName: request.agencyName, location: request.location } }) as { attempt: GenerationAttempt; reused: boolean; employee: Employee };
    if (reserved.reused) throw new StoreError("Lượt này đã kết thúc. Hãy bấm Nhận thư mời để tạo lại.", 409);
    const job: Job = { id: request.requestId, attempt: reserved.attempt, stageAt: Date.now(), status: { state: "running", id: request.requestId, stage: "identity", stageMs: 0 } };
    this.jobs.set(employeeId, job);
    void this.run(job, reserved.employee, request.pose, photo, { upload: uploadMs });
    return job.status;
  }
  private forgetOld(now = Date.now()) {
    for (const [id, job] of this.jobs) if (job.endedAt !== undefined && now - job.endedAt > this.options.keepMs) this.jobs.delete(id);
  }
  private stage(job: Job, stage: RunningJob["stage"]) {
    job.status = { state: "running", id: job.id, stage, stageMs: 0 }; job.stageAt = Date.now();
  }
  private async run(job: Job, person: Employee, pose: GenerationPose, photo: Uint8Array, timings: Timings) {
    const started = Date.now();
    const renew = setInterval(() => {
      try { storeService(this.db, "attempts/renew", { id: job.attempt.id }); } catch (error) { this.log("warn", "Không gia hạn được lượt tạo", { attempt: job.attempt.id, error: String(error) }); }
    }, this.options.renewMs);
    try {
      await this.make(job, person, pose, photo, timings);
      job.status = { state: "done", id: job.id, invitationId: job.attempt.invitationId };
      this.log("info", "Đã tạo thư mời", { attempt: job.attempt.id, ms: Date.now() - started, timings });
    } catch (error) {
      const message = error instanceof JobError || error instanceof CutoutError || error instanceof StoreError ? error.message : "Chưa tạo được thư mời. Hãy thử lại; lượt tạo không bị trừ.";
      if (!this.closed) {
        try { storeService(this.db, "attempts/fail", { id: job.attempt.id, error: message, stage: job.status.state === "running" ? job.status.stage : undefined, detail: error instanceof JobError ? error.detail : undefined, timings }); } catch (cause) { this.log("error", "Không hoàn được lượt tạo", { attempt: job.attempt.id, error: String(cause) }); }
      }
      job.status = { state: "failed", id: job.id, error: message };
      this.log("warn", "Tạo thư mời lỗi", { attempt: job.attempt.id, ms: Date.now() - started, timings, error: error instanceof Error ? error.message : String(error) });
    } finally { clearInterval(renew); job.endedAt = Date.now(); }
  }
  private async make(job: Job, person: Employee, pose: GenerationPose, photo: Uint8Array, timings: Timings) {
    const add = (key: TimingKey, ms: number) => { timings[key] = (timings[key] ?? 0) + Math.round(ms); };
    const timed = async <T>(key: TimingKey, work: () => Promise<T>): Promise<T> => { const from = Date.now(); try { return await work(); } finally { add(key, Date.now() - from); } };
    const { cutout, generate, composer } = this.parts, png = (bytes: Uint8Array) => new Blob([new Uint8Array(bytes)], { type: "image/png" });
    const [found, references] = await timed("identity", () => Promise.all([this.patiently(() => cutout(photo, "identity")), composer.referencesFor(pose)]));
    if (!found.face) throw new JobError((found.count ?? 0) > 1 ? "Ảnh có nhiều khuôn mặt. Hãy chọn ảnh chỉ có bạn; lượt tạo không bị trừ." : "Chưa nhìn rõ khuôn mặt. Hãy chọn ảnh chính diện, đủ sáng; lượt tạo không bị trừ.");
    const identity = found.bytes, seed = randomInt(2 ** 32);

    this.stage(job, "queued");
    // Waiting covers full queues, a busy provider and the pauses in between; drawing only the time at the AI.
    const asked = Date.now(); let atProvider = 0;
    const source = await this.patiently(async () => {
      const form = new FormData();
      form.set("model", MODELS.flux31Fast); form.set("seed", String(seed)); form.set("prompt", eventPortraitPrompt(pose));
      form.set("input_image_0", png(identity), "identity.png"); form.set("input_image_1", png(references.shirt), "manulife-shirt.png");
      form.set("input_image_2", png(references.pose), `${pose}.png`); form.set("input_image_3", png(references.hand), `${pose}-hand-detail.png`);
      let begun = Date.now();
      const response = await generate(new Request("http://localhost/api/portrait/generate", { method: "POST", body: form }), () => { begun = Date.now(); this.stage(job, "portrait"); });
      const spent = Date.now() - begun, download = Number(/download;dur=(\d+)/.exec(response.headers.get("server-timing") ?? "")?.[1] ?? 0);
      atProvider = response.status === 429 ? 0 : spent;
      add("draw", Math.max(0, atProvider - download)); if (download) add("download", download);
      if (response.ok) return { bytes: new Uint8Array(await response.arrayBuffer()), type: response.headers.get("content-type") ?? "image/png" };
      const failure = await response.json().catch(() => ({})) as { error?: string; code?: string; networkCode?: string; upstreamStatus?: number };
      if (response.status === 429 && failure.code && RETRYABLE.has(failure.code)) { this.stage(job, "queued"); throw new BusyError(failure.error ?? "", "QUEUE_TIMEOUT", 0); }
      throw new JobError(failure.error || "Chưa tạo được chân dung. Hãy thử lại.", [failure.networkCode, failure.upstreamStatus && `BFL HTTP ${failure.upstreamStatus}`, failure.code].filter(Boolean).join(" · "));
    }).finally(() => add("queued", Math.max(0, Date.now() - asked - atProvider)));

    this.stage(job, "cutout");
    const { bytes: portrait, face = null } = await timed("cutout", async () => {
      const cut = await this.patiently(() => cutout(source.bytes, "cutout"));
      // The cutout reports the face it found; ask separately only when it says nothing at all.
      return cut.face !== undefined ? cut : { ...cut, face: (await this.patiently(() => cutout(cut.bytes, "face"))).face };
    });
    this.stage(job, "compose");
    const location = person.location!, name = person.registeredName!, agency = printedAgency(person.guestType, person.agencyName ?? "", person.agencyCode!);
    const card = await timed("compose", () => composer.card({ location, name, ...agency, portrait, face }));
    const saved = this.save(job, person, pose, seed, timings, { original: { bytes: photo, type: photo[0] === 0x89 ? "image/png" : "image/jpeg" }, portraitSource: source, portraitIdentity: { bytes: identity }, portrait: { bytes: portrait }, preview: { bytes: card } });
    this.parts.onCard?.(saved);
  }
  private save(job: Job, person: Employee, pose: GenerationPose, seed: number, timings: Timings, images: Record<"original" | "portrait" | "portraitSource" | "portraitIdentity" | "preview", { bytes: Uint8Array; type?: string }>) {
    if (this.closed) throw new JobError(RESTARTED);
    const now = Date.now(), refs = Object.fromEntries(Object.entries(images).map(([key, image]) => [key, this.db.asset(image.bytes, image.type ?? "image/png")])) as Record<keyof typeof images, AssetRef>;
    const invitation = {
      id: job.attempt.invitationId, employeeId: person.id, eventId: CAMPAIGN.id, code: randomUUID(), name: person.registeredName!, agency: person.agencyName ?? "",
      campaign: { location: person.location!, agencyCode: person.agencyCode!, ...(person.guestType ? { guestType: person.guestType } : {}), version: CAMPAIGN_COMPOSITION_VERSION }, ...refs,
      portraitMatteVersion: PORTRAIT_MATTE_VERSION, sourceVersion: 1, portraitVersion: 1, revision: 1, layoutVersion: CAMPAIGN_LAYOUT_VERSION,
      selection: { style: "photo", bodyStyle: "balanced", concept: "business", conceptDescription: "Áo thun xanh Manulife theo ảnh tham chiếu", conceptVersion: 30, outfit: "custom", pose, seed, palette: ["#00a758", "#0434e9"], model: MODELS.flux31Fast },
      rsvp: "pending", createdAt: now, updatedAt: now,
    };
    try { storeService(this.db, "attempts/complete", { id: job.attempt.id, invitation, timings }); }
    catch (error) { // E.g. the employee was deleted meanwhile: do not leave their images behind.
      this.db.transaction(() => this.db.removeUnusedAssets(Object.values(refs).map(ref => ref.$asset)));
      throw error;
    }
    return refs.preview.$asset;
  }
  /** The guest already waits in line: a full queue only means asking again a little later. */
  private async patiently<T>(work: () => Promise<T>): Promise<T> {
    const deadline = Date.now() + this.options.busyWaitMs;
    while (true) {
      try { return await work(); }
      catch (error) {
        if (!(error instanceof BusyError)) throw error;
        if (this.closed || Date.now() > deadline) throw new JobError("Hệ thống đang quá tải. Hãy bấm Nhận thư mời để thử lại; lượt tạo không bị trừ.");
        await sleep(this.options.busyDelayMs * (1 + Math.random()));
      }
    }
  }
  private log(level: "info" | "warn" | "error", message: string, context: Record<string, unknown>) {
    console[level](JSON.stringify({ time: new Date().toISOString(), level, message, ...context }));
  }
  /** Running jobs end without touching the database again; `recover` refunds them at the next start. */
  close() { this.closed = true; }
}

const MAX_BODY = MAX_JOB_PHOTO + 64 * 1024;
async function readForm(request: Request): Promise<FormData> {
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data") || !request.body) throw new StoreError("Cần gửi ảnh bằng FormData.", 415);
  const chunks: Uint8Array[] = []; let size = 0;
  for (const reader = request.body.getReader(); ;) {
    const part = await reader.read(); if (part.done) break;
    size += part.value.byteLength;
    if (size > MAX_BODY) { void reader.cancel(); throw new StoreError("Ảnh vượt quá 15 MB. Hãy chọn ảnh nhỏ hơn.", 413); }
    chunks.push(part.value);
  }
  try { return await new Response(Buffer.concat(chunks), { headers: { "Content-Type": request.headers.get("content-type")! } }).formData(); }
  catch { throw new StoreError("Không đọc được yêu cầu tạo thư mời."); }
}
/** POST /api/invitations/create starts a job for the signed-in guest; GET /api/invitations/status reports on it. */
export function createInvitationHandler(jobs: InvitationJobs, auth?: Pick<PortalAuth, "session">) {
  return async (request: Request): Promise<Response> => {
    const headers = { "Cache-Control": "no-store" };
    try {
      const url = new URL(request.url), origin = request.headers.get("origin");
      if (origin && origin !== url.origin) throw new StoreError("Origin không được phép.", 403);
      // The guest is always the session's own employee; no id is accepted from the browser.
      const employeeId = auth?.session(request, "employee")?.employeeId;
      if (!employeeId) throw new StoreError("Hãy đăng nhập để tiếp tục.", 401);
      if (url.pathname === "/api/invitations/status" && request.method === "GET") return Response.json(jobs.status(employeeId), { headers });
      if (url.pathname !== "/api/invitations/create") throw new StoreError("Không tìm thấy dịch vụ.", 404);
      if (request.method !== "POST") throw new StoreError("Chỉ nhận yêu cầu POST.", 405);
      const arrived = Date.now(), form = await readForm(request), uploadMs = Date.now() - arrived, photo = form.get("photo");
      const parsed = JobRequestSchema.safeParse(Object.fromEntries(["requestId", "pose", "agencyName", "location"].map(key => [key, form.get(key)])));
      if (!parsed.success) throw new StoreError("Thông tin nhận thư mời chưa hợp lệ. Hãy tải lại trang.");
      if (!(photo instanceof Blob) || !photo.size) throw new StoreError("Thiếu ảnh chân dung.");
      const bytes = new Uint8Array(await photo.arrayBuffer());
      const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47, jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      if (!png && !jpeg) throw new StoreError("Chỉ nhận ảnh JPG hoặc PNG.");
      return Response.json(jobs.start(employeeId, parsed.data, bytes, uploadMs), { status: 202, headers });
    } catch (error) {
      const known = error instanceof StoreError;
      if (!known) console.error("Invitation request failed:", error instanceof Error ? error.message : "Unknown error");
      return Response.json({ error: known ? error.message : "Máy chủ chưa nhận được yêu cầu. Hãy thử lại.", ...(known && error.code ? { code: error.code } : {}) }, { status: known ? error.status : 500, headers });
    }
  };
}
