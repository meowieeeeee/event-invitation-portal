import { uuid } from "./uuid";
import { useEffect, useState } from "react";
import { getLedBackground } from "./db";
import type { LedBackgroundMedia } from "./types";

export function useLedBackground() {
  const [snapshot, setSnapshot] = useState<{
    revision: string;
    background?: LedBackgroundMedia;
  }>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let reading = false;
    let queued = false;
    let revision: string | undefined;
    async function refresh() {
      if (!active) return;
      if (reading) {
        queued = true;
        return;
      }
      reading = true;
      try {
        const next = await getLedBackground(revision);
        if (active) {
          if (next.revision !== revision) {
            revision = next.revision;
            setSnapshot(next);
          }
          setError("");
        }
      } catch {
        if (active)
          setError("Không đọc được cấu hình nền LED. Hãy tải lại trang.");
      } finally {
        reading = false;
        if (queued) {
          queued = false;
          void refresh();
        }
      }
    }
    const wake = () => {
      void refresh();
    };
    window.addEventListener("activate-data", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("pageshow", wake);
    document.addEventListener("visibilitychange", wake);
    const timer = window.setInterval(wake, 1500);
    wake();
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("activate-data", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("pageshow", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  return { ...snapshot, loaded: !!snapshot, error };
}

export async function validateLedMedia(file: File): Promise<LedBackgroundMedia> {
  const kind = ["image/jpeg", "image/png", "image/webp"].includes(file.type)
    ? "image"
    : ["video/mp4", "video/webm"].includes(file.type)
      ? "video"
      : undefined;
  if (!kind) throw new Error("Hãy chọn ảnh JPG, PNG, WebP hoặc video MP4, WebM.");
  const limit = kind === "image" ? 20 : 200;
  if (!file.size || file.size > limit * 1024 * 1024)
    throw new Error(`Tệp phải có dữ liệu và không vượt quá ${limit} MB.`);
  const url = URL.createObjectURL(file);
  const media = kind === "image" ? new Image() : document.createElement("video");
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => finish(new Error("Không đọc được tệp. Hãy thử ảnh hoặc video khác.")),
        15_000,
      );
      const finish = (error?: Error) => {
        window.clearTimeout(timer);
        media.onload = null;
        media.onloadedmetadata = null;
        media.onerror = null;
        if (error) reject(error);
        else resolve();
      };
      media.onerror = () =>
        finish(new Error("Tệp bị lỗi hoặc trình duyệt không hỗ trợ định dạng này."));
      if (media instanceof HTMLImageElement) {
        media.onload = () =>
          finish(
            media.naturalWidth * media.naturalHeight > 40_000_000
              ? new Error("Ảnh vượt quá 40 megapixel. Hãy giảm kích thước ảnh.")
              : undefined,
          );
      } else {
        media.preload = "metadata";
        media.onloadedmetadata = () =>
          finish(
            !media.videoWidth || !Number.isFinite(media.duration) || media.duration <= 0
              ? new Error("Video không có hình ảnh hoặc thời lượng hợp lệ.")
              : undefined,
          );
      }
      media.src = url;
    });
  } finally {
    media.removeAttribute("src");
    if (media instanceof HTMLVideoElement) media.load();
    URL.revokeObjectURL(url);
  }
  return { id: uuid(), name: file.name, kind, blob: file };
}
