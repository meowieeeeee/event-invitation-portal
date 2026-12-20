import { useEffect, useRef, useState } from "react";
import { Check, Download, FileSpreadsheet, LogOut, Search, Settings2, Upload, Users, X } from "lucide-react";
import { ErrorMessage } from "../ui";
import { ImagePreview } from "../ImagePreview";
import { useActivate } from "../context";
import { CONCEPTS } from "../concepts";
import { PortalLayout } from "./layout";
import { DEMO_ADMIN_PIN, isAdminSession, loginAdmin, logoutAdmin } from "./session";
import { formatTime, useDashboard, useEmployeeImages } from "./hooks";
import { importEmployees } from "./storage";
import { downloadLegacyArchive } from "../legacy-migration";
import { downloadEmployeeTemplate, exportEmployeeReport, readEmployeesExcel } from "./excel";
import { GENERATION_LIMIT, type Employee, type GenerationAttempt, type ImportRow } from "./types";

const attendance = (value: Employee["rsvp"]) => value === "yes" ? "Đã xác nhận" : value === "no" ? "Không tham dự" : "Chưa phản hồi";
const searchable = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLocaleLowerCase("vi");

export default function Admin() {
  const [authenticated, setAuthenticated] = useState(isAdminSession);
  const [pin, setPIN] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { document.title = "Quản trị nhân viên · Thiệp Studio"; }, []);
  if (!authenticated) return <PortalLayout>
    <div className="portal-entry">
      <div className="entry-emblem"><Users size={30} strokeWidth={1.6} /></div>
      <h1>Quản trị sự kiện</h1>
      <p>Nhập mã quản trị để import danh sách và theo dõi tham dự.</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        try { loginAdmin(pin); setAuthenticated(true); setError(""); }
        catch (e) { setError(e instanceof Error ? e.message : "Chưa đăng nhập được."); }
      }}>
        <label className="stacked-field">Mã quản trị<input type="password" inputMode="numeric" autoComplete="current-password" maxLength={6} value={pin} onChange={(event) => { setPIN(event.target.value); setError(""); }} placeholder="Nhập mã PIN" required /></label>
        <ErrorMessage>{error}</ErrorMessage>
        <button className="primary-button full" type="submit">Đăng nhập</button>
      </form>
      <p className="portal-entry-note">Mã PIN demo: <strong>{DEMO_ADMIN_PIN}</strong></p>
    </div>
  </PortalLayout>;
  return <AdminDashboard onLogout={() => { logoutAdmin(); setAuthenticated(false); setPIN(""); }} />;
}

