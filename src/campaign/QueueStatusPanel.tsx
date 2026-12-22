import { queueLevel, type QueueLevel, type QueueStage } from "./queue-status";
import { useQueueStatus } from "./useQueueStatus";

const LEVEL_TEXT: Record<QueueLevel, string> = { idle: "Rảnh", busy: "Đang xử lý", high: "Hàng chờ dài", full: "Gần đầy" };
const time = new Intl.DateTimeFormat("vi-VN", { timeStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });

type StageProps = { id: string; title: string; stage: QueueStage | null };
function Stage({ id, title, stage }: StageProps) {
  if (!stage) return <article className="dashboard-queue-stage" aria-labelledby={id}>
    <div className="dashboard-queue-title"><h3 id={id}>{title}</h3></div><p>Không chạy trên máy chủ này</p>
  </article>;
  const level = queueLevel(stage);
  const fill = stage.maxQueue ? Math.min(100, Math.round((stage.queued / stage.maxQueue) * 100)) : 0;
  return <article className={`dashboard-queue-stage is-${level}`} aria-labelledby={id}>
    <div className="dashboard-queue-title"><h3 id={id}>{title}</h3><span>{LEVEL_TEXT[level]}</span></div>
    <div className="dashboard-queue-bar" role="meter" aria-label={`Mức đầy hàng chờ ${title.toLocaleLowerCase("vi")}`} aria-valuemin={0} aria-valuemax={stage.maxQueue} aria-valuenow={stage.queued}><span style={{ width: `${fill}%` }} /></div>
    <p>Đang chờ <strong>{stage.queued}</strong>/{stage.maxQueue}, đang chạy <strong>{stage.running}</strong>/{stage.capacity}</p>
  </article>;
}

export function QueueStatusPanel() {
  const { status, error } = useQueueStatus();
  return <section className="dashboard-queue" aria-labelledby="dashboard-queue-heading" aria-busy={!status && !error}>
    <div className="dashboard-queue-heading">
      <h2 id="dashboard-queue-heading">Hàng chờ tạo ảnh</h2>
      {status && !error && <p>{time.format(status.at)}</p>}
    </div>
    {error && <p className="dashboard-queue-people dashboard-queue-stale" role="status">{error}{status && ` Đang hiện số liệu lúc ${time.format(status.at)}.`}</p>}
    {status ? <>
      <p className="dashboard-queue-people">{status.pendingAttempts ? <><strong>{status.pendingAttempts}</strong> người đang chờ ảnh</> : "Không có ai đang chờ ảnh"}</p>
      <div className="dashboard-queue-stages">
        <Stage id="queue-portrait" title="Tạo chân dung" stage={status.portrait} />
        <Stage id="queue-cutout" title="Tách nền" stage={status.cutout} />
      </div>
    </> : !error && <p className="dashboard-queue-people">Đang tải…</p>}
  </section>;
}
