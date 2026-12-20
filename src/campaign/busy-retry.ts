/** Server answers 429 with one of these codes when the image pipeline is momentarily full.
 * The attempt lease stays alive (heartbeat), so the browser waits and re-sends the same step. */
const RETRYABLE = new Set(["QUEUE_FULL", "QUEUE_TIMEOUT", "PROVIDER_BUSY"]);

export type BusyRetryOptions = {
  /** Shown to the guest while waiting, e.g. "Đang xếp hàng…". */
  onWait?: (message: string) => void;
  /** Total time to keep retrying before surfacing the server message. */
  maxWaitMs?: number;
};

export async function fetchWithBusyRetry(send: () => Promise<Response>, { onWait, maxWaitMs = 6 * 60_000 }: BusyRetryOptions = {}): Promise<Response> {
  const deadline = Date.now() + maxWaitMs;
  for (let round = 1; ; round++) {
    const response = await send();
    if (response.status !== 429) return response;
    const body: { code?: string } = await response.clone().json().catch(() => ({}));
    if (!body.code || !RETRYABLE.has(body.code)) return response;
    const hinted = Number(response.headers.get("Retry-After"));
    const delay = Math.min(30_000, (Number.isFinite(hinted) && hinted > 0 ? hinted * 1000 : 3_000 * round)) + Math.floor(Math.random() * 1_500);
    if (Date.now() + delay > deadline) return response;
    onWait?.("Đang có nhiều người tạo ảnh cùng lúc. Bạn đang trong hàng chờ, vui lòng giữ trang này…");
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}
