import { Search, Trash2 } from "lucide-react";
import { GUEST_TYPES } from "../guest-type";
import { LOCATIONS } from "../locations";
import type { Employee } from "../../activate/employees/types";
import { NO_FILTERS, PAGE_SIZE, STAGE_LABELS, stageOf, type DirectoryFilters, type LocationFilter, type StatusFilter } from "./directory";
import { formatTime } from "./format";
import { LimitCell, LimitStepper } from "./LimitStepper";

function StageText({ person }: { person: Employee }) {
  const stage = stageOf(person);
  return <span className={`dashboard-status is-${stage}`}>{stage === "received" ? "Đã nhận" : STAGE_LABELS[stage]}{person.receivedAt && <small>{formatTime(person.receivedAt)}</small>}</span>;
}
const LocationText = ({ person }: { person: Employee }) => person.location ? <>{LOCATIONS[person.location].label}</> : <span className="dashboard-missing">Chưa có</span>;
const AgencyText = ({ person }: { person: Employee }) => <>{person.agencyName || "—"}{person.agencyCode && <small>{person.agencyCode}</small>}</>;
const CodeText = ({ person }: { person: Employee }) => <small>{person.code}{person.guestType && ` · ${GUEST_TYPES[person.guestType].label}`}</small>;

const DeleteButton = ({ person, onDelete }: { person: Employee; onDelete: (person: Employee) => void }) =>
  <button type="button" className="dashboard-text dashboard-remove" aria-label={`Xóa ${person.name}`} onClick={() => onDelete(person)}><Trash2 size={16} aria-hidden="true" />Xóa</button>;

type EmployeeDirectoryProps = {
  loaded: boolean; total: number; visible: readonly Employee[]; defaultLimit: number;
  filters: DirectoryFilters; onFilter: (patch: Partial<DirectoryFilters>) => void;
  page: number; onPage: (page: number) => void;
  onDefaultLimit: (limit: number) => void; onEmployeeLimit: (person: Employee, limit: number | null) => void; onDetail: (id: string) => void; onDelete: (person: Employee) => void;
};
export function EmployeeDirectory({ loaded, total, visible, defaultLimit, filters, onFilter, page, onPage, onDefaultLimit, onEmployeeLimit, onDetail, onDelete }: EmployeeDirectoryProps) {
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE)), currentPage = Math.min(page, pages - 1);
  const rows = visible.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const filtered = !!filters.query.trim() || filters.location !== "all" || filters.status !== "all";
  return <section className="dashboard-paper dashboard-directory" aria-labelledby="directory-heading">
    <div className="dashboard-paper-heading">
      <div><h2 id="directory-heading">Danh sách nhân viên</h2>
        <p><span role="status">{filtered ? `${visible.length} trên ${total} người khớp bộ lọc` : `${total} người`}</span>{filtered && <button type="button" className="dashboard-link-button" onClick={() => onFilter(NO_FILTERS)}>Bỏ lọc</button>}</p></div>
      <div className="dashboard-limit"><span id="default-limit-label">Số ảnh tối đa mỗi người</span><LimitStepper labelledBy="default-limit-label" value={defaultLimit} min={1} disabled={!loaded} onChange={onDefaultLimit} /></div>
    </div>
    <div className="dashboard-filters">
      <label className="dashboard-search"><Search size={18} aria-hidden="true" /><input aria-label="Tìm nhân viên" placeholder="Tìm tên, mã đại lý, đại lý" value={filters.query} onChange={event => onFilter({ query: event.target.value })} /></label>
      <select aria-label="Lọc địa điểm" value={filters.location} onChange={event => onFilter({ location: event.target.value as LocationFilter })}><option value="all">Tất cả địa điểm</option><option value="dalat">Đà Lạt</option><option value="halong">Hạ Long</option><option value="none">Chưa có địa điểm</option></select>
      <select aria-label="Lọc trạng thái" value={filters.status} onChange={event => onFilter({ status: event.target.value as StatusFilter })}><option value="all">Tất cả trạng thái</option><option value="received">Đã nhận thư mời</option><option value="unreceived">Chưa nhận thư mời</option><option value="ready">Có ảnh, chưa nhận</option><option value="new">Chưa tạo ảnh</option></select>
    </div>
    {!!rows.length && <>
      <div className="dashboard-table-scroll"><table className="campaign-employee-table">
        <thead><tr><th>Nhân viên</th><th>Đại lý</th><th>Địa điểm</th><th>Thư mời</th><th>Ảnh đã tạo / tối đa</th><th><span className="visually-hidden">Thao tác</span></th></tr></thead>
        <tbody>{rows.map(person => <tr key={person.id}>
          <td><strong>{person.name}</strong><CodeText person={person} /></td>
          <td className="dashboard-agency"><AgencyText person={person} /></td>
          <td><LocationText person={person} /></td>
          <td><StageText person={person} /></td>
          <td><LimitCell person={person} defaultLimit={defaultLimit} onChange={limit => onEmployeeLimit(person, limit)} /></td>
          <td><div className="dashboard-row-actions"><button type="button" className="dashboard-text" aria-describedby={`person-${person.id}`} onClick={() => onDetail(person.id)}>Xem chi tiết</button><span id={`person-${person.id}`} hidden>{person.name}</span><DeleteButton person={person} onDelete={onDelete} /></div></td>
        </tr>)}</tbody>
      </table></div>
      {/* Mobile: one entry per employee instead of a wide table. */}
      <ul className="dashboard-cards">{rows.map(person => <li key={person.id}>
        <div className="dashboard-card-top"><div><strong>{person.name}</strong><CodeText person={person} /></div><StageText person={person} /></div>
        <p className="dashboard-card-facts"><span><LocationText person={person} /></span><span><AgencyText person={person} /></span></p>
        <div className="dashboard-card-actions"><LimitCell person={person} defaultLimit={defaultLimit} onChange={limit => onEmployeeLimit(person, limit)} /><div className="dashboard-row-actions"><button type="button" className="dashboard-text" onClick={() => onDetail(person.id)}>Xem chi tiết</button><DeleteButton person={person} onDelete={onDelete} /></div></div>
      </li>)}</ul>
    </>}
    {!rows.length && <div className="dashboard-empty">
      <h3>{!loaded ? "Đang tải danh sách…" : total ? "Không có ai khớp bộ lọc" : "Danh sách đang trống"}</h3>
      {loaded && <p>{total ? "Đổi từ khóa, địa điểm hoặc trạng thái để tìm lại." : "Tải file mẫu, điền mã và họ tên rồi chọn file Excel để bắt đầu."}</p>}
    </div>}
    {pages > 1 && <div className="dashboard-pagination"><span>Trang {currentPage + 1}/{pages}</span><div><button type="button" disabled={!currentPage} onClick={() => onPage(currentPage - 1)}>Trước</button><button type="button" disabled={currentPage >= pages - 1} onClick={() => onPage(currentPage + 1)}>Sau</button></div></div>}
  </section>;
}
