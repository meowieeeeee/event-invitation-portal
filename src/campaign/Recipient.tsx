import { useEffect, useRef, useState, type ReactNode } from "react";
import { CampaignNotice, toNotice, type Notice } from "./CampaignNotice";
import { ArrowDown, Download, Eye, LoaderCircle, LogOut, RefreshCw, SunMedium, UserRound } from "lucide-react";
import { compactPhoto, MAX_PORTRAIT_SIZE, validateImage } from "../activate/images";
import { SavedImagePreview } from "../activate/ImagePreview";
import type { Employee } from "../activate/employees/types";
import { GENERATION_LIMIT } from "../activate/employees/types";
import { portal } from "./api";
import { QueueWaitNotice } from "./QueueWaitNotice";
import { GenerationQuota } from "./GenerationQuota";
import { CAMPAIGN_ASSETS, LOCATIONS } from "./locations";
import { followInvitation, invitationStatus, submitInvitation } from "./follow-invitation";
import type { RunningJob } from "./invitation-job";
import { PosePicker } from "./PosePicker";
import { LocationPicker } from "./LocationPicker";
import type { EventLocation } from "./locations";
import type { GenerationPose } from "../activate/types";
import { uuid } from "../activate/uuid";
import type { InvitationCard, InvitationThumbnail } from "./saved-card";
import { RecipientGallery } from "./RecipientGallery";
import { canSaveToPhotos, saveInvitation } from "./save-invitation";
import { useFullImage, type FullImage } from "./useFullImage";
import "./campaign.css";

export function CampaignFrame({ children, login = false }: { children: ReactNode; login?: boolean }) {
  return <main className={`campaign-screen ${login ? "campaign-login" : ""}`}><section className="campaign-stage">
    <header className="campaign-hero">
      <img src={CAMPAIGN_ASSETS.background} alt="Manulife · Kỷ nguyên xanh · Stronger Faster Better" fetchPriority="high" />
      {/* The login screen has no scroll CTA: the sign-in form sits right below the hero. */}
      {!login && <button type="button" className="campaign-scroll" onClick={event => {
        const form = event.currentTarget.closest(".campaign-stage")?.querySelector(".campaign-form");
        form?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
      }}><ArrowDown size={18} strokeWidth={2.5} aria-hidden="true" />Tạo thư mời của bạn<ArrowDown size={18} strokeWidth={2.5} aria-hidden="true" /></button>}
    </header>
    <span className="visually-hidden">Manulife · Kỷ nguyên xanh · Stronger Faster Better</span>
    {children}
  </section></main>;
}
const STAGE_TEXT: Record<RunningJob["stage"], string> = {
  identity: "Đang kiểm tra ảnh…", queued: "Đang tạo chân dung của bạn…", portrait: "Đang tạo chân dung của bạn…",
  cutout: "Đang hoàn thiện chân dung…", compose: "Đang ghép thư mời…",
};
/** A short wait is not worth a queue notice. */
const QUEUE_NOTICE_MS = 4_000;

/** The card is on screen at once; its full PNG arrives in the background and unlocks this button. */
function SaveButton({ full, filename, disabled }: { full: FullImage; filename: string; disabled: boolean }) {
  const { blob, percent, failed, retry } = full;
  if (failed) return <button type="button" className="campaign-download" onClick={retry}><RefreshCw size={18} />Thử tải lại</button>;
  if (!blob) return <button type="button" className="campaign-download" disabled aria-busy="true"><LoaderCircle size={18} className="spin" />{percent === undefined ? "Đang tải ảnh…" : `Đang tải ảnh ${percent}%`}</button>;
  return <button type="button" className="campaign-download" disabled={disabled} onClick={() => void saveInvitation(blob, filename)}><Download size={18} />Tải thư mời</button>;
}

