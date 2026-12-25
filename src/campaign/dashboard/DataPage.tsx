import { useEffect, useMemo, useState } from "react";
import { Download, Trash2, Upload } from "lucide-react";
import { portal } from "../api";
import { downloadEmployeeTemplate, readEmployeesExcel } from "../../activate/employees/excel";
import type { Employee, ImportRow } from "../../activate/employees/types";
import { ClearDataDialog } from "./ClearDataDialog";
import { formatTime } from "./format";
import { ImportPreview } from "./ImportPreview";
import { useDashboard } from "./useDashboard";

const NO_EMPLOYEES: Employee[] = [];

/** Operations on the whole data set: import employees from Excel, clear everything. */
export function DataPage() {
  const { data, busy, error, refresh, action, clearData } = useDashboard();
  const [preview, setPreview] = useState<{ rows: ImportRow[]; filename: string }>(), [notice, setNotice] = useState(""), [clearing, setClearing] = useState(false);

  useEffect(() => { document.title = "Quản lý dữ liệu · Manulife 2027"; }, []);
  const employees = data?.employees ?? NO_EMPLOYEES;
  const existing = useMemo(() => new Map(employees.map(person => [person.code, person])), [employees]);

  const readFile = (file: File) => void action(async () => {
    setPreview(undefined); setNotice("");
    setPreview({ rows: await readEmployeesExcel(file), filename: file.name });
  });
  const importRows = (password: string, onError: (message: string) => void) => void action(async () => {
    if (!preview) return;
    const result = await portal.import(preview.rows, preview.filename, password); await refresh(); setPreview(undefined);
    setNotice(`Đã import ${result.inserted} nhân viên, bổ sung thông tin cho ${result.updatedLocations ?? 0} mã đã có. Bỏ qua ${result.skipped} mã đã có và ${result.invalid} dòng lỗi.`);
  }, onError);

  return <>
    <div className="dashboard-band">
      <div className="dashboard-heading"><div><h1>Quản lý dữ liệu</h1><p>Thêm nhân viên từ Excel hoặc xóa toàn bộ dữ liệu</p></div></div>
    </div>
    <main className="dashboard-main">
      {error && <p className="dashboard-error" role="alert">{error}</p>}
      {notice && <p className="dashboard-notice" role="status">{notice}</p>}
      <div className="dashboard-data-cards">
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
      {preview && <ImportPreview rows={preview.rows} filename={preview.filename} existing={existing} busy={busy} onImport={importRows} onClose={() => setPreview(undefined)} />}
    </main>
    {clearing && <ClearDataDialog employees={employees} onClose={() => setClearing(false)} onClear={async password => {
      const cleared = await clearData(password);
      setClearing(false); setPreview(undefined);
      setNotice(`Đã xóa toàn bộ dữ liệu: ${cleared.employees} nhân viên và ${cleared.images} ảnh.`); window.scrollTo({ top: 0 });
    }} />}
  </>;
}
