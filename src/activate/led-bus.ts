import { uuid } from "./uuid";
import {
  saveLed,
  getInvite,
  findByCode,
  getLedSnapshot,
  confirmLed,
  enqueueLed,
} from "./db";
import {
  CAMPAIGN,
  type LedState,
  type LedSnapshot,
  type PublicSettings,
} from "./types";
export const ledChannel =
  typeof BroadcastChannel === "undefined"
    ? undefined
    : new BroadcastChannel("activate-led-v1");
const localEvent = "activate-led";
function notify(type: "display" | "ack", snapshot: LedSnapshot) {
  ledChannel?.postMessage({ type, ...snapshot });
  window.dispatchEvent(new Event(localEvent));
}
export function isLedPending(state?: LedState) {
  if (state?.scene)
    return state.scene.visible.length > 0 && state.startedAt === undefined;
  return (
    !!state?.invitationId &&
    state.duration !== undefined &&
    state.startedAt === undefined
  );
}
export function isLedActive(state: LedState | undefined, now = Date.now()) {
  if (state?.scene) return state.scene.visible.length > 0;
  return (
    !!state?.invitationId && (isLedPending(state) || state.expiresAt > now)
  );
}
// BroadcastChannel wakes the reader quickly. SQLite on the server is authoritative; polling
// and focus recovery cover dropped messages and tabs opened after a QR scan.
export function subscribeLed(
  onSnapshot: (snapshot: LedSnapshot) => void,
  onError?: (error: unknown) => void,
) {
  let active = true,
    reading = false,
    queued = false;
  async function refresh() {
    if (!active) return;
    if (reading) {
      queued = true;
      return;
    }
    reading = true;
    try {
      const snapshot = await getLedSnapshot();
      if (active && !queued) onSnapshot(snapshot);
    } catch (e) {
      if (active) onError?.(e);
    } finally {
      reading = false;
      if (queued) {
        queued = false;
        void refresh();
      }
    }
  }
  const wake = () => {
    void refresh();
  };
  ledChannel?.addEventListener("message", wake);
  window.addEventListener(localEvent, wake);
  window.addEventListener("focus", wake);
  window.addEventListener("pageshow", wake);
  document.addEventListener("visibilitychange", wake);
  const timer = window.setInterval(wake, 750);
  wake();
  return () => {
    active = false;
    window.clearInterval(timer);
    ledChannel?.removeEventListener("message", wake);
    window.removeEventListener(localEvent, wake);
    window.removeEventListener("focus", wake);
    window.removeEventListener("pageshow", wake);
    document.removeEventListener("visibilitychange", wake);
  };
}
export async function resolveQR(payload: string) {
  let parsed: { v?: number; event?: string; invitation?: string };
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new Error("QR không hợp lệ. Hãy quét QR trên thiệp của chiến dịch.");
  }
  if (
    !parsed ||
    parsed.v !== 2 ||
    typeof parsed.event !== "string" ||
    typeof parsed.invitation !== "string"
  )
    throw new Error("QR sai định dạng thiệp mời.");
  if (parsed.event !== CAMPAIGN.id) throw new Error("QR thuộc sự kiện khác.");
  const invite = await findByCode(parsed.invitation);
  if (!invite?.issued)
    throw new Error(
      "Thiệp chưa phát hành hoặc không có trên máy chủ.",
    );
  if (!invite.issued.portrait?.size)
    throw new Error("Thiệp đã phát hành thiếu chân dung được duyệt.");
  return invite;
}
export async function displayAgent(
  invitationId: string,
  settings: PublicSettings,
) {
  const invite = await getInvite(invitationId);
  if (!invite?.issued?.portrait?.size)
    throw new Error(
      "Cần thiệp đã phát hành có chân dung được duyệt để hiển thị LED.",
    );
  const state = await enqueueLed(invitationId, settings);
  notify("display", { state });
  return state;
}
export async function clearLed(settings: PublicSettings) {
  const state: LedState = {
    id: uuid(),
    invitationId: null,
    createdAt: Date.now(),
    expiresAt: 0,
    width: settings.ledWidth,
    height: settings.ledHeight,
    scene: { visible: [], queue: [] },
  };
  await saveLed(state);
  notify("display", { state });
  return state;
}
export async function acknowledge(state: LedState, error?: string) {
  const snapshot = await confirmLed(state.id, error);
  if (snapshot) notify("ack", snapshot);
  return snapshot;
}
