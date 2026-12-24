import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { GUEST_TYPES } from "../guest-type";
import { LOCATIONS } from "../locations";
import type { Employee, ImportRow } from "../../activate/employees/types";
import { checkImportRow, type ImportCheck } from "./directory";
import { SecondPasswordField } from "./SecondPasswordField";

const PREVIEW_ROWS = 50;
const CHECK_TEXT: Record<Exclude<ImportCheck, "error">, string> = { ready: "Sẵn sàng", fills: "Đã có, bổ sung thông tin", exists: "Đã có, bỏ qua" };

type ImportPreviewProps = { rows: readonly ImportRow[]; filename: string; existing: ReadonlyMap<string, Employee>; busy: boolean; onImport: (password: string, onError: (message: string) => void) => void; onClose: () => void };
export function ImportPreview({ rows, filename, existing, busy, onImport, onClose }: ImportPreviewProps) {
  const section = useRef<HTMLElement>(null), field = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState(""), [error, setError] = useState("");
  // The file button is in the page header or side column; bring the result into view.
  useEffect(() => { section.current?.scrollIntoView({ block: "nearest" }); }, []);
  const checked = rows.map(row => ({ row, check: checkImportRow(row, existing.get(row.code)) }));
  const count = (...checks: ImportCheck[]) => checked.filter(item => checks.includes(item.check)).length;
  const importable = count("ready", "fills");
  const submit = () => {
    setError("");
    onImport(password, message => { setError(message); setPassword(""); requestAnimationFrame(() => field.current?.focus()); });
  };
  return <section ref={section} className="dashboard-paper dashboard-import-preview" aria-labelledby="import-preview-heading">
    <div className="dashboard-paper-heading">
      <div><h2 id="import-preview-heading">Xem trước danh sách</h2><p>{filename}: {importable} hồ sơ có thể import, {count("error")} dòng lỗi, {count("fills", "exists")} mã đã có</p></div>
      <button type="button" className="dashboard-icon" aria-label="Đóng xem trước" disabled={busy} onClick={onClose}><X size={20} /></button>
    </div>
    <div className="dashboard-table-scroll"><table>
      <thead><tr><th>Mã đại lý</th><th>Họ tên</th><th>Đại lý</th><th>Địa điểm</th><th>VIP</th><th>Kiểm tra</th></tr></thead>
      <tbody>{checked.slice(0, PREVIEW_ROWS).map(({ row, check }) => <tr key={row.row}>
        <td>{row.code || "—"}</td><td>{row.name || "—"}</td><td>{row.agencyName || "—"}{row.agencyCode && <small>{row.agencyCode}</small>}</td><td>{row.location ? LOCATIONS[row.location].label : "—"}</td><td>{row.guestType ? GUEST_TYPES[row.guestType].label : "—"}</td>
        <td className={check === "error" ? "dashboard-invalid" : ""}>{check === "error" ? row.error : CHECK_TEXT[check]}</td>
      </tr>)}</tbody>
    </table></div>
    <div className="dashboard-preview-footer">
      {rows.length > PREVIEW_ROWS && <p>Đang xem {PREVIEW_ROWS}/{rows.length} dòng. Khi import, hệ thống xử lý toàn bộ file.</p>}
      <form onSubmit={event => { event.preventDefault(); submit(); }}>
        {importable > 0 && <SecondPasswordField ref={field} value={password} onChange={setPassword} error={error} disabled={busy} />}
        <button className="dashboard-primary" disabled={busy || !importable || !password}>{busy ? "Đang import…" : `Import ${importable} nhân viên`}</button>
      </form>
    </div>
  </section>;
}
