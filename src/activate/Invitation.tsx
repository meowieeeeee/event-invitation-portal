import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import {
  Check,
  Copy,
  Download,
  RefreshCw,
  Share2,
  LoaderCircle,
  Search,
  Mail,
} from "lucide-react";
import { getInvite, listInvites, patchInvite, saveInvite } from "./db";
import {
  CampaignLayout,
  ImageBlob,
  ErrorMessage,
} from "./ui";
import { useActivate } from "./context";
import { ImagePreview } from "./ImagePreview";
import { generatePortrait } from "./ai";
import { CONCEPTS } from "./concepts";
import {
  invitationURL,
  publishInvite,
  withPortrait,
  upgradeInviteDesign,
} from "./render";
import { download } from "./images";
import { OUTFITS, POSES, type Invite } from "./types";

export function useInvitation(id: string) {
  const backgroundRevision = useActivate().ai.backgroundRevision;
  const [invite, setInvite] = useState<Invite>(),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true,
      seq = 0;
    const load = () => {
      const n = ++seq;
      void getInvite(id)
        .then((v) => (v ? v.employeeId ? v : upgradeInviteDesign(v) : undefined))
        .then((v) => {
          if (active && n === seq) {
            setInvite(v);
            setLoaded(true);
          }
        })
        .catch(() => {
          if (active) {
            setError("Không đọc được thiệp trên máy chủ.");
            setLoaded(true);
          }
        });
    };
    load();
    window.addEventListener("activate-data", load);
    return () => {
      active = false;
      window.removeEventListener("activate-data", load);
    };
  }, [id, backgroundRevision]);
  return { invite, setInvite, loaded, error };
}
export default function InvitationPage() {
  const { id = "" } = useParams(),
    { invite, setInvite, loaded, error: loadError } = useInvitation(id),
    { ai, aiReady, aiError, openConfig } = useActivate();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [showOriginal, setShowOriginal] = useState(false),
    [rsvpBusy, setRsvpBusy] = useState(false);
  if (!loaded)
    return (
      <CampaignLayout>
        <p role="status">Đang mở thiệp…</p>
      </CampaignLayout>
    );
  if (!invite)
    return (
      <CampaignLayout>
        <section className="content-panel empty-state">
          <h1>Không tìm thấy thiệp</h1>
          <p>
            {loadError ||
              "Thiệp không tồn tại trên máy chủ sự kiện này. Hãy kiểm tra lại đường dẫn."}
          </p>
          <Link to="/create" className="primary-button">
            Tạo thiệp mời
          </Link>
        </section>
      </CampaignLayout>
    );
  if (invite.employeeId) return <Navigate to="/employee/result" replace />;
  const record = invite,
    dirty =
      record.issued?.revision !== record.revision ||
      record.portraitVersion !== record.sourceVersion,
    canApprove =
      !!record.portrait &&
      !!record.preview &&
      record.portraitVersion === record.sourceVersion;
  const card = dirty ? record.preview : record.issued?.card,
    filename = `activate-${record.name.replace(/\s+/g, "-").slice(0, 80)}`;
  async function regenerate() {
    if (busy || !aiReady) return;
    setBusy(true);
    setError("");
    try {
      const next = await withPortrait(
        record,
        await generatePortrait(record.original, record.background, ai),
      );
      await saveInvite(next);
      setInvite(next);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Tạo lại chưa thành công. Bản xem trước trước đó vẫn được giữ.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function respond(value: "yes" | "no") {
    if (rsvpBusy) return;
    setRsvpBusy(true);
    setError("");
    try {
      setInvite(await patchInvite(record.id, { rsvp: value }));
    } catch {
      setError("Chưa lưu được xác nhận tham dự. Hãy thử lại.");
    } finally {
      setRsvpBusy(false);
    }
  }
  async function publish() {
    if (busy || !canApprove) return;
    setBusy(true);
    setError("");
    try {
      const latest = await getInvite(record.id);
      if (!latest) throw new Error("Không tìm thấy thiệp.");
      setInvite(await publishInvite(latest));
      setStatus("Đã phát hành thiệp. Bạn có thể tải PNG và xác nhận tham dự.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Chưa phát hành được thiệp.");
    } finally {
      setBusy(false);
    }
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(invitationURL(record.id));
      setStatus("Đã sao chép link thiệp.");
    } catch {
      setStatus("Hãy chọn và sao chép link trong ô bên dưới.");
    }
  }
  async function share() {
    if (!record.issued) return;
    const file = new File([record.issued.card], `${filename}.png`, {
      type: "image/png",
    });
    try {
      if (navigator.canShare?.({ files: [file] }))
        await navigator.share({
          files: [file],
          title: `Thiệp mời ${record.name}`,
        });
      else {
        download(file, file.name);
        setStatus("Đã tải PNG để chia sẻ từ thiết bị.");
      }
    } catch (e) {
      if (!(e instanceof Error && e.name === "AbortError"))
        setStatus("Chưa chia sẻ được. Bạn vẫn có thể tải thiệp PNG.");
    }
  }
  return (
    <CampaignLayout>
      <h1 className="page-title">
        {record.issued && !dirty ? "Thiệp mời của bạn" : "Xem trước thiệp mời"}
      </h1>
      <div className="result-stage">
        <div className="invitation-art">
          {card ? (
            <ImagePreview blob={card} alt={`Thiệp mời ${record.name}`} />
          ) : (
            <p>Hãy tạo lại chân dung để xem thiệp.</p>
          )}
        </div>
        <aside className={`original-compare ${showOriginal ? "is-open" : ""}`}>
          <h2>Ảnh gốc</h2>
          <ImagePreview blob={record.original} alt={`Ảnh gốc ${record.name}`} />
          <p>Đối chiếu khuôn mặt, kính, kiểu tóc và bàn tay trước khi duyệt.</p>
          <p className="field-help">
            Mục tiêu giữ diện mạo khoảng 90%, cần duyệt bằng mắt; không có điểm
            giống tự động.
          </p>
        </aside>
      </div>
      <div className="result-controls">
        <button
          className="text-button original-toggle"
          onClick={() => setShowOriginal(!showOriginal)}
          aria-expanded={showOriginal}
        >
          {showOriginal ? "Ẩn ảnh gốc" : "Xem ảnh gốc"}
        </button>
        {record.demo && (
          <p className="demo-notice">
            Chân dung demo: dùng ảnh gốc đã crop, chưa tạo hình bằng AI.
          </p>
        )}
        {record.selection && (
          <p className="selection-note">
            {record.demo ? "Cấu hình khi dùng AI" : "Chân dung đã tạo"}:{" "}
            {CONCEPTS[record.selection.concept ?? "business"].label} ·{" "}
            {OUTFITS[record.selection.outfit]} · {POSES[record.selection.pose]}
          </p>
        )}
        {record.portraitVersion !== record.sourceVersion && (
          <p className="notice">
            Ảnh gốc đã thay đổi. Bấm Tạo lại để duyệt đúng chân dung mới.
          </p>
        )}
        {!record.demo && record.portrait && !record.portraitSource && (
          <p className="field-help">
            Nếu chân dung cũ bị khuyết mặt hoặc tóc, bấm Tạo lại để tạo ảnh đầy
            đủ.
          </p>
        )}
        <p className="field-help">Tạo lại sẽ dùng concept {CONCEPTS[ai.concept ?? "business"].label} hiện tại và giữ nền của thiệp này. Bản đã phát hành chỉ đổi sau khi duyệt lại.</p>
        <ErrorMessage>{error || aiError}</ErrorMessage>
        {error && /cấu hình/i.test(error) && (
          <button className="text-button" onClick={openConfig}>
            Mở cấu hình demo
          </button>
        )}
        {status && (
          <p role="status" className="success-message">
            {status}
          </p>
        )}
        <div className="action-row">
          {dirty ? (
            <button
              className="primary-button"
              disabled={busy || !canApprove}
              onClick={() => void publish()}
            >
              {busy ? (
                <LoaderCircle size={18} className="spin" />
              ) : (
                <Check size={18} />
              )}
              Duyệt và phát hành
            </button>
          ) : (
            <button
              className="primary-button"
              onClick={() => download(record.issued!.card, `${filename}.png`)}
            >
              <Download size={18} />
              Tải thiệp
            </button>
          )}
        </div>
        <div className="secondary-actions">
          <button disabled={busy || !aiReady} onClick={() => void regenerate()}>
            {busy ? (
              <LoaderCircle size={15} className="spin" />
            ) : (
              <RefreshCw size={15} />
            )}{" "}
            {busy ? "Đang tạo chân dung…" : "Tạo lại"}
          </button>
          {record.issued && (
            <button onClick={() => void share()}>
              <Share2 size={15} />
              Chia sẻ PNG
            </button>
          )}
        </div>
        {record.issued && (
          <section
            className="issued-tools"
            aria-label="Thao tác với thiệp đã phát hành"
          >
            <div className="rsvp-row">
              <h2>Xác nhận tham dự</h2>
              <div>
                <button
                  aria-pressed={record.rsvp === "yes"}
                  disabled={rsvpBusy}
                  className={record.rsvp === "yes" ? "selected-button" : ""}
                  onClick={() => void respond("yes")}
                >
                  Tôi sẽ tham dự
                </button>
                <button
                  aria-pressed={record.rsvp === "no"}
                  disabled={rsvpBusy}
                  className={record.rsvp === "no" ? "selected-button" : ""}
                  onClick={() => void respond("no")}
                >
                  Tôi chưa thể tham dự
                </button>
              </div>
              <p role="status">
                {rsvpBusy
                  ? "Đang lưu phản hồi…"
                  : record.rsvp === "yes"
                    ? "Đã xác nhận tham dự."
                    : record.rsvp === "no"
                      ? "Đã lưu phản hồi chưa tham dự."
                      : "Bạn chưa xác nhận tham dự."}
              </p>
            </div>
            <div className="link-tools">
              <label htmlFor="invite-link">Link mở lại thiệp</label>
              <div>
                <input
                  id="invite-link"
                  value={invitationURL(record.id)}
                  readOnly
                  onFocus={(e) => e.target.select()}
                />
                <button
                  aria-label="Sao chép link"
                  onClick={() => void copyLink()}
                >
                  <Copy size={17} />
                </button>
              </div>
            </div>
          </section>
        )}
      </div>
    </CampaignLayout>
  );
}
export function InvitationList() {
  const backgroundRevision = useActivate().ai.backgroundRevision;
  const [records, setRecords] = useState<Invite[]>([]),
    [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const search = query
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLocaleLowerCase("vi");
  const visible = records.filter((r) => {
    const text = `${r.issued?.name ?? r.name} ${r.issued?.agency ?? r.agency}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLocaleLowerCase("vi");
    return (
      text.includes(search) &&
      (filter === "all" || (filter === "issued" ? !!r.issued : !r.issued))
    );
  });
  const load = useCallback(() => {
    void listInvites().then((v) => {
      setRecords(v);
      setLoaded(true);
    });
  }, [backgroundRevision]);
  useEffect(() => {
    load();
    window.addEventListener("activate-data", load);
    return () => window.removeEventListener("activate-data", load);
  }, [load]);
  return (
    <CampaignLayout>
      <section className="content-panel invite-list">
        <div className="section-heading">
          <h1>Thiệp của tôi</h1>
          <Link to="/create" className="text-button">
            Tạo thiệp mới
          </Link>
        </div>
        {records.length > 0 && (
          <div className="collection-toolbar">
            <label className="collection-search">
              <Search size={16} aria-hidden="true" />
              <input
                aria-label="Tìm thiệp theo tên hoặc công ty"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm tên khách mời hoặc công ty"
                type="search"
              />
            </label>
            <select
              aria-label="Lọc trạng thái thiệp"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="draft">Bản nháp</option>
              <option value="issued">Đã phát hành</option>
            </select>
          </div>
        )}
        {!loaded ? (
          <p role="status">Đang mở danh sách…</p>
        ) : !records.length ? (
          <div className="collection-empty">
            <Mail size={36} strokeWidth={1.3} aria-hidden="true" />
            <p>Chưa có thiệp trong sự kiện này.</p>
            <Link to="/create" className="primary-button">
              Tạo thiệp đầu tiên
            </Link>
          </div>
        ) : !visible.length ? (
          <div className="collection-empty">
            <Search size={32} strokeWidth={1.3} aria-hidden="true" />
            <p>Không tìm thấy thiệp phù hợp.</p>
            <button
              className="text-button"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              Xóa bộ lọc
            </button>
          </div>
        ) : (
          <ul>
            {visible.map((r) => (
              <li key={r.id}>
                <ImageBlob
                  blob={r.issued?.portrait ?? r.portrait ?? r.original}
                  alt={r.name}
                />
                <div>
                  <strong>{r.issued?.name ?? r.name}</strong>
                  <span>{r.issued?.agency ?? r.agency}</span>
                  <small>
                    {r.issued ? "Đã phát hành" : "Bản nháp"}
                    {r.demo ? " · Chân dung demo" : ""}
                  </small>
                </div>
                <Link to={`/invitations/${r.id}`}>Mở thiệp →</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </CampaignLayout>
  );
}
