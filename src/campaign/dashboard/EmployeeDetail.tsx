import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { portal } from "../api";
import { GUEST_TYPES } from "../guest-type";
import { LOCATIONS } from "../locations";
import { SavedImagePreview } from "../../activate/ImagePreview";
import type { Employee } from "../../activate/employees/types";
import type { InvitationThumbnail } from "../saved-card";
import { errorText, formatTime } from "./format";
import { LimitStepper } from "./LimitStepper";

type EmployeeDetailProps = { employee: Employee; defaultLimit: number; onLimit: (limit: number | null) => void; onClose: () => void };
export function EmployeeDetail({ employee, defaultLimit, onLimit, onClose }: EmployeeDetailProps) {
  const limit = employee.limit ?? defaultLimit, custom = employee.generationLimit !== undefined;
  const dialog = useRef<HTMLDialogElement>(null);
  const [images, setImages] = useState<InvitationThumbnail[]>(), [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current!; element.showModal(); let mounted = true;
    void portal.thumbnails(employee.id).then(value => { if (mounted) setImages(value); }).catch(error => { if (mounted) setError(errorText(error)); });
    return () => { mounted = false; element.close(); };
  }, [employee.id]);
  return <dialog ref={dialog} className="dashboard-detail" aria-labelledby="employee-detail-heading" onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose(); } }}>
    <div className="dashboard-detail-heading"><div><h2 id="employee-detail-heading">{employee.registeredName || employee.name}</h2><p>{employee.code}</p></div><button type="button" className="dashboard-icon" aria-label="Đóng chi tiết" onClick={onClose}><X size={20} /></button></div>
    <dl className="dashboard-detail-facts">
      <div><dt>Thư mời</dt><dd>{employee.receivedAt ? `Đã nhận lúc ${formatTime(employee.receivedAt)}` : "Chưa nhận"}</dd></div>
      <div><dt>Địa điểm</dt><dd>{employee.location ? LOCATIONS[employee.location].label : "Chưa có"}</dd></div>
      <div><dt>Đại lý</dt><dd>{employee.agencyName || "—"}{employee.agencyCode && <small>{employee.agencyCode}</small>}</dd></div>
      {employee.guestType && <div><dt>Loại khách</dt><dd>{GUEST_TYPES[employee.guestType].label}</dd></div>}
      <div><dt>Ảnh đã tạo</dt><dd>{employee.generated}/{limit}</dd></div>
    </dl>
    <div className="dashboard-limit dashboard-limit-detail">
      <span id="employee-limit-label">Số ảnh tối đa của nhân viên này<small>{custom ? `Giới hạn riêng, mức mặc định là ${defaultLimit}` : "Đang theo mức mặc định"}</small></span>
      <LimitStepper labelledBy="employee-limit-label" value={limit} min={0} onChange={onLimit} />
      {custom && <button type="button" className="dashboard-text" onClick={() => onLimit(null)}>Dùng mặc định</button>}
    </div>
    {limit < employee.generated && <p className="dashboard-limit-note">Nhân viên đã tạo {employee.generated} ảnh, nhiều hơn giới hạn mới. Ảnh đã có được giữ nguyên; chỉ không tạo thêm.</p>}
    {error && <p className="dashboard-error" role="alert">{error}</p>}{!images && !error && <p role="status">Đang mở bộ ảnh…</p>}
    {images && !images.length && <p>Nhân viên chưa tạo ảnh.</p>}
    <div className="dashboard-image-history">{images?.map(image => <article key={image.id}><SavedImagePreview thumbnail={image.thumbnail} full={image.full} alt={`Thư mời ${image.name}`} /><span>{image.id === employee.selectedId ? "Thư mời đang dùng" : "Ảnh đã tạo"}</span></article>)}</div>
  </dialog>;
}