function AdminDashboard({ onLogout }: { onLogout: () => void }) {
  const { data, error: loadError } = useDashboard();
  const { openConfig } = useActivate();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState<ImportRow[]>();
  const [filename, setFilename] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [detail, setDetail] = useState<string>();
  const pendingAction = useRef(false);
  const employees = data?.employees ?? [];
  const codes = new Set(employees.map((employee) => employee.code));
  const valid = preview?.filter((row) => !row.error && !codes.has(row.code)) ?? [];
  const invalid = preview?.filter((row) => row.error).length ?? 0;
  const skipped = preview?.filter((row) => !row.error && codes.has(row.code)).length ?? 0;
  const confirmed = employees.filter((employee) => employee.rsvp === "yes").length;
  const active = employees.filter((employee) => employee.generated > 0).length;
  const exhausted = employees.filter((employee) => employee.generated >= GENERATION_LIMIT).length;
  const visible = employees.filter((employee) => {
    const matches = searchable(`${employee.code} ${employee.name}`).includes(searchable(query.trim()));
    return matches && (filter === "all" || (filter === "new" && employee.generated === 0) || (filter === "created" && employee.generated > 0) || (filter === "yes" && employee.rsvp === "yes") || (filter === "pending" && employee.rsvp === "pending") || (filter === "no" && employee.rsvp === "no") || (filter === "exhausted" && employee.generated >= GENERATION_LIMIT));
  });
  const pageCount = Math.max(1, Math.ceil(visible.length / 50));
  const currentPage = Math.min(page, pageCount - 1);
  const pageEmployees = visible.slice(currentPage * 50, (currentPage + 1) * 50);
  const failures = new Map<string, number>();
  for (const attempt of data?.attempts ?? []) if (attempt.status === "failed") failures.set(attempt.employeeId, (failures.get(attempt.employeeId) ?? 0) + 1);
  async function action(work: () => Promise<unknown>) {
    if (pendingAction.current) return;
    pendingAction.current = true;
    setBusy(true); setError("");
    try { await work(); }
    catch (e) { setError(e instanceof Error ? e.message : "Thao tác chưa thành công. Hãy thử lại."); }
    finally { pendingAction.current = false; setBusy(false); }
  }
  async function choose(file?: File) {
    if (!file) return;
    await action(async () => {
      setPreview(undefined); setStatus(""); setFilename(file.name);
      setPreview(await readEmployeesExcel(file));
    });
  }
  return <PortalLayout>
    <div className="portal-page-heading"><div><h1>Danh sách nhân viên</h1><p>Import danh sách, theo dõi lượt tạo ảnh và phản hồi tham dự.</p></div>
      <div className="portal-page-actions">
      <button type="button" className="portal-plain-button" onClick={openConfig}><Settings2 size={17} />Cấu hình</button>
      <button type="button" className="portal-plain-button" onClick={onLogout}><LogOut size={17} />Đăng xuất</button>
      <button className="primary-button" disabled={busy || !data || !employees.length} onClick={() => void action(() => exportEmployeeReport(data!))}><Download size={17} />Xuất báo cáo</button>
      </div>
    </div>
    <div className="admin-stats" aria-label="Thống kê nhân viên">
      <div><span>Nhân viên</span><strong>{employees.length}</strong></div>
      <div><span>Đã tạo ảnh</span><strong>{active}</strong></div>
      <div className="stat-confirmed"><span>Xác nhận tham dự</span><strong>{confirmed}</strong></div>
      <div><span>Đã dùng đủ 5 lượt</span><strong>{exhausted}</strong></div>
    </div>
    <section className="admin-import" aria-labelledby="import-title">
      <div className="admin-import-copy"><FileSpreadsheet size={28} strokeWidth={1.5} /><div><h2 id="import-title">Import từ Excel</h2><p>Hai cột <code>ma_nhan_vien</code> và <code>ho_ten</code>. Giữ mã ở định dạng Text để bảo toàn số 0 đầu.</p><p>Mã đã có được bỏ qua, giữ nguyên lượt tạo và phản hồi.</p></div></div>
      <div className="admin-import-actions"><button className="text-button" disabled={busy} onClick={() => void action(downloadEmployeeTemplate)}><Download size={16} />Tải file mẫu .xlsx</button>
      <label className={`import-file-button ${busy ? "is-disabled" : ""}`}><Upload size={18} />{busy ? "Đang xử lý…" : "Chọn file Excel"}<input aria-label="Danh sách Excel" type="file" accept=".xlsx" disabled={busy || !data} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void choose(file); }} /></label></div>
    </section>
    {!!data?.legacyArchives && <p className="portal-notice">Có {data.legacyArchives} mục dữ liệu cũ trùng với dữ liệu trên máy chủ. <button className="text-button" disabled={busy} onClick={() => void action(downloadLegacyArchive)}>Tải bản sao dữ liệu cũ</button></p>}
    <ErrorMessage>{error || loadError}</ErrorMessage>
    {status && <p className="portal-success" role="status"><Check size={18} />{status}</p>}
    {preview && <section className="import-preview" aria-label="Xem trước danh sách import">
      <div className="portal-section-heading"><div><h2>{filename}</h2><p>{valid.length} mới · {skipped} đã có · {invalid} dòng lỗi</p></div><button className="portal-plain-button" disabled={busy} onClick={() => setPreview(undefined)}>Hủy import</button></div>
      <div className="portal-table-scroll"><table><thead><tr><th>Dòng</th><th>Mã nhân viên</th><th>Họ tên</th><th>Kết quả kiểm tra</th></tr></thead><tbody>{preview.slice(0, 50).map((row) => <tr key={row.row}><td>{row.row}</td><td>{row.code || "—"}</td><td>{row.name || "—"}</td><td className={row.error ? "cell-error" : ""}>{row.error ?? (codes.has(row.code) ? "Đã có · Bỏ qua" : "Hợp lệ")}</td></tr>)}</tbody></table></div>
      {preview.length > 50 && <p className="portal-muted">Hiển thị 50/{preview.length} dòng; toàn bộ dòng hợp lệ sẽ được import.</p>}
      <button className="primary-button" disabled={busy || !valid.length} onClick={() => void action(async () => {
        const result = await importEmployees(preview, filename);
        setPreview(undefined);
        setStatus(`Đã import ${result.inserted} nhân viên. Bỏ qua ${result.skipped} mã đã có và ${result.invalid} dòng lỗi.`);
      })}>Import {valid.length} nhân viên</button>
    </section>}
    <section className="admin-directory" aria-labelledby="directory-title">
      <div className="portal-section-heading"><h2 id="directory-title">Nhân viên của sự kiện</h2><span className="portal-muted">{visible.length}/{employees.length} nhân viên</span></div>
      <div className="portal-directory-toolbar"><label className="portal-search"><Search size={18} /><input type="search" aria-label="Tìm nhân viên" placeholder="Tìm tên hoặc mã nhân viên" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} /></label>
        <select aria-label="Lọc nhân viên" value={filter} onChange={(event) => { setFilter(event.target.value); setPage(0); }}><option value="all">Tất cả nhân viên</option><option value="new">Chưa tạo ảnh</option><option value="created">Đã tạo ảnh</option><option value="yes">Đã xác nhận tham dự</option><option value="pending">Chưa phản hồi</option><option value="no">Không tham dự</option><option value="exhausted">Đã dùng đủ 5 lượt</option></select>
      </div>
      {!data ? <p className="portal-empty" role="status">Đang mở danh sách…</p> : !employees.length ? <div className="portal-empty"><Users size={32} strokeWidth={1.4} /><h3>Danh sách đang trống</h3><p>Tải file mẫu, điền nhân viên và import để bắt đầu.</p></div> : !visible.length ? <div className="portal-empty"><p>Không có nhân viên phù hợp.</p><button className="text-button" onClick={() => { setQuery(""); setFilter("all"); }}>Xóa bộ lọc</button></div> :
        <div className="portal-table-scroll"><table className="employee-directory-table"><thead><tr><th>Nhân viên</th><th>Tạo thành công</th><th>Đang tạo</th><th>Lượt lỗi</th><th>Tham dự</th><th>Phản hồi lúc</th><th></th></tr></thead><tbody>{pageEmployees.map((employee) => <tr key={employee.id} data-employee-code={employee.code}><td><strong>{employee.name}</strong><span className="employee-code">{employee.code}</span></td><td><span className="employee-count">{employee.generated}/5</span><div className="employee-progress" aria-hidden="true"><span style={{ width: `${employee.generated / GENERATION_LIMIT * 100}%` }} /></div></td><td>{employee.pending}</td><td>{failures.get(employee.id) ?? 0}</td><td><span className={`rsvp-badge rsvp-${employee.rsvp}`}>{attendance(employee.rsvp)}</span></td><td>{formatTime(employee.respondedAt)}</td><td><button className="text-button" onClick={() => setDetail(employee.id)} aria-label={`Xem lịch sử ${employee.name}`}>Xem lịch sử</button></td></tr>)}</tbody></table></div>}
      {pageCount > 1 && <nav className="directory-pagination" aria-label="Phân trang nhân viên"><span>Trang {currentPage + 1}/{pageCount} · 50 nhân viên mỗi trang</span><div><button className="file-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Trang trước</button><button className="file-button" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>Trang sau</button></div></nav>}
    </section>
    {!!data?.imports.length && <details className="admin-import-history" open><summary>Lịch sử import ({data.imports.length})</summary><div className="portal-table-scroll"><table><thead><tr><th scope="col">Thời gian</th><th scope="col">Tên file</th><th scope="col">Đã thêm</th><th scope="col">Bỏ qua</th><th scope="col">Dòng lỗi</th></tr></thead><tbody>{data.imports.map((item) => <tr key={item.id}><td>{formatTime(item.createdAt)}</td><td>{item.filename}</td><td>{item.inserted}</td><td>{item.skipped}</td><td>{item.invalid}</td></tr>)}</tbody></table></div></details>}
    {detail && data && <EmployeeDetails employee={employees.find((employee) => employee.id === detail)!} attempts={data.attempts.filter((attempt) => attempt.employeeId === detail)} onClose={() => setDetail(undefined)} />}
  </PortalLayout>;
}

