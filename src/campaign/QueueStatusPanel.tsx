import { useCallback } from "react";
import { portal } from "./api";
import { formatDuration } from "./dashboard/format";
import { STAGE_TITLES, stepLevel, type QueueStatus, type QueueStep } from "./queue-status";
import { usePolled } from "./usePolled";

const detail = (step: QueueStep) => step.stage === "queued" ? "Đến lượt thì tự vẽ" : `Tối đa ${step.capacity} ảnh`;
const time = new Intl.DateTimeFormat("vi-VN", { timeStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });

function Step({ step, number }: { step: QueueStep; number: number }) {
  const level = stepLevel(step);
  return <li className={`dashboard-queue-step is-${level}`}>
    <div className="dashboard-queue-title"><span aria-hidden="true">{number}</span><h3>{STAGE_TITLES[step.stage]}</h3><strong>{step.people}<span className="visually-hidden"> người</span></strong></div>
    <div className="dashboard-queue-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.round(step.people / step.capacity * 100))}%` }} /></div>
    <p><span className={level === "high" ? "dashboard-queue-slow" : undefined}>{level === "high" ? "Đang dồn lại" : detail(step)}</span><span>{step.people ? `Lâu nhất ${formatDuration(step.longestMs)}` : "Đang rảnh"}</span></p>
  </li>;
}
/** New guests are turned away at `maxPeople`: warn while there is still time to slow down. */
function Capacity({ steps, maxPeople }: Pick<QueueStatus, "steps" | "maxPeople">) {
  const people = steps.reduce((sum, step) => sum + step.people, 0);
  if (people < maxPeople * .8) return null;
  return <p className="dashboard-queue-note dashboard-queue-full" role="status">{people >= maxPeople ? `Đã đủ ${maxPeople} người. Khách mới đang được báo thử lại sau.` : `Gần đầy: ${people}/${maxPeople} người.`}</p>;
}

export function QueueStatusPanel() {
  const load = useCallback((signal: AbortSignal) => portal.queue(signal), []), { value: status, error } = usePolled(load);
  return <section className="dashboard-queue" aria-labelledby="dashboard-queue-heading" aria-busy={!status && !error}>
    <div className="dashboard-queue-heading">
      <h2 id="dashboard-queue-heading">Đang xử lý</h2>
      {status && <p className="dashboard-queue-lead"><strong>{status.pendingAttempts}</strong> người đang chờ ảnh</p>}
      {status && !error && <p className="dashboard-queue-time">{time.format(status.at)}</p>}
    </div>
    {error && <p className="dashboard-queue-note dashboard-queue-stale" role="status">{error}{status && ` Đang hiện số liệu lúc ${time.format(status.at)}.`}</p>}
    {status ? <>
      <Capacity steps={status.steps} maxPeople={status.maxPeople} />
      <ol className="dashboard-queue-steps">{status.steps.map((step, index) => <Step key={step.stage} step={step} number={index + 1} />)}</ol>
    </> : !error && <p className="dashboard-queue-note">Đang tải…</p>}
  </section>;
}
