import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, Download, Eye, LoaderCircle, LogOut, RefreshCw, SunMedium, UserRound } from "lucide-react";
import { validateImage } from "../activate/images";
import { cutoutGeneratedPortrait } from "../activate/portrait-cutout";
import { PORTRAIT_MATTE_VERSION } from "../activate/design";
import { ImagePreview } from "../activate/ImagePreview";
import { CAMPAIGN } from "../activate/types";
import type { Employee, EmployeeInvitation, GenerationAttempt } from "../activate/employees/types";
import { GENERATION_LIMIT } from "../activate/employees/types";
import { portal } from "./api";
import type { QueueWatcher } from "./busy-retry";
import { QueueWaitNotice } from "./QueueWaitNotice";
import { GenerationQuota } from "./GenerationQuota";
import { CAMPAIGN_ASSETS, LOCATIONS } from "./locations";
import { CAMPAIGN_COMPOSITION_VERSION, CAMPAIGN_LAYOUT_VERSION, composeInvitation } from "./composition";
import { generateEventPortrait, randomSeed } from "./generation";
import { PosePicker } from "./PosePicker";
import { LocationPicker } from "./LocationPicker";
import type { EventLocation } from "./locations";
import type { GenerationPose } from "../activate/types";
import { uuid } from "../activate/uuid";
import { RecipientGallery } from "./RecipientGallery";
import { canSaveToPhotos, saveInvitation } from "./save-invitation";
import "./campaign.css";

export function CampaignFrame({ children, login = false }: { children: ReactNode; login?: boolean }) {
  return <main className={`campaign-screen ${login ? "campaign-login" : ""}`}><section className="campaign-stage">
    <header className="campaign-hero">
      <img src={CAMPAIGN_ASSETS.background} alt="Manulife · Kỷ nguyên xanh · Stronger Faster Better" fetchPriority="high" />
      {/* The login screen has no scroll CTA: the sign-in form sits right below the hero. */}
      {!login && <button type="button" className="campaign-scroll" onClick={event => {
        const form = event.currentTarget.closest(".campaign-stage")?.querySelector(".campaign-form");
        form?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
      }}>Tạo thư mời của bạn<ArrowDown size={18} strokeWidth={2.5} aria-hidden="true" /></button>}
    </header>
    <span className="visually-hidden">Manulife · Kỷ nguyên xanh · Stronger Faster Better</span>
    {children}
  </section></main>;
}
const message = (error: unknown) => error instanceof Error ? error.message : "Chưa hoàn tất thao tác. Hãy thử lại.";

