import { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { ImageBlob } from "../activate/ui";
import type { Employee, EmployeeInvitation } from "../activate/employees/types";
import { portal } from "./api";

type GalleryProps = { employee: Employee; choosing: boolean; onChoose: (image: EmployeeInvitation) => void };

/** Horizontal strip of every generated card; tapping a thumbnail makes it the invitation in use. */
export function RecipientGallery({ employee, choosing, onChoose }: GalleryProps) {
  const [images, setImages] = useState<EmployeeInvitation[]>(), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const strip = useRef<HTMLUListElement>(null);
  useEffect(() => {
    let mounted = true; setError("");
    void portal.images(employee.id).then(images => { if (mounted) setImages(images.filter(image => image.preview)); })
      .catch(error => { if (mounted) setError(error instanceof Error ? error.message : "Chưa tải được bộ ảnh."); });
    return () => { mounted = false; };
  }, [employee.id, employee.generated, employee.selectedId, retry]);
  // Keep the card in use visible when the strip overflows.
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>("[aria-pressed='true']")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [images, employee.selectedId]);
  return <section className="recipient-gallery" aria-labelledby="recipient-gallery-title">
    <h2 id="recipient-gallery-title">Ảnh đã tạo{images ? ` (${images.length})` : ""}<span> · Chạm để chọn</span></h2>
    {!images && !error && <p role="status">Đang tải bộ ảnh…</p>}
    {error && <p role="alert">{error} <button type="button" className="recipient-gallery-retry" onClick={() => setRetry(value => value + 1)}>Thử lại</button></p>}
    {!!images?.length && <ul ref={strip} className="recipient-strip">{images.map((image, index) => {
      const selected = image.id === employee.selectedId;
      return <li key={image.id}>
        <button type="button" className={`recipient-thumb ${selected ? "is-selected" : ""}`} aria-label={`Chọn ảnh ${index + 1}`} aria-pressed={selected}
          disabled={choosing && !selected} onClick={() => { if (!selected && !choosing) onChoose(image); }}>
          <ImageBlob blob={image.preview} alt="" />
          <span className="recipient-thumb-label">{selected ? <><Check size={12} aria-hidden="true" />Đang chọn</> : `Ảnh ${index + 1}`}</span>
          {choosing && !selected && <LoaderCircle className="spin recipient-thumb-busy" size={18} aria-hidden="true" />}
        </button>
      </li>;
    })}</ul>}
  </section>;
}