export default function Recipient() {
  const [employee, setEmployee] = useState<Employee>();
  const [checkingSession, setCheckingSession] = useState(true), [signingIn, setSigningIn] = useState(false);
  const [username, setUsername] = useState(""), [password, setPassword] = useState("");
  const [toPhotos] = useState(canSaveToPhotos); // iPhone/Android: share sheet → "Lưu hình ảnh"
  const [name, setName] = useState(""), [agencyName, setAgencyName] = useState(""), [agencyCode, setAgencyCode] = useState("");
  const [pose, setPose] = useState<GenerationPose>("stronger"), [location, setLocation] = useState<EventLocation>();
  const [original, setOriginal] = useState<Blob>(), [fileName, setFileName] = useState("");
  const [card, setCard] = useState<InvitationCard>(), [showResult, setShowResult] = useState(false);
  const full = useFullImage(showResult ? card?.full : undefined);
  const [busy, setBusy] = useState(false), [checkingImage, setCheckingImage] = useState(false);
  const [choosing, setChoosing] = useState(false), [opening, setOpening] = useState(false);
  const [error, setError] = useState<Notice>(), [status, setStatus] = useState("");
  /** Set while the job waits for its turn at the AI; drives the waiting timer. */
  const [queuedSince, setQueuedSince] = useState<number>();
  const creating = useRef(false), watching = useRef<AbortController>(undefined), active = useRef(true), uploading = useRef(0), signing = useRef(false);
  useEffect(() => { active.current = true; document.title = "Nhận thư mời · Manulife 2027"; return () => { active.current = false; watching.current?.abort(); }; }, []);
  function fillEmployee(person: Employee) {
    setEmployee(person); setName(person.name); setAgencyName(person.agencyName ?? ""); setAgencyCode(person.code); setLocation(person.location);
  }
  useEffect(() => {
    let mounted = true;
    void portal.session().then(session => { if (mounted && session.employee) fillEmployee(session.employee); })
      .catch(error => { if (mounted) setError(toNotice(error)); }).finally(() => { if (mounted) setCheckingSession(false); });
    return () => { mounted = false; };
  }, []);
  useEffect(() => {
    if (!employee?.id || busy) return;
    let mounted = true, reading = false;
    const id = employee.id;
    async function refresh() {
      if (reading) return; reading = true;
      try {
        const current = await portal.employee(id);
        if (!mounted || !current) return;
        setEmployee(current);
        // Signing in never downloads the received card; only an open result screen follows the selection.
        if (showResult && current.selectedId && current.selectedId !== card?.id) {
          const image = await portal.card(current.selectedId);
          if (mounted && image) { setCard(image); setOriginal(undefined); }
        }
      } catch (error) { if (mounted) setError(toNotice(error)); }
      finally { reading = false; }
    }
    void refresh(); const timer = window.setInterval(() => void refresh(), 5000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [employee?.id, busy, card?.id, showResult]);
  /** Loads the received card on demand, when the guest asks to see it. */
  async function openReceived() {
    if (opening) return;
    setError(undefined);
    if (card && (busy || card.id === employee?.selectedId)) { setShowResult(true); return; }
    if (!employee?.selectedId) return;
    setOpening(true);
    try {
      const image = await portal.card(employee.selectedId);
      if (!image) throw new Error("Không tìm thấy thư mời đã nhận. Hãy thử lại.");
      if (active.current) { setCard(image); setShowResult(true); }
    } catch (error) { if (active.current) setError(toNotice(error)); }
    finally { if (active.current) setOpening(false); }
  }
  async function logout() {
    try {
      await portal.logout("employee"); setEmployee(undefined); setCard(undefined); setShowResult(false); setOriginal(undefined);
      setUsername(""); setPassword(""); setName(""); setAgencyName(""); setAgencyCode(""); setLocation(undefined); setFileName(""); setError(undefined); setStatus("");
    } catch (error) { setError(toNotice(error)); }
  }
  async function choose(image: InvitationThumbnail) {
    if (!employee || choosing) return;
    setChoosing(true); setError(undefined);
    try {
      await portal.select(employee.id, image.id);
      const [saved, person] = await Promise.all([portal.card(image.id), portal.employee(employee.id)]);
      if (active.current) { setCard(saved); setEmployee(person); setOriginal(undefined); setFileName(""); }
    } catch (error) { if (active.current) setError(toNotice(error)); }
    finally { if (active.current) setChoosing(false); }
  }
  /** Back to the form with the photo of the card on screen, unless the guest already picked one. */
  function createAnother() {
    setShowResult(false); setError(undefined);
    if (original || !card) return;
    const picks = uploading.current;
    void card.original().then(photo => { if (active.current && uploading.current === picks) setOriginal(chosen => chosen ?? photo); })
      .catch(() => {}); // The guest can simply choose a photo again.
  }
  /** Shows the progress of the job on the server, then its result. Leaving the page only stops the watching. */
  async function follow(person: Employee, signal: AbortSignal) {
    const result = await followInvitation(job => {
      setStatus(STAGE_TEXT[job.stage]);
      setQueuedSince(since => job.stage === "queued" && job.stageMs > QUEUE_NOTICE_MS ? since ?? Date.now() - job.stageMs : undefined);
    }, signal);
    if (result.state === "none") throw new Error("Máy chủ vừa khởi động lại nên lượt tạo bị dừng. Lượt đã được hoàn lại, hãy thử lại.");
    if (result.state === "failed") throw new Error(result.error);
    setQueuedSince(undefined); setStatus("Đang mở thư mời…");
    const [image, current] = await Promise.all([portal.card(result.invitationId), portal.employee(person.id)]);
    if (signal.aborted) return;
    setEmployee(current); setStatus("");
    if (image) { setCard(image); setShowResult(true); }
  }
  async function watch(person: Employee, begin?: () => Promise<unknown>) {
    if (creating.current) return;
    const controller = watching.current = new AbortController();
    creating.current = true; setBusy(true); setError(undefined);
    try { await begin?.(); await follow(person, controller.signal); }
    catch (error) {
      if (controller.signal.aborted) return;
      setError(toNotice(error)); setStatus("");
      const current = await portal.employee(person.id).catch(() => undefined);
      if (current && !controller.signal.aborted) setEmployee(current);
    } finally {
      creating.current = false;
      if (!controller.signal.aborted) { setBusy(false); setQueuedSince(undefined); }
    }
  }
  async function receive() {
    if (!employee || !location || !original) return;
    await watch(employee, () => { setStatus("Đang gửi ảnh…"); return submitInvitation({ requestId: uuid(), pose, agencyName, location }, original); });
  }
  // The page was reloaded, or opened on another device, while the server is still working: pick the job up again.
  const unfinished = !busy && (employee?.pending ?? 0) > 0;
  useEffect(() => {
    if (!unfinished || !employee) return;
    let mounted = true;
    void invitationStatus().then(status => { if (mounted && status.state === "running") void watch(employee); }).catch(() => {}); // The 5 s refresh asks again.
    return () => { mounted = false; };
  }, [unfinished, employee]);
  if (checkingSession) return <CampaignFrame login><div className="campaign-loading" role="status"><LoaderCircle className="spin" />Đang mở thư mời…</div></CampaignFrame>;
  if (!employee) return <CampaignFrame login>
    <h1 className="visually-hidden">Đăng nhập nhận thư mời</h1>
    <form className="campaign-form campaign-access-form" onSubmit={event => {
      event.preventDefault(); if (signing.current) return; signing.current = true; setSigningIn(true); setError(undefined);
      void portal.login("employee", username, password).then(session => { if (session.employee) { fillEmployee(session.employee); setPassword(""); } })
        .catch(error => setError(toNotice(error))).finally(() => { signing.current = false; setSigningIn(false); });
    }}>
      <div className="campaign-form-panel"><h2>Đăng nhập nhận thư mời</h2>
        <label className="campaign-field"><span>Mã đại lý</span><input name="username" autoComplete="username" placeholder="Nhập mã đại lý" value={username} onChange={event => setUsername(event.target.value)} required maxLength={64} disabled={signingIn} /></label>
        <label className="campaign-field"><span>Mật khẩu</span><input name="password" type="password" autoComplete="current-password" placeholder="Nhập mật khẩu" value={password} onChange={event => setPassword(event.target.value)} required maxLength={128} disabled={signingIn} /></label>
        {error && <CampaignNotice notice={error} />}
      </div><button className="campaign-submit" disabled={signingIn}>{signingIn ? "Đang đăng nhập…" : "Đăng nhập"}</button>
    </form>
  </CampaignFrame>;
  const locked = { location: !!employee.location };
  const limit = employee.limit ?? GENERATION_LIMIT, remaining = Math.max(0, limit - employee.generated - employee.pending);
  if (showResult && card) return <main className="campaign-screen campaign-result-screen"><section className="campaign-result">
    <h1 className="visually-hidden">Thư mời của {card.name}</h1>
    {/* One screen: centered preview, strip of generated cards, download, then logout. */}
    <div className="campaign-result-preview"><SavedImagePreview key={card.id} thumbnail={card.preview} full={full.url ?? card.preview} alt={`Thư mời ${card.name}${card.location ? ` · ${LOCATIONS[card.location].label}` : ""}`} /></div>
    <GenerationQuota className="campaign-quota-result" limit={limit} generated={employee.generated} pending={employee.pending} />
    <RecipientGallery employee={employee} choosing={choosing} onChoose={image => void choose(image)} />
    <div className="campaign-result-actions">{choosing && <CampaignNotice busy notice={{ tone: "info", text: "Đang đổi thư mời…" }} />}
      <div className="campaign-result-buttons">
        {remaining > 0 && <button className="campaign-download" disabled={choosing} onClick={createAnother}><RefreshCw size={18} />Tạo lại ảnh</button>}
        <SaveButton full={full} filename={`thu-moi-${employee.code}.png`} disabled={choosing} />
      </div>
      {toPhotos && <p className="campaign-save-hint">Chọn <strong>“Lưu hình ảnh”</strong> để lưu thư mời vào ứng dụng Ảnh.</p>}
      {error && <CampaignNotice notice={error} />}
    </div>
    <div className="campaign-result-secondary">
      <button className="campaign-secondary" disabled={choosing} onClick={() => void logout()}><LogOut size={18} />Đăng xuất</button>
    </div>
  </section></main>;
  return <CampaignFrame>
    <h1 className="visually-hidden">Nhận thư mời Manulife 2027</h1>
    <form className="campaign-form" onSubmit={event => { event.preventDefault(); void receive(); }}>
      <div className="campaign-form-panel">
        {/* Profile fields come from the imported list and are locked; only a field missing from the list stays editable. */}
        <label className="campaign-field"><span>Tên của bạn</span><input value={name} readOnly aria-readonly="true" title="Thông tin từ danh sách đăng ký" /></label>
        <label className="campaign-field"><span>Mã số đại lý</span><input value={agencyCode} readOnly aria-readonly="true" title="Mã đại lý bạn dùng để đăng nhập" /></label>
        {locked.location && location
          ? <label className="campaign-field"><span>Địa điểm</span><input value={LOCATIONS[location].label} readOnly aria-readonly="true" title="Địa điểm bạn được mời tham dự" /></label>
          : <LocationPicker value={location} onChange={setLocation} disabled={busy} />}
        <PosePicker value={pose} onChange={setPose} disabled={busy} />
        <div className="campaign-field campaign-photo-field"><span id="campaign-photo-label">Ảnh của bạn</span><div className="campaign-photo-cell"><label className={`campaign-upload ${original ? "has-photo" : ""}`}>
          <input type="file" aria-labelledby="campaign-photo-label" aria-describedby="campaign-photo-hint" accept="image/png,image/jpeg" disabled={busy || checkingImage} onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
            const id = ++uploading.current; setCheckingImage(true); setError(undefined);
            void validateImage(file, MAX_PORTRAIT_SIZE).then(compactPhoto).then(blob => { if (id === uploading.current) { setOriginal(blob); setFileName(file.name); } })
              .catch(error => { if (id === uploading.current) setError(toNotice(error)); }).finally(() => { if (id === uploading.current) setCheckingImage(false); });
          }} />
          <span>{checkingImage ? "Đang kiểm tra…" : "Tải ảnh lên"}</span>
        </label>
        {/* Guidance for the face detector + identity reference: one frontal, well-lit face. */}
        <ul id="campaign-photo-hint" className="campaign-photo-hint" aria-label="Gợi ý chọn ảnh">
          <li><UserRound size={15} aria-hidden="true" />Ảnh chân dung, rõ mặt, từ bụng trở lên</li>
          <li><Eye size={15} aria-hidden="true" />Mắt nhìn thẳng vào camera</li>
          <li><SunMedium size={15} aria-hidden="true" />Chỉ một người, đủ sáng, không đeo kính râm</li>
        </ul></div></div>
        {fileName && <p className="campaign-file-name" title={fileName}>{fileName}</p>}
        <GenerationQuota className="campaign-quota-form" limit={limit} generated={employee.generated} pending={employee.pending} />

        {error && <CampaignNotice notice={error} />}
        {employee.pending > 0 && !busy && <CampaignNotice busy notice={{ tone: "info", text: "Ảnh đang được tạo ở phiên khác. Hãy chờ hoàn tất." }} />}
      </div>
      <button className="campaign-submit" disabled={busy || opening || checkingImage || !original || !location || remaining <= 0}>{busy ? <><LoaderCircle size={18} className="spin" />Đang tạo thư mời…</> : "Nhận thư mời"}</button>
      {queuedSince !== undefined ? <QueueWaitNotice since={queuedSince} /> : status && <CampaignNotice busy className="campaign-notice-progress" notice={{ tone: "info", text: status }}>{status !== "Đang gửi ảnh…" && <p>Bạn có thể đóng trang này. Thư mời vẫn được tạo và lưu lại cho bạn.</p>}</CampaignNotice>}
    </form>
    <div className="campaign-account-actions">{(card || employee.selectedId) && <button type="button" className="is-view" disabled={opening || (busy && !card)} onClick={() => void openReceived()}>{opening ? <><LoaderCircle size={18} className="spin" />Đang mở…</> : "Xem thư mời đã nhận"}</button>}<button type="button" className="is-logout" disabled={busy || opening} onClick={() => void logout()}>Đăng xuất</button></div>
  </CampaignFrame>;
}
