import { useCallback, useEffect, useState } from "react";

const RETRY_MS = [2_000, 5_000];
export type FullImage = {
  /** Kept in memory: iOS only allows sharing straight from the tap, without a download in between. */
  blob?: Blob;
  /** Object URL of `blob`. */
  url?: string;
  /** 0–100 while downloading, when the size is known. */
  percent?: number;
  failed: boolean;
  retry: () => void;
};

async function download(url: string, signal: AbortSignal, onPercent: (percent: number) => void): Promise<Blob> {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error("Không tải được ảnh thư mời.");
  const total = Number(response.headers.get("content-length")), chunks: BlobPart[] = []; let size = 0;
  for (const reader = response.body.getReader(); ;) {
    const part = await reader.read(); if (part.done) break;
    chunks.push(part.value as BlobPart); size += part.value.byteLength;
    if (total > 0) onPercent(Math.min(100, Math.floor(size / total * 100)));
  }
  return new Blob(chunks, { type: response.headers.get("content-type") ?? "image/png" });
}

/** Downloads the full image in the background while a light preview is on screen. Another `source` cancels it. */
export function useFullImage(source?: string): FullImage {
  const [state, setState] = useState<Omit<FullImage, "retry"> & { source?: string }>({ failed: false }), [round, setRound] = useState(0);
  useEffect(() => {
    if (!source) return;
    const controller = new AbortController(), { signal } = controller; let url: string | undefined;
    setState({ source, failed: false });
    void (async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          const blob = await download(source, signal, percent => { if (!signal.aborted) setState(state => state.percent === percent ? state : { ...state, percent }); });
          if (signal.aborted) return;
          url = URL.createObjectURL(blob); setState({ source, blob, url, failed: false }); return;
        } catch {
          if (signal.aborted) return;
          const delay = RETRY_MS[attempt];
          if (delay === undefined) { setState({ source, failed: true }); return; }
          await new Promise(resolve => setTimeout(resolve, delay)); if (signal.aborted) return;
        }
      }
    })();
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [source, round]);
  const retry = useCallback(() => setRound(value => value + 1), []);
  // Until the effect has run for a new source, the previous image must not be offered.
  return state.source === source ? { ...state, retry } : { failed: false, retry };
}
