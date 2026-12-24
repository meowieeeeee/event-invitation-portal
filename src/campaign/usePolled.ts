import { useEffect, useState } from "react";

export type Polled<T> = { value?: T; error?: string };

/** Loads now and then every `intervalMs` while the tab is visible. A new `load` starts over at once and
 * aborts the request in flight; the last value stays on screen, also when a request fails. */
export function usePolled<T>(load: (signal: AbortSignal) => Promise<T>, intervalMs = 3000): Polled<T> {
  const [state, setState] = useState<Polled<T>>({});
  useEffect(() => {
    let alive = true, controller: AbortController | undefined;
    const run = async () => {
      if (document.visibilityState !== "visible") return;
      controller?.abort(); const current = controller = new AbortController();
      try {
        const value = await load(current.signal);
        if (alive && !current.signal.aborted) setState({ value });
      } catch (error) {
        if (!alive || current.signal.aborted) return;
        setState(previous => ({ ...previous, error: error instanceof Error ? error.message : "Chưa đọc được dữ liệu." }));
      }
    };
    void run();
    const timer = window.setInterval(() => void run(), intervalMs);
    document.addEventListener("visibilitychange", run);
    return () => { alive = false; controller?.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", run); };
  }, [load, intervalMs]);
  return state;
}
