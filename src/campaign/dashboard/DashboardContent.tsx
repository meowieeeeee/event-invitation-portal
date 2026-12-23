import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Download, LogOut, Trash2, Upload } from "lucide-react";
import { portal } from "../api";
import { CAMPAIGN_ASSETS } from "../locations";
import { QueueStatusPanel } from "../QueueStatusPanel";
import { downloadEmployeeTemplate, exportEmployeeReport, readEmployeesExcel } from "../../activate/employees/excel";
import { GENERATION_LIMIT, type Employee, type ImportRow } from "../../activate/employees/types";
import { NO_FILTERS, filterEmployees, summarize, type DirectoryFilters } from "./directory";
import { ClearDataDialog } from "./ClearDataDialog";
import { DeleteEmployeeDialog } from "./DeleteEmployeeDialog";
import { EmployeeDetail } from "./EmployeeDetail";
import { EmployeeDirectory } from "./EmployeeDirectory";
import { formatTime } from "./format";
import { ImportPreview } from "./ImportPreview";
import { ProgressOverview } from "./ProgressOverview";
import { useDashboard } from "./useDashboard";

const NO_EMPLOYEES: Employee[] = [];

export function DashboardContent({ onLogout }: { onLogout: () => Promise<void> }) {
  const { data, busy, error, refresh, action, setDefaultLimit, setEmployeeLimit, deleteEmployee, clearData } = useDashboard();
  const [filters, setFilters] = useState<DirectoryFilters>(NO_FILTERS), [page, setPage] = useState(0);
  const [preview, setPreview] = useState<{ rows: ImportRow[]; filename: string }>(), [notice, setNotice] = useState("");
  const [detailId, setDetailId] = useState<string>(), [removing, setRemoving] = useState<Employee>(), [clearing, setClearing] = useState(false);

  const employees = data?.employees ?? NO_EMPLOYEES, defaultLimit = data?.generationLimit ?? GENERATION_LIMIT;
  const summary = useMemo(() => summarize(employees), [employees]);
  const visible = useMemo(() => filterEmployees(employees, filters), [employees, filters]);
  const existing = useMemo(() => new Map(employees.map(person => [person.code, person])), [employees]);
  const detail = employees.find(person => person.id === detailId);
  const changeFilters = (patch: Partial<DirectoryFilters>) => { setFilters(value => ({ ...value, ...patch })); setPage(0); };

  const readFile = (file: File) => void action(async () => {
    setPreview(undefined); setNotice("");
    setPreview({ rows: await readEmployeesExcel(file), filename: file.name });
  });
  const importRows = (password: string, onError: (message: string) => void) => void action(async () => {
    if (!preview) return;
    const result = await portal.import(preview.rows, preview.filename, password); await refresh(); setPreview(undefined);
    setNotice(`Đã import ${result.inserted} nhân viên, bổ sung thông tin cho ${result.updatedLocations ?? 0} mã đã có. Bỏ qua ${result.skipped} mã đã có và ${result.invalid} dòng lỗi.`);
  }, onError);

  return <div className="event-dashboard">
    <div className="dashboard-band">
      <header className="dashboard-header"><Link to="/" aria-label="Trang nhận thư mời"><img src={CAMPAIGN_ASSETS.logo} alt="Manulife" /></Link>
        <nav aria-label="Tài khoản"><Link to="/">Trang nhận thư mời</Link><button type="button" disabled={busy} onClick={() => void action(onLogout)}><LogOut size={17} aria-hidden="true" />Đăng xuất</button></nav></header>
      <div className="dashboard-overview">
        <div className="dashboard-overview-main">
          <div className="dashboard-heading"><div><h1>Quản lý thư mời</h1><p>Hội nghị Phát động kinh doanh 2027</p></div>
            <button type="button" className="dashboard-outline" disabled={!data || busy} onClick={() => void action(async () => { if (data) await exportEmployeeReport(data); })}><Download size={17} aria-hidden="true" />Xuất báo cáo</button></div>
          <ProgressOverview summary={summary} loading={!data} filters={filters} onFilter={changeFilters} />
        </div>
        <QueueStatusPanel />
      </div>
    </div>
    <main className="dashboard-main">
      <aside className="dashboard-side" aria-label="Quản lý dữ liệu">
        <div className="dashboard-side-data">
          <section className="dashboard-clear" aria-labelledby="clear-heading">
            <div><h2 id="clear-heading">Xóa toàn bộ dữ liệu</h2><p>Xóa mọi nhân viên, thư mời, ảnh và lịch sử import. Cần mật khẩu cấp 2.</p></div>
            <button type="button" className="dashboard-danger" disabled={busy || !data || !(data.employees.length || data.imports.length)} onClick={() => setClearing(true)}><Trash2 size={17} aria-hidden="true" />Xóa toàn bộ dữ liệu</button>
          </section>
          <section className="dashboard-import" aria-labelledby="import-heading">
            <h2 id="import-heading">Thêm nhân viên từ Excel</h2>
            <p>Cần có mã đại lý và họ tên. Nếu file có thêm đại lý hoặc địa điểm, khách sẽ không sửa được các ô đó trên form.</p>
            <p>Mã đã có được giữ nguyên thông tin, ảnh và lượt tạo.</p>
            <div className="dashboard-import-actions">
              <label className={`dashboard-primary dashboard-file ${busy || !data ? "is-disabled" : ""}`}><Upload size={17} aria-hidden="true" />Chọn file Excel<input type="file" aria-label="Chọn file Excel" accept=".xlsx" disabled={busy || !data} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) readFile(file); }} /></label>
              <button type="button" className="dashboard-text" disabled={busy} onClick={() => void action(downloadEmployeeTemplate)}><Download size={16} aria-hidden="true" />Tải file mẫu (5 người)</button>
            </div>
            {!!data?.imports.length && <details className="dashboard-import-history"><summary>Lịch sử import ({data.imports.length})</summary>
              <ul>{data.imports.map(batch => <li key={batch.id}><strong>{batch.filename}</strong><span>{formatTime(batch.createdAt)}</span><span>Thêm {batch.inserted}, bỏ qua {batch.skipped}, lỗi {batch.invalid}</span></li>)}</ul></details>}
          </section>
        </div>
      </aside>
      <div className="dashboard-work">
        {error && <p className="dashboard-error" role="alert">{error}</p>}
        {notice && <p className="dashboard-notice" role="status">{notice}</p>}
        {preview && <ImportPreview rows={preview.rows} filename={preview.filename} existing={existing} busy={busy} onImport={importRows} onClose={() => setPreview(undefined)} />}
        <EmployeeDirectory loaded={!!data} total={employees.length} visible={visible} defaultLimit={defaultLimit} filters={filters} onFilter={changeFilters} page={page} onPage={setPage}
          onDefaultLimit={setDefaultLimit} onEmployeeLimit={setEmployeeLimit} onDetail={setDetailId} onDelete={setRemoving} />
      </div>
    </main>
    <footer className="dashboard-footer"><small>Version 1.0.1</small></footer>
    {detail && <EmployeeDetail employee={detail} defaultLimit={defaultLimit} onLimit={limit => setEmployeeLimit(detail, limit)} onClose={() => setDetailId(undefined)} />}
    {removing && <DeleteEmployeeDialog key={removing.id} employee={removing} onClose={() => setRemoving(undefined)}
      onDelete={async password => { await deleteEmployee(removing, password); setRemoving(undefined); setNotice(`Đã xóa ${removing.name} (${removing.code}).`); }} />}
    {clearing && <ClearDataDialog employees={employees} onClose={() => setClearing(false)} onClear={async password => {
      const cleared = await clearData(password);
      setClearing(false); setDetailId(undefined); changeFilters(NO_FILTERS);
      setNotice(`Đã xóa toàn bộ dữ liệu: ${cleared.employees} nhân viên và ${cleared.images} ảnh.`); window.scrollTo({ top: 0 });
    }} />}
  </div>;
}
