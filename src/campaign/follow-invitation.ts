import { ConnectionError, retryConnection } from "../activate/data-client";
import { JobStatusSchema, type JobRequest, type JobStatus, type RunningJob } from "./invitation-job";

const UPLOAD_TIMEOUT_MS = 180_000, POLL_TIMEOUT_MS = 15_000, POLL_MS = 1_500;
/** The server works on without us, so a guest who loses the network may take a while to come back. */
const GIVE_UP_MS = 5 * 60_000;
const NO_ANSWER = "Mất kết nối tới máy chủ. Thư mời vẫn đang được tạo; hãy tải lại trang sau ít phút để xem.";

async function read(response: Response): Promise<JobStatus> {
  const body: unknown = await response.json().catch(() => undefined);
  if (response.ok) { const parsed = JobStatusSchema.safeParse(body); if (parsed.success) return parsed.data; }
  const message = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : undefined;
  if (!message || response.status >= 500) throw new ConnectionError(message ?? "Không kết nối được máy chủ. Hãy thử lại.");
  throw new Error(message);
}
/** Uploads the photo and starts the job. Safe to repeat: the request id starts one job only. */
export function submitInvitation(request: JobRequest, photo: Blob): Promise<JobStatus> {
  const form = new FormData();
  for (const [key, value] of Object.entries(request)) form.set(key, value);
  form.set("photo", photo, "photo");
  return retryConnection(async () => {
    try { return await read(await fetch("/api/invitations/create", { method: "POST", body: form, signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) })); }
    catch (error) {
      if (error instanceof TypeError) throw new ConnectionError("Không gửi được ảnh. Kiểm tra mạng rồi thử lại.");
      if (error instanceof DOMException && error.name === "TimeoutError") throw new Error("Mạng quá chậm nên chưa gửi xong ảnh. Hãy đổi Wi-Fi hoặc 4G rồi thử lại.");
      throw error;
    }
  });
}
export const invitationStatus = async (signal?: AbortSignal) => read(await fetch("/api/invitations/status", { cache: "no-store", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(POLL_TIMEOUT_MS)]) : AbortSignal.timeout(POLL_TIMEOUT_MS) }));

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
  signal.addEventListener("abort", stop, { once: true });
});
/** Reports progress until the job ends. Lost requests are simply asked again. */
export async function followInvitation(onProgress: (job: RunningJob) => void, signal: AbortSignal, { pollMs = POLL_MS, giveUpMs = GIVE_UP_MS } = {}): Promise<Exclude<JobStatus, RunningJob>> {
  let answeredAt = Date.now();
  while (true) {
    signal.throwIfAborted();
    try {
      const status = await invitationStatus(signal); answeredAt = Date.now();
      if (status.state !== "running") return status;
      onProgress(status);
    } catch (error) {
      signal.throwIfAborted();
      const lost = error instanceof ConnectionError || error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError");
      if (!lost) throw error;
      if (Date.now() - answeredAt > giveUpMs) throw new Error(NO_ANSWER);
    }
    await pause(pollMs, signal);
  }
}
