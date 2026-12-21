import { Activity } from "lucide-react";
import { queueLevel, type QueueLevel, type QueueStage } from "./queue-status";
import { useQueueStatus } from "./useQueueStatus";

const LEVEL_TEXT: Record<QueueLevel, string> = { idle: "Rảnh", busy: "Đang xử lý", high: "Hàng chờ dài", full: "Gần đầy" };
const clock = (value: number) => new Intl.DateTimeFormat("vi-VN", { timeStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(value);

type StageProps = { id: string; title: string; stage: QueueStage | null; unit: string };
function Stage({ id, title, stage, unit }: StageProps) {
  if (!stage) return <article className="dashboard-queue-stage" aria-labelledby={id}>
    <h3 id={id}>{title}</h3><p className="dashboard-queue-off">Không chạy trên máy chủ này</p>
  </article>;
  const level = queueLevel(stage);
  const fill = stage.maxQueue ? Math.min(100, Math.round((stage.queued / stage.maxQueue) * 100)) : 0;
  return <article className={`dashboard-queue-stage is-${level}`} aria-labelledby={id}>
    <div className="dashboard-queue-title"><h3 id={id}>{title}</h3><span className="dashboard-queue-badge">{LEVEL_TEXT[level]}</span></div>
    <dl>
      <div><dt>Đang chạy</dt><dd><strong>{stage.running}</strong>/{stage.capacity} {unit}</dd></div>
      <div><dt>Đang chờ</dt><dd><strong>{stage.queued}</strong>/{stage.maxQueue}</dd></div>
    </dl>
    <div className="dashboard-queue-bar" role="meter" aria-label={`Mức đầy hàng chờ ${title.toLocaleLowerCase("vi")}`} aria-valuemin={0} aria-valuemax={stage.maxQueue} aria-valuenow={stage.queued}><span style={{ width: `${fill}%` }} /></div>
  </article>;
}

export function QueueStatusPanel() {
  const { status, error } = useQueueStatus();
  return <section className="dashboard-queue" aria-labelledby="dashboard-queue-heading" aria-busy={!status && !error}>
    <div className="dashboard-queue-heading">
      <h2 id="dashboard-queue-heading"><Activity size={18} aria-hidden="true" />Hàng chờ tạo ảnh</h2>
      <p aria-live="polite">{error ? <span className="dashboard-queue-stale">{error}{status && " · đang hiện số liệu cũ"}</span> : status ? `Cập nhật ${clock(status.at)}` : "Đang tải…"}</p>
    </div>
    <div className="dashboard-queue-grid">
      <Stage id="queue-portrait" title="Tạo chân dung" stage={status?.portrait ?? null} unit="luồng" />
      <Stage id="queue-cutout" title="Tách nền" stage={status?.cutout ?? null} unit="worker" />
      <article className="dashboard-queue-stage" aria-labelledby="queue-attempts">
        <h3 id="queue-attempts">Lượt đang tạo</h3>
        <p className="dashboard-queue-total"><strong>{status?.pendingAttempts ?? "—"}</strong><small>người đang chờ ảnh</small></p>
      </article>
    </div>
  </section>;
}