export default function Recipient() {
  const [employee, setEmployee] = useState<Employee>();
  const [checkingSession, setCheckingSession] = useState(true), [signingIn, setSigningIn] = useState(false);
  const [username, setUsername] = useState(""), [password, setPassword] = useState("");
  const [toPhotos] = useState(canSaveToPhotos); // iPhone/Android: share sheet → "Lưu hình ảnh"
  const [name, setName] = useState(""), [agencyName, setAgencyName] = useState(""), [agencyCode, setAgencyCode] = useState("");
  const [pose, setPose] = useState<GenerationPose>("stronger"), [location, setLocation] = useState<EventLocation>();
  const [original, setOriginal] = useState<Blob>(), [fileName, setFileName] = useState("");
  const [card, setCard] = useState<EmployeeInvitation>(), [showResult, setShowResult] = useState(false);
  const [busy, setBusy] = useState(false), [checkingImage, setCheckingImage] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState(""), [status, setStatus] = useState("");
  /** Set while the server reports the image queue as full; drives the waiting timer. */
  const [queuedSince, setQueuedSince] = useState<number>();
  const creating = useRef(false), active = useRef(true), uploading = useRef(0), signing = useRef(false);
  useEffect(() => { active.current = true; document.title = "Nhận thư mời · Manulife 2027"; return () => { active.current = false; }; }, []);
  function fillEmployee(person: Employee) {
    setEmployee(person); setName(person.name); setAgencyName(person.agencyName ?? ""); setAgencyCode(person.agencyCode ?? ""); setLocation(person.location);
  }
  useEffect(() => {
    let mounted = true;
    void portal.session().then(session => { if (mounted && session.employee) fillEmployee(session.employee); })
      .catch(error => { if (mounted) setError(message(error)); }).finally(() => { if (mounted) setCheckingSession(false); });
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
        if (current.selectedId && current.selectedId !== card?.id) {
          const image = await portal.invitation(current.selectedId);
          if (mounted && image) { setCard(image); setOriginal(image.original); setShowResult(true); }
        }
      } catch (error) { if (mounted) setError(message(error)); }
      finally { reading = false; }
    }
    void refresh(); const timer = window.setInterval(() => void refresh(), 5000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [employee?.id, busy, card?.id]);
  async function logout() {
    try {
      await portal.logout("employee"); setEmployee(undefined); setCard(undefined); setShowResult(false); setOriginal(undefined);
      setUsername(""); setPassword(""); setName(""); setAgencyName(""); setAgencyCode(""); setLocation(undefined); setFileName(""); setError(""); setStatus("");
    } catch (error) { setError(message(error)); }
  }
  async function choose(image: EmployeeInvitation) {
    if (!employee || choosing) return;
    setChoosing(true); setError("");
    try {
      await portal.select(employee.id, image.id);
      const [saved, person] = await Promise.all([portal.invitation(image.id), portal.employee(employee.id)]);
      if (active.current) { setCard(saved); setEmployee(person); setOriginal(saved?.original); }
    } catch (error) { if (active.current) setError(message(error)); }
    finally { if (active.current) setChoosing(false); }
  }
  async function receive() {
    if (!employee || !location || !original || creating.current) return;
    creating.current = true; setBusy(true); setError(""); setStatus("Đang chuẩn bị ảnh…");
    let attempt: GenerationAttempt | undefined, heartbeat: number | undefined;
    try {
      const reservation = await portal.reserve(employee.id, uuid(), { name, agencyName, agencyCode, location });
      if (reservation.reused) throw new Error("Yêu cầu đang được xử lý. Hãy chờ thư mời hoàn tất.");
      attempt = reservation.attempt;
      heartbeat = window.setInterval(() => { void portal.renew(attempt!.id).catch(() => {}); }, 30_000);
      const seed = randomSeed();
      if (active.current) setStatus("Đang tạo chân dung của bạn…");
      const queue: QueueWatcher = {
        onWait: () => { if (active.current) setQueuedSince(since => since ?? Date.now()); },
        onResume: () => { if (active.current) setQueuedSince(undefined); },
      };
      const result = await generateEventPortrait(original, pose, seed, queue);
      if (active.current) setStatus("Đang hoàn thiện chân dung…");
      const portrait = await cutoutGeneratedPortrait(result.blob, false, queue);
      if (active.current) setStatus("Đang ghép thư mời…");
      const person = reservation.employee;
      const composed = await composeInvitation({ location: person.location!, name: person.registeredName!, agencyName: person.agencyName!, agencyCode: person.agencyCode!, portrait });
      const now = Date.now();
      const invitation: EmployeeInvitation = {
        id: attempt.invitationId, employeeId: employee.id, eventId: CAMPAIGN.id, code: uuid(), name: person.registeredName!, agency: person.agencyName!,
        campaign: { location: person.location!, agencyCode: person.agencyCode!, version: CAMPAIGN_COMPOSITION_VERSION }, original, portrait, portraitSource: result.blob, portraitIdentity: result.identityReference,
        portraitMatteVersion: PORTRAIT_MATTE_VERSION, sourceVersion: 1, portraitVersion: 1, revision: 1, layoutVersion: CAMPAIGN_LAYOUT_VERSION,
        background: composed.background, preview: composed.card, selection: result.selection, rsvp: "pending", createdAt: now, updatedAt: now,
      };
      await portal.complete(attempt.id, invitation);
      const saved = await portal.invitation(invitation.id);
      if (active.current) { setCard(saved); setShowResult(true); setEmployee(await portal.employee(employee.id)); setStatus(""); }
    } catch (error) {
      if (attempt) await portal.fail(attempt.id, message(error)).catch(() => {});
      if (active.current) { setError(message(error)); setStatus(""); }
    } finally {
      if (heartbeat !== undefined) window.clearInterval(heartbeat);
      creating.current = false; if (active.current) { setBusy(false); setQueuedSince(undefined); }
    }
  }
  if (checkingSession) return <CampaignFrame login><div className="campaign-loading" role="status"><LoaderCircle className="spin" />Đang mở thư mời…</div></CampaignFrame>;
  if (!employee) return <CampaignFrame login>
    <h1 className="visually-hidden">Đăng nhập nhận thư mời</h1>
    <form className="campaign-form campaign-access-form" onSubmit={event => {
      event.preventDefault(); if (signing.current) return; signing.current = true; setSigningIn(true); setError("");
      void portal.login("employee", username, password).then(session => { if (session.employee) { fillEmployee(session.employee); setPassword(""); } })
        .catch(error => setError(message(error))).finally(() => { signing.current = false; setSigningIn(false); });
    }}>
      <div className="campaign-form-panel"><h2>Đăng nhập nhận thư mời</h2>
        <label className="campaign-field"><span>Mã nhân viên</span><input name="username" autoComplete="username" placeholder="Nhập mã nhân viên" value={username} onChange={event => setUsername(event.target.value)} required maxLength={64} disabled={signingIn} /></label>
        <label className="campaign-field"><span>Mật khẩu</span><input name="password" type="password" autoComplete="current-password" placeholder="Nhập mật khẩu" value={password} onChange={event => setPassword(event.target.value)} required maxLength={128} disabled={signingIn} /></label>
        {error && <p className="campaign-error" role="alert">{error}</p>}
      </div><button className="campaign-submit" disabled={signingIn}>{signingIn ? "Đang đăng nhập…" : "Đăng nhập"}</button>
    </form>
  </CampaignFrame>;
  const locked = { agencyName: !!employee.agencyName?.trim(), agencyCode: !!employee.agencyCode?.trim(), location: !!employee.location };
  const limit = employee.limit ?? GENERATION_LIMIT, remaining = Math.max(0, limit - employee.generated - employee.pending);
  if (showResult && card?.preview) return <main className="campaign-screen campaign-result-screen"><section className="campaign-result">
    <h1 className="visually-hidden">Thư mời của {card.name}</h1>
    {/* One screen: centered preview, strip of generated cards, download, then logout. */}
    <div className="campaign-result-preview"><ImagePreview blob={card.preview} alt={`Thư mời ${card.name}${card.campaign ? ` · ${LOCATIONS[card.campaign.location].label}` : ""}`} /></div>
    <GenerationQuota className="campaign-quota-result" limit={limit} generated={employee.generated} pending={employee.pending} />
    <RecipientGallery employee={employee} choosing={choosing} onChoose={image => void choose(image)} />
    <div className="campaign-result-actions">{choosing && <p role="status">Đang đổi thư mời…</p>}
      <div className="campaign-result-buttons">
        {remaining > 0 && <button className="campaign-download" disabled={choosing} onClick={() => { setShowResult(false); setError(""); }}><RefreshCw size={18} />Tạo lại ảnh</button>}
        <button className="campaign-download" disabled={choosing} onClick={() => void saveInvitation(card.issued?.card ?? card.preview!, `thu-moi-${employee.code}.png`)}><Download size={18} />Tải thư mời</button>
      </div>
      {toPhotos && <p className="campaign-save-hint">Chọn <strong>“Lưu hình ảnh”</strong> để lưu thư mời vào ứng dụng Ảnh.</p>}
      {error && <p className="campaign-error" role="alert">{error}</p>}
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
        <label className="campaign-field"><span>Tên đại lý</span><input value={agencyName} onChange={event => setAgencyName(event.target.value)} placeholder="Ví dụ: Hà Nội" autoComplete="organization" maxLength={120} required disabled={busy} readOnly={locked.agencyName} aria-readonly={locked.agencyName} /></label>
        <label className="campaign-field"><span>Mã số đại lý</span><input value={agencyCode} onChange={event => setAgencyCode(event.target.value)} placeholder="Ví dụ: 56789" maxLength={64} required disabled={busy} readOnly={locked.agencyCode} aria-readonly={locked.agencyCode} /></label>
        {locked.location && location
          ? <label className="campaign-field"><span>Địa điểm</span><input value={LOCATIONS[location].label} readOnly aria-readonly="true" title="Địa điểm bạn được mời tham dự" /></label>
          : <LocationPicker value={location} onChange={setLocation} disabled={busy} />}
        <PosePicker value={pose} onChange={setPose} disabled={busy} />
        <div className="campaign-field campaign-photo-field"><span id="campaign-photo-label">Ảnh của bạn</span><div className="campaign-photo-cell"><label className={`campaign-upload ${original ? "has-photo" : ""}`}>
          <input type="file" aria-labelledby="campaign-photo-label" aria-describedby="campaign-photo-hint" accept="image/png,image/jpeg" disabled={busy || checkingImage} onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
            const id = ++uploading.current; setCheckingImage(true); setError("");
            void validateImage(file).then(blob => { if (id === uploading.current) { setOriginal(blob); setFileName(file.name); } })
              .catch(error => { if (id === uploading.current) setError(message(error)); }).finally(() => { if (id === uploading.current) setCheckingImage(false); });
          }} />
          <span>{checkingImage ? "Đang kiểm tra…" : original ? "Chọn ảnh" : "Tải ảnh lên"}</span>
        </label>
        {/* Guidance for the face detector + identity reference: one frontal, well-lit face. */}
        <ul id="campaign-photo-hint" className="campaign-photo-hint" aria-label="Gợi ý chọn ảnh">
          <li><UserRound size={15} aria-hidden="true" />Ảnh chân dung, rõ mặt, từ bụng trở lên</li>
          <li><Eye size={15} aria-hidden="true" />Mắt nhìn thẳng vào camera</li>
          <li><SunMedium size={15} aria-hidden="true" />Chỉ một người, đủ sáng, không đeo kính râm</li>
        </ul></div></div>
        {fileName && <p className="campaign-file-name" title={fileName}>{fileName}</p>}
        <GenerationQuota className="campaign-quota-form" limit={limit} generated={employee.generated} pending={employee.pending} />

        {error && <p className="campaign-error" role="alert">{error}</p>}
        {employee.pending > 0 && !busy && <p className="campaign-feedback" role="status">Ảnh đang được tạo ở phiên khác. Hãy chờ hoàn tất.</p>}
      </div>
      <button className="campaign-submit" disabled={busy || checkingImage || !original || !location || remaining <= 0}>{busy ? <><LoaderCircle size={18} className="spin" />Đang tạo thư mời…</> : "Nhận thư mời"}</button>
      {queuedSince !== undefined ? <QueueWaitNotice since={queuedSince} /> : status && <p className="campaign-progress" role="status" aria-live="polite">{status}</p>}
    </form>
    <div className="campaign-account-actions">{card && <button type="button" className="is-view" onClick={() => setShowResult(true)}>Xem thư mời đã nhận</button>}<button type="button" className="is-logout" disabled={busy} onClick={() => void logout()}>Đăng xuất</button></div>
  </CampaignFrame>;
}
