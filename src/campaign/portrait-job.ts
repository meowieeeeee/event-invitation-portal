import { uuid } from "../activate/uuid";

/** Whole job: up to 120 s in the queue plus 170 s at the provider, with some slack. */
const JOB_TIMEOUT_MS = 320_000, POLL_TIMEOUT_MS = 40_000, SUBMIT_TIMEOUT_MS = 120_000;
/** Consecutive failed requests tolerated before giving up (the network is really gone). */
const MAX_FAILURES = 6;
export type PortraitJobOptions = { retryMs?: number; timeoutMs?: number };

/** Sends the form once, then asks for the result with short requests. A dropped connection or a proxy
 * error only repeats the question: the job keeps running and the same id never creates two images. */
export async function requestPortrait(form: FormData, { retryMs = 1_500, timeoutMs = JOB_TIMEOUT_MS }: PortraitJobOptions = {}): Promise<Response> {
  const id = uuid(), deadline = Date.now() + timeoutMs;
  let submitted = false, failures = 0;
  while (true) {
    let response: Response | undefined, failure: unknown;
    try {
      response = submitted
        ? await fetch(`/api/portrait/jobs/${id}`, { cache: "no-store", signal: AbortSignal.timeout(POLL_TIMEOUT_MS) })
        : await fetch("/api/portrait/generate", { method: "POST", headers: { "X-Portrait-Job-Id": id }, body: form, signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS) });
    } catch (error) { failure = error; }
    if (response?.status === 202) { submitted = true; failures = 0; }
    // Our server answered (image or a real error). Only 5xx without the job header come from a proxy.
    else if (response && (response.status < 500 || response.headers.has("X-Portrait-Job"))) return response;
    else {
      if (++failures >= MAX_FAILURES) { if (response) return response; throw failure; }
      await new Promise(resolve => setTimeout(resolve, retryMs * failures));
    }
    if (Date.now() > deadline) throw new DOMException("Portrait job timed out", "TimeoutError");
  }
}
