import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CampaignNotice } from "./CampaignNotice";
import { Download, FileSpreadsheet, LogOut, Minus, Plus, Search, Upload, X } from "lucide-react";
import { portal } from "./api";
import { CAMPAIGN_ASSETS, LOCATIONS } from "./locations";
import { downloadEmployeeTemplate, exportEmployeeReport, readEmployeesExcel } from "../activate/employees/excel";
import { ImagePreview } from "../activate/ImagePreview";
import { QueueStatusPanel } from "./QueueStatusPanel";
import { GENERATION_LIMIT, MAX_GENERATION_LIMIT, type DashboardSnapshot, type Employee, type EmployeeInvitation, type ImportRow } from "../activate/employees/types";
import "./campaign.css";

const readable = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLocaleLowerCase("vi");
const time = (value?: number) => value ? new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(value) : "—";
const errorText = (error: unknown) => error instanceof Error ? error.message : "Chưa hoàn tất thao tác. Hãy thử lại.";

export default function Dashboard() {
  const [authenticated, setAuthenticated] = useState(false), [checking, setChecking] = useState(true);
  const [username, setUsername] = useState(""), [password, setPassword] = useState(""), [signing, setSigning] = useState(false);
  const [error, setError] = useState(""); const loggingIn = useRef(false);
  useEffect(() => {
    document.title = "Quản lý thư mời · Manulife 2027";
    let active = true;
    void portal.session().then(session => { if (active) setAuthenticated(session.admin); })
      .catch(error => { if (active) setError(errorText(error)); }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, []);
  if (checking) return <main className="dashboard-login"><p role="status">Đang kiểm tra đăng nhập…</p></main>;
  if (authenticated) return <DashboardContent onLogout={async () => { await portal.logout("admin"); setAuthenticated(false); setPassword(""); }} />;
  return <main className="dashboard-login"><section className="dashboard-login-panel">
    <Link to="/" aria-label="Trang nhận thư mời"><img src={CAMPAIGN_ASSETS.logo} alt="Manulife" /></Link>
    <h1>Quản trị sự kiện</h1><p>Đăng nhập để quản lý danh sách và thư mời.</p>
    <form onSubmit={event => {
      event.preventDefault(); if (loggingIn.current) return; loggingIn.current = true; setSigning(true); setError("");
      void portal.login("admin", username, password).then(() => { setAuthenticated(true); setPassword(""); })
        .catch(error => setError(errorText(error))).finally(() => { loggingIn.current = false; setSigning(false); });
    }}>
      <label>Tài khoản<input name="username" autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required maxLength={160} disabled={signing} /></label>
      <label>Mật khẩu<input name="password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required maxLength={128} disabled={signing} /></label>
      {error && <CampaignNotice notice={{ tone: "error", text: error }} />}
      <button className="dashboard-primary" disabled={signing}>{signing ? "Đang đăng nhập…" : "Đăng nhập"}</button>
    </form><Link className="dashboard-back" to="/">Về trang nhận thư mời</Link>
  </section></main>;
}

function DashboardContent({ onLogout }: { onLogout: () => Promise<void> }) {
  const [data, setData] = useState<DashboardSnapshot>(), [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState(""), [location, setLocation] = useState("all"), [status, setStatus] = useState("all"), [page, setPage] = useState(0);
  const [preview, setPreview] = useState<ImportRow[]>(), [filename, setFilename] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [detailId, setDetailId] = useState<string>();
  const working = useRef(false), epoch = useRef(0), alive = useRef(true);
  async function refresh() {
    const version = ++epoch.current;
    try { const value = await portal.dashboard(); if (alive.current && version === epoch.current) { setData(value); setLoadError(""); } }
    catch (error) { if (alive.current && version === epoch.current) setLoadError(errorText(error)); }
  }
  useEffect(() => {
    alive.current = true; void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 5000);
    const wake = () => void refresh(); window.addEventListener("focus", wake);
    return () => { alive.current = false; window.clearInterval(timer); window.removeEventListener("focus", wake); };
  }, []);
  async function action(work: () => Promise<unknown>) {
    if (working.current) return; working.current = true; setBusy(true); setError("");
    try { await work(); } catch (error) { setError(errorText(error)); }
    finally { working.current = false; setBusy(false); }
  }
  // Optimistic: update the number on screen, then save; reload from the server on failure.
  // Saves run one after another so fast clicks reach the server in order.
  const saving = useRef(Promise.resolve());
  function saveLimit(patch: (value: DashboardSnapshot) => DashboardSnapshot, save: () => Promise<unknown>) {
    epoch.current++; setData(value => value && patch(value)); setError("");
    saving.current = saving.current.then(async () => { await save(); }).catch(error => { if (alive.current) setError(errorText(error)); }).finally(() => { void refresh(); });
  }
  const defaultLimit = data?.generationLimit ?? GENERATION_LIMIT;
  const changeDefault = (limit: number) => void saveLimit(value => ({ ...value, generationLimit: limit, employees: value.employees.map(person => person.generationLimit === undefined ? { ...person, limit } : person) }), () => portal.setDefaultLimit(limit));
  const changeEmployee = (person: Employee, limit: number | null) => void saveLimit(value => ({ ...value, employees: value.employees.map(item => item.id !== person.id ? item : { ...item, generationLimit: limit ?? undefined, limit: limit ?? value.generationLimit }) }), () => portal.setEmployeeLimit(person.id, limit));
  const employees = data?.employees ?? [], existing = new Map(employees.map(person => [person.code, person]));
  const detail = employees.find(person => person.id === detailId);
  // An existing code is still sent when the file fills profile fields it lacks (agency, location).
  const fills = (row: ImportRow) => { const person = existing.get(row.code); return !!person && ((!person.agencyName && !!row.agencyName) || (!person.agencyCode && !!row.agencyCode) || (!person.location && !!row.location)); };
  const valid = preview?.filter(row => !row.error && (!existing.has(row.code) || fills(row))) ?? [];
  const visible = employees.filter(person => {
    const matches = readable(`${person.name} ${person.code} ${person.registeredName ?? ""} ${person.agencyName ?? ""}`).includes(readable(query.trim()));
    return matches && (status === "all" || (status === "new" && !person.generated) || (status === "generated" && !!person.generated) || (status === "received" && !!person.receivedAt) || (status === "unreceived" && !person.receivedAt));
  });
  const pages = Math.max(1, Math.ceil(visible.length / 50)), currentPage = Math.min(page, pages - 1);
  return <div className="event-dashboard">
    <header className="dashboard-header"><Link to="/" aria-label="Trang nhận thư mời"><img src={CAMPAIGN_ASSETS.logo} alt="Manulife" /></Link><nav><Link to="/">Trang nhận thư mời</Link><button disabled={busy} onClick={() => void action(onLogout)}><LogOut size={17} />Đăng xuất</button></nav></header>
    <main className="dashboard-main"><div className="dashboard-heading"><div><h1>Quản lý thư mời</h1><p>Phát động kinh doanh 2027 · Đà Lạt & Hạ Long</p></div><button className="dashboard-outline" disabled={!data || busy} onClick={() => void action(() => exportEmployeeReport(data!))}><Download size={17} />Xuất báo cáo</button></div>
      <section className="dashboard-metrics" aria-label="Thống kê thư mời">
        <article><span>Trong danh sách</span><strong>{employees.length}</strong></article>
        <article><span>Đã tạo ảnh</span><strong>{employees.filter(person => person.generated > 0).length}</strong></article>
        <article><span>Đã nhận thư mời</span><strong>{employees.filter(person => person.receivedAt).length}</strong></article>
        <article><span>Chưa nhận thư mời</span><strong>{employees.filter(person => !person.receivedAt).length}</strong></article>
      </section>
      <QueueStatusPanel />
      <section className="dashboard-import"><div><FileSpreadsheet size={30} /><div><h2>Import danh sách nhân viên</h2><p>Cột bắt buộc: mã nhân viên, họ tên. Thêm tên đại lý, mã đại lý, địa điểm (Đà Lạt / Hạ Long) để khóa sẵn trên form nhận thư mời.</p><p>Giữ nguyên thông tin, ảnh và lượt tạo của mã đã có.</p></div></div><div className="dashboard-import-actions"><button className="dashboard-text" disabled={busy} onClick={() => void action(downloadEmployeeTemplate)}><Download size={16} />Tải file mẫu<span className="dashboard-hide-mobile"> (5 người)</span></button><label className={`dashboard-primary dashboard-file ${busy ? "is-disabled" : ""}`}><Upload size={17} />Chọn file Excel<input type="file" aria-label="Chọn file Excel" accept=".xlsx" disabled={busy || !data} onChange={event => {
        const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
        void action(async () => { setPreview(undefined); setNotice(""); setFilename(file.name); setPreview(await readEmployeesExcel(file)); });
      }} /></label></div></section>
      {(error || loadError) && <p className="dashboard-error" role="alert">{error || loadError}</p>}
      {notice && <p className="dashboard-notice" role="status">{notice}</p>}
      {preview && <section className="dashboard-paper dashboard-import-preview"><div className="dashboard-paper-heading"><div><h2>Xem trước danh sách</h2><p>{filename} · {valid.length} hồ sơ có thể import · {preview.filter(row => !!row.error).length} dòng lỗi · {preview.filter(row => !row.error && existing.has(row.code)).length} mã đã có</p></div><button className="dashboard-icon" aria-label="Đóng xem trước" disabled={busy} onClick={() => setPreview(undefined)}><X size={20} /></button></div><div className="dashboard-table-scroll"><table><thead><tr><th>Mã nhân viên</th><th>Họ tên</th><th>Đại lý</th><th>Địa điểm</th><th>Kiểm tra</th></tr></thead><tbody>{preview.slice(0, 50).map(row => <tr key={row.row}><td>{row.code || "—"}</td><td>{row.name || "—"}</td><td>{row.agencyName || "—"}{row.agencyCode && <small>{row.agencyCode}</small>}</td><td>{row.location ? LOCATIONS[row.location].label : "—"}</td><td className={row.error ? "dashboard-invalid" : ""}>{row.error || (existing.has(row.code) ? (fills(row) ? "Đã có, bổ sung thông tin" : "Đã có, bỏ qua") : "Sẵn sàng")}</td></tr>)}</tbody></table></div><div className="dashboard-preview-footer">{preview.length > 50 && <p>Đang xem 50/{preview.length} dòng. Khi import, hệ thống xử lý toàn bộ file.</p>}<button className="dashboard-primary" disabled={busy || !valid.length} onClick={() => void action(async () => {
        const result = await portal.import(preview, filename); await refresh(); setPreview(undefined);
        setNotice(`Đã import ${result.inserted} nhân viên, bổ sung thông tin cho ${result.updatedLocations ?? 0} mã đã có. Bỏ qua ${result.skipped} mã đã có và ${result.invalid} dòng lỗi.`);
      })}>{busy ? "Đang import…" : `Import ${valid.length} nhân viên`}</button></div></section>}
      <section className="dashboard-paper dashboard-directory"><div className="dashboard-paper-heading"><div><h2>Danh sách nhân viên</h2><p>{visible.length}/{employees.length} nhân viên</p></div>
          <div className="dashboard-limit"><span id="default-limit-label">Số ảnh tối đa mỗi người</span><LimitStepper labelledBy="default-limit-label" value={defaultLimit} min={1} disabled={!data} onChange={changeDefault} /></div></div>
        <div className="dashboard-filters"><label className="dashboard-search"><Search size={18} /><input aria-label="Tìm nhân viên" placeholder="Tìm tên, mã nhân viên, tên đại lý" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} /></label><select aria-label="Lọc địa điểm" value={location} onChange={event => { setLocation(event.target.value); setPage(0); }}><option value="all">Tất cả địa điểm</option><option value="dalat">Đà Lạt</option><option value="halong">Hạ Long</option></select><select aria-label="Lọc trạng thái" value={status} onChange={event => { setStatus(event.target.value); setPage(0); }}><option value="all">Tất cả trạng thái</option><option value="new">Chưa tạo ảnh</option><option value="generated">Đã tạo ảnh</option><option value="received">Đã nhận thư mời</option><option value="unreceived">Chưa nhận thư mời</option></select></div>
        <div className="dashboard-table-scroll"><table className="campaign-employee-table"><thead><tr><th>Nhân viên</th><th>Địa điểm</th><th>Ảnh đã tạo</th><th>Thư mời</th><th>Đại lý đăng ký</th><th>Nhận lúc</th><th>Chi tiết</th></tr></thead><tbody>{visible.slice(currentPage * 50, (currentPage + 1) * 50).map(person => <tr key={person.id}><td><strong>{person.name}</strong><small>{person.code}</small></td><td>{person.location ? <span className={`dashboard-location ${person.location}`}>{LOCATIONS[person.location].label}</span> : <span className="dashboard-invalid">Chưa có địa điểm</span>}</td><td><LimitCell person={person} defaultLimit={defaultLimit} disabled={!data} onChange={limit => changeEmployee(person, limit)} /></td><td><span className={`dashboard-receipt ${person.receivedAt ? "is-received" : ""}`}>{person.receivedAt ? "Đã nhận" : "Chưa nhận"}</span></td><td>{person.agencyName || "—"}{person.agencyCode && <small>{person.agencyCode}</small>}</td><td>{time(person.receivedAt)}</td><td><button className="dashboard-text" onClick={() => setDetailId(person.id)}>Xem chi tiết</button></td></tr>)}</tbody></table></div>
        {/* Mobile: one card per employee instead of a wide table. */}
        <ul className="dashboard-cards">{visible.slice(currentPage * 50, (currentPage + 1) * 50).map(person => <li key={person.id} className="dashboard-card">
          <div className="dashboard-card-top"><div><strong>{person.name}</strong><small>{person.code}</small></div>
            {person.location ? <span className={`dashboard-location ${person.location}`}>{LOCATIONS[person.location].label}</span> : <span className="dashboard-invalid">Chưa có địa điểm</span>}</div>
          <dl className="dashboard-card-facts">
            <div><dt>Thư mời</dt><dd><span className={`dashboard-receipt ${person.receivedAt ? "is-received" : ""}`}>{person.receivedAt ? "Đã nhận" : "Chưa nhận"}</span>{person.receivedAt && <small>{time(person.receivedAt)}</small>}</dd></div>
            <div><dt>Đại lý</dt><dd>{person.agencyName || "—"}{person.agencyCode && <small>{person.agencyCode}</small>}</dd></div>
          </dl>
          <div className="dashboard-card-limit"><span>Ảnh đã tạo</span><div><LimitCell person={person} defaultLimit={defaultLimit} disabled={!data} onChange={limit => changeEmployee(person, limit)} /></div></div>
          <button className="dashboard-card-detail" onClick={() => setDetailId(person.id)}>Xem chi tiết</button>
        </li>)}</ul>
        {!visible.length && <div className="dashboard-empty"><h3>{!data ? "Đang tải danh sách…" : employees.length ? "Không có kết quả phù hợp" : "Danh sách đang trống"}</h3><p>{employees.length ? "Đổi từ khóa hoặc bộ lọc để tìm lại nhân viên." : "Tải file mẫu, điền thông tin và import danh sách để bắt đầu."}</p></div>}
        {pages > 1 && <div className="dashboard-pagination"><span>Trang {currentPage + 1}/{pages}</span><div><button disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Trước</button><button disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}>Sau</button></div></div>}
      </section>
      {!!data?.imports.length && <details className="dashboard-paper dashboard-import-history"><summary>Lịch sử import</summary><div className="dashboard-table-scroll"><table><thead><tr><th>Thời gian</th><th>File</th><th>Đã thêm</th><th>Bỏ qua</th><th>Lỗi</th></tr></thead><tbody>{data.imports.map(batch => <tr key={batch.id}><td>{time(batch.createdAt)}</td><td>{batch.filename}</td><td>{batch.inserted}</td><td>{batch.skipped}</td><td>{batch.invalid}</td></tr>)}</tbody></table></div></details>}
    </main>{detail && <EmployeeDetail employee={detail} defaultLimit={defaultLimit} onLimit={limit => changeEmployee(detail, limit)} onClose={() => setDetailId(undefined)} />}
  </div>;
}

