import { useCallback, useEffect, useState } from "react";
import { Search } from "lucide-react";
import { portal } from "../api";
import { ATTEMPT_FILTERS, type AttemptFilter, type AttemptRow } from "../attempt-log";
import type { TimingKey } from "../invitation-job";
import { STAGE_TITLES } from "../queue-status";
import { usePolled } from "../usePolled";
import { formatDuration, formatTime } from "./format";

const FILTER_TEXT: Record<AttemptFilter, string> = { all: "Tất cả", running: "Đang tạo", failed: "Lỗi", succeeded: "Thành công" };
const EMPTY_TEXT: Record<AttemptFilter, string> = { all: "Chưa có lượt tạo nào", running: "Không có ai đang tạo ảnh", failed: "Không có lượt nào bị lỗi", succeeded: "Chưa có lượt nào thành công" };

function useSettled(value: string, delayMs = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setSettled(value), delayMs); return () => window.clearTimeout(timer); }, [value, delayMs]);
  return settled;
}
function StatusText({ row }: { row: AttemptRow }) {
  const step = row.stage && STAGE_TITLES[row.stage];
  return <span className={`dashboard-attempt-status is-${row.status}`}>
    {FILTER_TEXT[row.status]}{row.status !== "succeeded" && step && <small>{row.status === "failed" ? `Ở bước ${step}` : step}</small>}
  </span>;
}
const TIMING_TEXT: Record<TimingKey, string> = { upload: "nhận ảnh", identity: "kiểm tra ảnh", queued: "chờ lượt AI", draw: "AI vẽ", download: "tải ảnh từ BFL", cutout: "tách nền", compose: "ghép thư mời" };
const TimeText = ({ row }: { row: AttemptRow }) => <>{formatDuration(row.durationMs)}{row.slowest && row.slowest.ms >= 1000 && <small>Lâu nhất: {TIMING_TEXT[row.slowest.key]} {formatDuration(row.slowest.ms)}</small>}</>;
const Reason = ({ row }: { row: AttemptRow }) => row.status === "failed"
  ? <>{row.error || "Không rõ lý do"}{row.detail && <code>{row.detail}</code>}</> : <span className="dashboard-missing">—</span>;

/** Every attempt of every guest, newest first, refreshed while the page is open. */
export function AttemptTable() {
  const [status, setStatus] = useState<AttemptFilter>("all"), [query, setQuery] = useState(""), [page, setPage] = useState(0);
  const q = useSettled(query.trim());
  const load = useCallback((signal: AbortSignal) => portal.attempts({ status, q, page }, signal), [status, q, page]);
  const { value: log, error } = usePolled(load);
  const rows = log?.rows ?? [];
  return <section className="dashboard-paper" aria-labelledby="attempts-heading">
    <div className="dashboard-paper-heading"><div><h2 id="attempts-heading">Lượt tạo của khách</h2><p>Mới nhất ở trên. Lượt lỗi không bị trừ, khách có thể tạo lại.</p></div></div>
    <div className="dashboard-filters dashboard-attempt-filters">
      <div role="group" aria-label="Lọc trạng thái">{ATTEMPT_FILTERS.map(filter => <button key={filter} type="button" className={`is-${filter}`} aria-pressed={status === filter} onClick={() => { setStatus(filter); setPage(0); }}>{FILTER_TEXT[filter]} <strong>{log?.counts[filter] ?? "–"}</strong></button>)}</div>
      <label className="dashboard-search"><Search size={18} aria-hidden="true" /><input aria-label="Tìm khách" placeholder="Tìm tên, mã đại lý" maxLength={100} value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
    </div>
    {error && <p className="dashboard-error dashboard-attempt-error" role="alert">{error}{log && ` Đang hiện số liệu lúc ${formatTime(log.at)}.`}</p>}
    {!!rows.length && <>
      <div className="dashboard-table-scroll dashboard-attempts"><table>
        <thead><tr><th>Khách</th><th>Bắt đầu</th><th>Trạng thái</th><th>Thời gian</th><th>Lý do lỗi</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td><strong>{row.name}</strong><small>{row.code}</small></td>
          <td>{formatTime(row.createdAt)}</td>
          <td><StatusText row={row} /></td>
          <td><TimeText row={row} /></td>
          <td className="dashboard-attempt-reason"><Reason row={row} /></td>
        </tr>)}</tbody>
      </table></div>
      <ul className="dashboard-cards dashboard-attempt-cards">{rows.map(row => <li key={row.id}>
        <div className="dashboard-card-top"><div><strong>{row.name}</strong><small>{row.code}</small></div><StatusText row={row} /></div>
        <p className="dashboard-card-facts"><span>{formatTime(row.createdAt)}</span><span><TimeText row={row} /></span></p>
        {row.status === "failed" && <p className="dashboard-attempt-reason"><Reason row={row} /></p>}
      </li>)}</ul>
    </>}
    {!rows.length && <div className="dashboard-empty"><h3>{!log ? (error ? "Chưa đọc được danh sách" : "Đang tải…") : q ? "Không có khách nào khớp" : EMPTY_TEXT[status]}</h3></div>}
    {log && log.pages > 1 && <div className="dashboard-pagination"><span>Trang {log.page + 1}/{log.pages}</span><div><button type="button" disabled={!log.page} onClick={() => setPage(log.page - 1)}>Trước</button><button type="button" disabled={log.page >= log.pages - 1} onClick={() => setPage(log.page + 1)}>Sau</button></div></div>}
  </section>;
}
