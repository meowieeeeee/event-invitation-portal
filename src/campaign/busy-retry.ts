/** Server answers 429 with one of these codes when a slot is momentarily unavailable.
 * The attempt lease stays alive (heartbeat), so the browser waits and re-sends the same step. */
const RETRYABLE = new Set(["QUEUE_TIMEOUT", "PROVIDER_BUSY"]);
/** Shown at once when the server queue is full: the browser does not wait or retry. */
export const QUEUE_FULL_MESSAGE = "Máy chủ đang quá tải, vui lòng thử lại sau";
/** Shown once the browser stops retrying. The server's own text says "the system will retry",
 * which is no longer true at this point, so it is replaced. */
export const BUSY_GIVE_UP_MESSAGE = "Hệ thống đang quá tải. Hãy bấm Nhận thư mời để thử lại.";

/** Callbacks for the UI while a request sits in the server queue. */
export type QueueWatcher = {
  /** Called each time the server answers "busy" and the browser schedules another try. */
  onWait?: (message: string) => void;
  /** Called once when the request leaves the queue (served, failed, gave up or aborted) after having waited. */
  onResume?: () => void;
};
export type BusyRetryOptions = QueueWatcher & {
  /** Total time to keep retrying before giving up. */
  maxWaitMs?: number;
  /** Error text returned when retrying stops; defaults to {@link BUSY_GIVE_UP_MESSAGE}. */
  giveUpMessage?: string;
};

export async function fetchWithBusyRetry(send: () => Promise<Response>, { onWait, onResume, maxWaitMs = 6 * 60_000, giveUpMessage = BUSY_GIVE_UP_MESSAGE }: BusyRetryOptions = {}): Promise<Response> {
  const deadline = Date.now() + maxWaitMs;
  let waited = false;
  try { for (let round = 1; ; round++) {
    const response = await send();
    if (response.status !== 429) return response;
    const body: { code?: string } = await response.clone().json().catch(() => ({}));
    // Full queue: fail fast with a fixed message instead of waiting in line.
    if (body.code === "QUEUE_FULL")
      return Response.json({ error: QUEUE_FULL_MESSAGE, code: body.code }, { status: 429, headers: { "Cache-Control": "no-store" } });
    if (!body.code || !RETRYABLE.has(body.code)) return response;
    const hinted = Number(response.headers.get("Retry-After"));
    const delay = Math.min(30_000, (Number.isFinite(hinted) && hinted > 0 ? hinted * 1000 : 3_000 * round)) + Math.floor(Math.random() * 1_500);
    if (Date.now() + delay > deadline)
      // Same status/code so callers keep their 429 handling; only the user-facing text changes.
      return Response.json({ error: giveUpMessage, code: body.code }, { status: 429, headers: { "Cache-Control": "no-store" } });
    waited = true;
    onWait?.("Đang có nhiều người tạo ảnh cùng lúc. Bạn đang trong hàng chờ, vui lòng giữ trang này…");
    await new Promise(resolve => setTimeout(resolve, delay));
  } } finally { if (waited) onResume?.(); }
}