function LimitCell({ person, defaultLimit, disabled, onChange }: { person: Employee; defaultLimit: number; disabled: boolean; onChange: (limit: number | null) => void }) {
  return <>
    <div className="dashboard-row-limit"><strong>{person.generated}/</strong><LimitStepper compact label={`Số ảnh tối đa của ${person.name} (${person.code})`} value={person.limit ?? defaultLimit} min={0} disabled={disabled} onChange={onChange} /></div>
    {person.generationLimit !== undefined ? <small className="dashboard-limit-custom">Giới hạn riêng · <button type="button" className="dashboard-link-button" onClick={() => onChange(null)}>Dùng mặc định</button></small> : <small>Theo mặc định</small>}
    {person.pending > 0 && <small>Đang tạo: {person.pending}</small>}
  </>;
}

type StepperProps = { value: number; min: number; onChange: (value: number) => void; disabled?: boolean; compact?: boolean }
  & ({ labelledBy: string; label?: never } | { label: string; labelledBy?: never });
function LimitStepper({ value, min, onChange, disabled, labelledBy, label, compact }: StepperProps) {
  // Track the latest value across clicks that land before React re-renders.
  const current = useRef(value);
  useEffect(() => { current.current = value; }, [value]);
  const step = (delta: number) => {
    const next = Math.min(MAX_GENERATION_LIMIT, Math.max(min, current.current + delta));
    if (next === current.current) return;
    current.current = next; onChange(next);
  };
  return <div className={`dashboard-stepper ${compact ? "is-compact" : ""}`} role="group" aria-labelledby={labelledBy} aria-label={label}>
    <button type="button" aria-label="Giảm số ảnh" disabled={disabled || value <= min} onClick={() => step(-1)}><Minus size={16} /></button>
    <output aria-live="polite" aria-atomic="true">{value}</output>
    <button type="button" aria-label="Tăng số ảnh" disabled={disabled || value >= MAX_GENERATION_LIMIT} onClick={() => step(1)}><Plus size={16} /></button>
  </div>;
}

