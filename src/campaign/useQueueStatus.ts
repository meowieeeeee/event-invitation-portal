import { useEffect, useState } from "react";
import { portal } from "./api";
import type { QueueStatus } from "./queue-status";

export type QueueState = { status?: QueueStatus; error?: string };

/** Polls /api/admin/queue while the tab is visible; aborts in-flight requests on unmount/next tick. */
export function useQueueStatus(intervalMs = 3000): QueueState {
  const [state, setState] = useState<QueueState>({});
  useEffect(() => {
    let alive = true, controller: AbortController | undefined;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      controller?.abort(); const current = controller = new AbortController();
      try {
        const status = await portal.queue(current.signal);
        if (alive && !current.signal.aborted) setState({ status });
      } catch (error) {
        if (!alive || current.signal.aborted) return;
        // Keep the last numbers on screen; only flag that they are stale.
        setState(previous => ({ ...previous, error: error instanceof Error ? error.message : "Chưa đọc được hàng chờ." }));
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), intervalMs);
    document.addEventListener("visibilitychange", load);
    return () => { alive = false; controller?.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", load); };
  }, [intervalMs]);
  return state;
}
