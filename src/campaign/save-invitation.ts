import { download } from "../activate/images";

/** Phones (touch) that can share image files: iOS/Android show "Lưu hình ảnh" in the share sheet,
 * which saves straight to Photos. Desktop keeps the normal file download. Needs HTTPS. */
export function canSaveToPhotos(): boolean {
  if (typeof navigator === "undefined" || !navigator.canShare || !window.matchMedia("(pointer: coarse)").matches) return false;
  try { return navigator.canShare({ files: [new File([""], "thu-moi.png", { type: "image/png" })] }); }
  catch { return false; }
}

export type SaveResult = "shared" | "downloaded" | "cancelled";
/** Call directly from the click handler (no await before it): iOS requires a fresh user gesture for share(). */
export async function saveInvitation(blob: Blob, filename: string): Promise<SaveResult> {
  if (canSaveToPhotos()) {
    const file = new File([blob], filename, { type: blob.type || "image/png" });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return "shared"; }
      catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return "cancelled"; // Guest closed the sheet.
        // NotAllowedError etc.: fall through to a regular download.
      }
    }
  }
  download(blob, filename);
  return "downloaded";
}
