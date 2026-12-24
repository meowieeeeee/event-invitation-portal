const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
export const formatTime = (value?: number) => value ? dateTime.format(value) : "—";
export function formatDuration(ms: number) {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} giây` : `${Math.floor(seconds / 60)} phút ${seconds % 60} giây`;
}
const twoDecimals = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Rounded down, so 100,00% appears only when everyone is counted. */
export const formatPercent = (part: number, total: number) => `${twoDecimals.format(total ? Math.floor((part * 10_000) / total) / 100 : 0)}%`;
export const errorText = (error: unknown) => error instanceof Error ? error.message : "Chưa hoàn tất thao tác. Hãy thử lại.";
