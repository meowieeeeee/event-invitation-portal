const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
export const formatTime = (value?: number) => value ? dateTime.format(value) : "—";
export const formatPercent = (part: number, total: number) => total ? `${Math.floor((part / total) * 100)}%` : "0%";
export const errorText = (error: unknown) => error instanceof Error ? error.message : "Chưa hoàn tất thao tác. Hãy thử lại.";
