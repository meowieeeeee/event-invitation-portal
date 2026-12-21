import { useEffect, useState } from "react";
import { Hourglass } from "lucide-react";

export type QueueWaitNoticeProps = {
  /** Epoch ms when the guest first entered the queue. */
  since: number;
};

const formatElapsed = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000)), minutes = Math.floor(total / 60), seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
};

function useElapsed(since: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  return now - since;
}

/** Shown while the server answers "queue full" and the browser keeps retrying.
 * The ticking clock is aria-hidden so screen readers announce the message once, not every second. */
export function QueueWaitNotice({ since }: QueueWaitNoticeProps) {
  const elapsedMs = useElapsed(since);
  return <div className="campaign-queue" role="status" aria-live="polite">
    <div className="campaign-queue-head">
      <Hourglass className="campaign-queue-icon" size={20} aria-hidden="true" />
      <strong>Bạn đang trong hàng chờ</strong>
      <time className="campaign-queue-timer" aria-hidden="true" dateTime={`PT${Math.max(0, Math.floor(elapsedMs / 1000))}S`}>{formatElapsed(elapsedMs)}</time>
    </div>
    <p>Đang có nhiều người tạo ảnh cùng lúc. Hệ thống tự tiếp tục khi đến lượt bạn.</p>
    <p className="campaign-queue-warning">Đừng tải lại hoặc đóng trang · Lượt tạo không bị trừ</p>
  </div>;
}