function EmployeeDetails({ employee, attempts, onClose }: { employee: Employee; attempts: GenerationAttempt[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { ai } = useActivate();
  const revision = `${employee.updatedAt}|${attempts.map((attempt) => `${attempt.id}:${attempt.status}`).join(",")}|${ai.backgroundRevision ?? ""}`;
  const { images, error } = useEmployeeImages(employee.id, revision);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="campaign-dialog employee-details-dialog" aria-label={`Lịch sử ${employee.name}`} onCancel={onClose} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-heading"><div><h2>{employee.name}</h2><p className="portal-muted">{employee.code} · {employee.generated}/5 ảnh · {attendance(employee.rsvp)}</p></div><button type="button" className="icon-button" aria-label="Đóng lịch sử" onClick={onClose}><X size={20} /></button></div>
    <ErrorMessage>{error}</ErrorMessage>
    {!attempts.length ? <p className="portal-empty">Nhân viên chưa tạo ảnh.</p> : <ol className="attempt-history">{[...attempts].sort((a, b) => b.createdAt - a.createdAt).map((attempt) => <li key={attempt.id}><strong>{attempt.status === "succeeded" ? "Tạo thành công" : attempt.status === "pending" ? "Đang tạo ảnh" : "Tạo chưa thành công · Không trừ lượt"}</strong><span>{formatTime(attempt.createdAt)}</span>{attempt.error && <p>{attempt.error}</p>}</li>)}</ol>}
    {!!images.length && <div className="admin-image-history">{images.map((image, index) => <figure key={image.id}><ImagePreview blob={image.preview} alt={`Ảnh ${index + 1} của ${employee.name}`} /><figcaption>Ảnh {index + 1} · {CONCEPTS[image.selection?.concept ?? "business"].label}{employee.selectedId === image.id ? " · Đang chọn" : ""}</figcaption></figure>)}</div>}
  </dialog>;
}
