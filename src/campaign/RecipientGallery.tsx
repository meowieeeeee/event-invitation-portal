import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { ImagePreview } from "../activate/ImagePreview";
import { download } from "../activate/images";
import type { Employee, EmployeeInvitation } from "../activate/employees/types";
import { portal } from "./api";

export function RecipientGallery({ employee, choosing, onChoose }: { employee: Employee; choosing: boolean; onChoose: (image: EmployeeInvitation) => void }) {
  const [images, setImages] = useState<EmployeeInvitation[]>(), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  useEffect(() => {
    let mounted = true; setError("");
    void portal.images(employee.id).then(images => { if (mounted) setImages(images.filter(image => image.preview)); })
      .catch(error => { if (mounted) setError(error instanceof Error ? error.message : "Chưa tải được bộ ảnh."); });
    return () => { mounted = false; };
  }, [employee.id, employee.generated, employee.selectedId, retry]);
  return <section className="recipient-gallery" aria-labelledby="recipient-gallery-title">
    <h2 id="recipient-gallery-title">Ảnh bạn đã tạo{images ? ` (${images.length})` : ""}</h2>
    <p>Chọn thư mời muốn sử dụng hoặc tải từng ảnh về máy.</p>
    {!images && !error && <p role="status">Đang tải bộ ảnh…</p>}
    {error && <div role="alert"><p>{error}</p><button className="campaign-secondary" onClick={() => setRetry(value => value + 1)}>Thử tải lại</button></div>}
    {images?.length === 0 && <p>Bạn chưa có ảnh đã tạo.</p>}
    <div className="recipient-gallery-grid">{images?.map((image, index) => {
      const selected = image.id === employee.selectedId;
      return <article key={image.id} className={selected ? "is-selected" : ""} aria-label={`Ảnh ${index + 1}`}>
        <ImagePreview blob={image.preview} alt={`Ảnh ${index + 1} · ${image.name}`} />
        <div className="recipient-gallery-info"><h3>Ảnh {index + 1}</h3>
          <button className="campaign-secondary" aria-label={`Chọn ảnh ${index + 1}`} aria-pressed={selected} disabled={choosing || selected} onClick={() => onChoose(image)}>{selected ? "Đang sử dụng" : choosing ? "Đang cập nhật…" : "Chọn ảnh này"}</button>
          <button className="campaign-secondary" aria-label={`Tải ảnh ${index + 1}`} onClick={() => download(image.issued?.card ?? image.preview!, `thu-moi-${employee.code}-${index + 1}.png`)}><Download size={16} />Tải ảnh</button>
        </div>
      </article>;
    })}</div>
  </section>;
}
