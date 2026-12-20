import { useEffect, useRef, useState } from "react";
import { Upload, ScanLine, MonitorUp, LoaderCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { CampaignLayout, ErrorMessage, ImageBlob } from "./ui";
import { decodeQR } from "./qr";
import { getInvite } from "./db";
import {
  displayAgent,
  clearLed,
  subscribeLed,
  resolveQR,
  isLedPending,
  isLedActive,
} from "./led-bus";
import { DEFAULT_SETTINGS, type Invite, type LedState } from "./types";
import { ledScene, LED_CAPACITY, LED_QUEUE_DELAY } from "./led-state";

export default function Kiosk() {
  const settings = DEFAULT_SETTINGS;
  const [qrImage, setQrImage] = useState<File>(),
    [error, setError] = useState(""),
    [processing, setProcessing] = useState(false),
    [agent, setAgent] = useState<Invite>(),
    [display, setDisplay] = useState<LedState>(),
    [ack, setAck] = useState(false),
    [displayError, setDisplayError] = useState(""),
    [now, setNow] = useState(Date.now());
  const busy = useRef(false),
    last = useRef("");
  useEffect(() => {
    const unsubscribe = subscribeLed(
      ({ state, ack: confirmation }) => {
        setDisplay(state);
        const matching = !!state && confirmation?.id === state.id;
        setAck(!!matching && !confirmation?.error);
        setDisplayError(matching ? (confirmation?.error ?? "") : "");
      },
      () =>
        setDisplayError("Không đọc được trạng thái LED. Hãy tải lại trang."),
    );
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, []);
  async function fromFile(file?: File) {
    if (!file || busy.current) return;
    busy.current = true;
    setProcessing(true);
    setError("");
    setQrImage(undefined);
    try {
      const payload = await decodeQR(file);
      setQrImage(file);
      if (last.current === payload)
        throw new Error(
          "Mã này đã được đọc. Bấm Hiển thị lại trên LED để gửi lại hoặc Đọc mã tiếp theo.",
        );
      const invite = await resolveQR(payload);
      setAck(false);
      setDisplayError("");
      const state = await displayAgent(invite.id, settings);
      last.current = payload;
      setAgent(invite);
      setDisplay((current) => (current?.id === state.id ? current : state));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Không đọc được QR từ ảnh thiệp.",
      );
    } finally {
      busy.current = false;
      setProcessing(false);
    }
  }
  function next() {
    setQrImage(undefined);
    last.current = "";
    setAgent(undefined);
    setError("");
  }
  async function resend() {
    const id = agent?.id ?? display?.invitationId;
    if (!id || busy.current) return;
    busy.current = true;
    setProcessing(true);
    setError("");
    setDisplayError("");
    setAck(false);
    try {
      const invite = await getInvite(id);
      if (!invite?.issued)
        throw new Error("Không tìm thấy thiệp đã phát hành.");
      const state = await displayAgent(id, settings);
      setAgent(invite);
      setDisplay((current) => (current?.id === state.id ? current : state));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Chưa gửi được lên LED.");
    } finally {
      busy.current = false;
      setProcessing(false);
    }
  }
  async function resetLed() {
    if (busy.current) return;
    busy.current = true;
    setProcessing(true);
    setError("");
    setDisplayError("");
    setAck(false);
    try {
      const state = await clearLed(settings);
      setDisplay((current) => (current?.id === state.id ? current : state));
      next();
    } catch {
      setError("Chưa đưa được LED về cảnh chờ. Hãy thử lại.");
    } finally {
      busy.current = false;
      setProcessing(false);
    }
  }
  const active = isLedActive(display, now),
    pending = isLedPending(display);
  const scene = ledScene(display, now);
  const selected = agent?.id ?? display?.invitationId;
  const queuePosition = scene.queue.findIndex(
    (p) => p.invitationId === selected,
  );

  return (
    <CampaignLayout>
      <section className="content-panel kiosk-panel">
        <div className="section-heading">
          <h1>Quét thiệp, kích hoạt khoảnh khắc</h1>
          <Link
            className="text-button"
            to="/led"
            target="_blank"
            rel="noopener"
          >
            <MonitorUp size={17} />
            Mở màn hình LED
          </Link>
        </div>
        <p className="kiosk-instruction">
          Chọn ảnh thiệp đã phát hành để đọc mã QR và thêm avatar vào LED.
        </p>
        <div className="kiosk-layout">
          <div className="qr-reader" aria-busy={processing}>
            {qrImage ? (
              <ImageBlob
                blob={qrImage}
                alt="Thiệp đang đọc QR"
                className="qr-image-preview"
              />
            ) : (
              <ScanLine size={64} strokeWidth={1.3} aria-hidden="true" />
            )}
            <h2>Đọc mã QR trên thiệp</h2>
            <p className="field-help">
              Chọn ảnh PNG hoặc JPG có mã QR rõ nét. Hệ thống sẽ tìm đúng hồ sơ
              và đưa avatar đã duyệt lên LED.
            </p>
            <label
              className="file-button qr-file-button"
              aria-disabled={processing}
            >
              {processing ? (
                <>
                  <LoaderCircle className="spin" size={18} />
                  Đang đọc QR…
                </>
              ) : (
                <>
                  <Upload size={18} />
                  Đọc QR từ PNG
                </>
              )}
              <input
                type="file"
                aria-label="Đọc QR từ PNG"
                accept="image/png,image/jpeg"
                disabled={processing}
                onChange={(e) => {
                  void fromFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            {qrImage && <p className="qr-file-name">Đã chọn: {qrImage.name}</p>}
            <ErrorMessage>{error}</ErrorMessage>
          </div>
          <div className="scan-feedback">
            <h2>Trạng thái hiển thị</h2>
            <p className={`led-ack ${ack ? "acknowledged" : ""}`} role="status">
              {display?.invitationId
                ? displayError
                  ? "LED chưa hiển thị được avatar"
                  : queuePosition >= 0
                    ? `Avatar đang chờ lượt ${queuePosition + 1}`
                    : pending
                      ? "Đã đọc QR; đang chờ LED xác nhận"
                      : active
                        ? ack
                          ? "LED đã nhận lượt hiển thị"
                          : "Đã gửi; đang chờ LED xác nhận"
                        : ack
                          ? "LED đang chờ Agent"
                          : "Chưa có phản hồi từ LED. Mở màn LED cùng địa chỉ sự kiện."
                : ack
                  ? "LED đã về cảnh chờ"
                  : "LED đang chờ Agent"}
            </p>
            <div
              className="led-roster-status"
              aria-label="Số lượng avatar và hàng đợi"
            >
              <p>
                Trên LED:{" "}
                <strong>
                  {scene.visible.length}/{LED_CAPACITY} avatar
                </strong>
              </p>
              <p>
                Đang chờ: <strong>{scene.queue.length} avatar</strong>
              </p>
              {scene.queue.length > 0 && (
                <p role="status">
                  {scene.nextAt !== undefined
                    ? `Avatar tiếp theo sau ${Math.max(0, Math.ceil((scene.nextAt - now) / 1000))} giây`
                    : "Đang chờ LED sẵn sàng để bắt đầu lượt 10 giây."}
                </p>
              )}
            </div>
            {agent && (
              <div className="scanned-agent">
                <ImageBlob
                  blob={agent.issued?.portrait}
                  alt={`Chân dung đã duyệt ${agent.issued?.name}`}
                />
                <strong>{agent.issued?.name}</strong>
                <span>{agent.issued?.agency}</span>
              </div>
            )}
            <ErrorMessage>{displayError}</ErrorMessage>
            <p className="field-help">
              LED giữ tối đa {LED_CAPACITY} avatar. Khi đầy, mỗi{" "}
              {LED_QUEUE_DELAY / 1000} giây avatar tiếp theo thay người xuất
              hiện lâu nhất.
            </p>
            <div className="secondary-actions">
              <button disabled={processing} onClick={next}>
                Đọc mã tiếp theo
              </button>
              {display?.invitationId && (
                <button disabled={processing} onClick={() => void resend()}>
                  Hiển thị lại trên LED
                </button>
              )}
              <button disabled={processing} onClick={() => void resetLed()}>
                Đưa LED về cảnh chờ
              </button>
            </div>
            <p className="field-help">
              Mở Kiosk và LED cùng địa chỉ máy chủ sự kiện. QR
              chỉ tra được thiệp đã phát hành trong dữ liệu demo này.
            </p>
          </div>
        </div>
      </section>
    </CampaignLayout>
  );
}
