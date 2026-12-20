import { useEffect, useRef, useState } from "react";
import { Settings2, Upload, X } from "lucide-react";
import { useObjectURL } from "./context";
import { saveLedBackground } from "./db";
import { validateLedMedia } from "./led-background-media";
import type { LedBackgroundMedia } from "./types";

export function LedBackgroundConfig({ background, loaded }: {
  background?: LedBackgroundMedia;
  loaded: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [draft, setDraft] = useState<LedBackgroundMedia>();
  const dialog = useRef<HTMLDialogElement>(null);
  const busyRef = useRef(false);
  const selected = draft ?? background;
  const preview = useObjectURL(open ? selected?.blob : undefined);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  async function choose(file: File) {
    if (busyRef.current || !loaded) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      setDraft(await validateLedMedia(file));
      setStatus("Đã chọn nền. Bấm Áp dụng để đổi nền trên các tab LED.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không đọc được tệp.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function apply(reset = false) {
    if (busyRef.current || !loaded) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (reset || draft) await saveLedBackground(reset ? undefined : draft);
      setDraft(undefined);
      if (reset) setStatus("Đã khôi phục nền mặc định trên các tab LED.");
      else setOpen(false);
    } catch (e) {
      setError(e instanceof DOMException && e.name === "QuotaExceededError"
        ? "Trình duyệt không đủ dung lượng. Hãy chọn tệp nhỏ hơn."
        : e instanceof Error ? e.message : "Chưa lưu được nền LED. Hãy thử lại.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="led-config-button" onClick={() => {
        setDraft(undefined);
        setError("");
        setStatus("");
        setOpen(true);
      }}>
        <Settings2 size={18} aria-hidden="true" /> Cấu hình nền
      </button>
      <dialog ref={dialog} className="campaign-dialog led-config-dialog" aria-labelledby="led-config-title"
        onCancel={(e) => { if (busy) e.preventDefault(); else setOpen(false); }}
        onClick={(e) => { if (e.target === e.currentTarget && !busy) setOpen(false); }}>
        <div className="dialog-heading">
          <h2 id="led-config-title">Nền màn hình LED</h2>
          <button type="button" className="icon-button" aria-label="Đóng cấu hình nền" disabled={busy} onClick={() => setOpen(false)}><X size={20} /></button>
        </div>
        <p className="field-help">Chọn ảnh hoặc video, sau đó bấm Áp dụng để đổi nền ngay trên các màn LED cùng máy chủ sự kiện. Nền được giữ khi tải lại trang.</p>
        <div className="led-media-upload"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file) void choose(file); }}>
          <Upload size={26} aria-hidden="true" />
          <strong>{busy ? "Đang xử lý nền…" : "Chọn hoặc kéo thả ảnh / video"}</strong>
          <span>JPG, PNG, WebP ≤ 20 MB · MP4, WebM ≤ 200 MB</span>
          <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" aria-label="Ảnh hoặc video nền LED" disabled={busy || !loaded}
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void choose(file); }} />
        </div>
        <p className="led-media-name">{selected ? selected.name : "Đang dùng nền mặc định"}</p>
        {preview && (selected?.kind === "video"
          ? <video className="led-media-preview" src={preview} muted controls playsInline preload="metadata" aria-label="Xem trước video nền" />
          : <img className="led-media-preview" src={preview} alt="Xem trước ảnh nền LED" />)}
        <p className="field-help">Nền phủ kín màn hình và có thể cắt bớt mép. Video tự phát và lặp; âm thanh có thể cần bật trên màn hình LED.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <p className="field-help" role="status">{status}</p>
        <div className="led-config-actions">
          <button type="button" className="file-button" disabled={busy || !loaded || (!background && !draft)} onClick={() => void apply(true)}>Khôi phục nền mặc định</button>
          <button type="button" className="primary-button" disabled={busy || !loaded} onClick={() => void apply()}>Áp dụng</button>
        </div>
      </dialog>
    </>
  );
}