type DetailProps = { employee: Employee; defaultLimit: number; onLimit: (limit: number | null) => void; onClose: () => void };
function EmployeeDetail({ employee, defaultLimit, onLimit, onClose }: DetailProps) {
  const limit = employee.limit ?? defaultLimit, custom = employee.generationLimit !== undefined;
  const dialog = useRef<HTMLDialogElement>(null);
  const [images, setImages] = useState<EmployeeInvitation[]>(), [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current!; element.showModal(); let mounted = true;
    void portal.images(employee.id).then(value => { if (mounted) setImages(value); }).catch(error => { if (mounted) setError(errorText(error)); });
    return () => { mounted = false; element.close(); };
  }, [employee.id]);
  return <dialog ref={dialog} className="dashboard-detail" onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose(); } }}>
    <div className="dashboard-detail-heading"><div><h2>{employee.registeredName || employee.name}</h2><p>{employee.code}</p></div><button className="dashboard-icon" aria-label="Đóng chi tiết" onClick={onClose}><X /></button></div>
    <p>{employee.generated}/{limit} ảnh đã tạo · {employee.receivedAt ? `Đã nhận thư mời lúc ${time(employee.receivedAt)}` : "Chưa nhận thư mời"}</p>
    <div className="dashboard-limit dashboard-limit-detail">
      <span id="employee-limit-label">Số ảnh tối đa của nhân viên này<small>{custom ? `Giới hạn riêng · mặc định là ${defaultLimit}` : "Đang theo mức mặc định"}</small></span>
      <LimitStepper labelledBy="employee-limit-label" value={limit} min={0} onChange={onLimit} />
      {custom && <button type="button" className="dashboard-text" onClick={() => onLimit(null)}>Dùng mặc định</button>}
    </div>
    {limit < employee.generated && <p className="dashboard-limit-note">Nhân viên đã tạo {employee.generated} ảnh, nhiều hơn giới hạn mới. Ảnh đã có được giữ nguyên; chỉ không tạo thêm.</p>}
    {employee.agencyName && <p>{employee.agencyName} | {employee.agencyCode}</p>}
    {error && <p role="alert">{error}</p>}{!images && !error && <p role="status">Đang mở bộ ảnh…</p>}
    {images && !images.length && <p>Nhân viên chưa tạo ảnh.</p>}
    <div className="dashboard-image-history">{images?.map(image => <article key={image.id}><ImagePreview blob={image.preview} alt={`Thư mời ${image.name}`} /><span>{image.id === employee.selectedId ? "Thư mời đang dùng" : "Ảnh đã tạo"}</span></article>)}</div>
  </dialog>;
}
