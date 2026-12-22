import type { ReactNode } from "react";
import { CircleAlert, Info, LoaderCircle, Trophy } from "lucide-react";
import { PortalError } from "./api";

export type NoticeTone = "error" | "warning" | "info";
export type Notice = { tone: NoticeTone; title?: string; text: string; code?: string };

export const NOT_QUALIFIED_CODE = "NOT_QUALIFIED";
const FALLBACK = "Chưa hoàn tất thao tác. Hãy thử lại.";

/** Maps any thrown value to a display notice; the "not qualified" login result gets its own encouraging tone. */
export function toNotice(error: unknown): Notice {
  const text = error instanceof Error && error.message ? error.message : FALLBACK;
  if (error instanceof PortalError && error.code === NOT_QUALIFIED_CODE) return { tone: "warning", title: "Chưa có tên trong danh sách nhận vé", text, code: error.code };
  return { tone: "error", text };
}

/** Bolds dates like 31/12/2026 so a deadline stands out without changing the wording. */
function emphasizeDates(text: string): ReactNode {
  return text.split(/(\d{1,2}\/\d{1,2}\/\d{4})/).map((part, index) => index % 2 ? <strong key={index}>{part}</strong> : part);
}

type CampaignNoticeProps = { notice: Notice; busy?: boolean; className?: string; children?: ReactNode };

export function CampaignNotice({ notice, busy = false, className = "", children }: CampaignNoticeProps) {
  const Icon = busy ? LoaderCircle : notice.code === NOT_QUALIFIED_CODE ? Trophy : notice.tone === "info" ? Info : CircleAlert;
  const urgent = notice.tone !== "info";
  return <div className={`campaign-notice is-${notice.tone} ${className}`.trim()} role={urgent ? "alert" : "status"} aria-live={urgent ? "assertive" : "polite"}>
    <span className="campaign-notice-icon" aria-hidden="true"><Icon size={18} className={busy ? "spin" : undefined} /></span>
    <div className="campaign-notice-body">
      {notice.title && <strong className="campaign-notice-title">{notice.title}</strong>}
      <p>{emphasizeDates(notice.text)}</p>
      {children}
    </div>
  </div>;
}
