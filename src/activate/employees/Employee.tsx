import { uuid } from "../uuid";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Check, Download, ImagePlus, LoaderCircle, LogOut, MailOpen } from "lucide-react";
import { ErrorMessage, PortraitOptions, UploadField } from "../ui";
import { ImagePreview } from "../ImagePreview";
import { useActivate } from "../context";
import { CONCEPTS, normalizeAI } from "../concepts";
import { resolveInvitationBackground, download } from "../images";
import { generatePortrait } from "../ai";
import { withPortrait } from "../render";
import { CAMPAIGN, POSES } from "../types";
import { PortalLayout } from "./layout";
import { employeeSession, loginEmployee, logoutEmployee } from "./session";
import { formatTime, useEmployee, useEmployeeImages } from "./hooks";
import { completeGeneration, failGeneration, findEmployee, getEmployeeInvitation, renewGeneration, reserveGeneration, respondEmployee, selectEmployeeInvitation } from "./storage";
import { GENERATION_LIMIT, type EmployeeInvitation, type GenerationAttempt, type EmployeePreferences } from "./types";

export function Join() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  useEffect(() => { document.title = "Nhập mã nhân viên · Thiệp Studio"; }, []);
  return <PortalLayout>
    <div className="portal-entry employee-entry">
      <div className="entry-emblem"><MailOpen size={32} strokeWidth={1.5} /></div>
      <h1>Lời mời dành riêng cho bạn</h1>
      <p>Nhập mã nhân viên để tạo thiệp và xác nhận tham dự sự kiện.</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (submitting.current) return;
        submitting.current = true; setBusy(true); setError("");
        void findEmployee(code).then((employee) => {
          if (!employee) throw new Error("Chưa tìm thấy mã trong danh sách. Hãy kiểm tra mã hoặc liên hệ người quản trị.");
          loginEmployee(employee.id);
          navigate(employee.generated ? "/employee/result" : "/employee/create");
        }).catch((e) => setError(e instanceof Error ? e.message : "Chưa mở được hồ sơ. Hãy thử lại.")).finally(() => { submitting.current = false; setBusy(false); });
      }}>
        <label className="stacked-field">Mã nhân viên<input value={code} onChange={(event) => { setCode(event.target.value); setError(""); }} maxLength={64} placeholder="Ví dụ: NV001" autoComplete="off" spellCheck={false} required disabled={busy} /></label>
        <ErrorMessage>{error}</ErrorMessage>
        <button className="primary-button full" disabled={busy || !code.trim()}>{busy ? "Đang kiểm tra…" : "Tiếp tục"}</button>
      </form>
      <p className="portal-entry-note">Mỗi nhân viên có tối đa 5 lượt tạo ảnh thành công.</p>
    </div>
  </PortalLayout>;
}

export default function EmployeePortal() {
  const id = employeeSession();
  if (!id) return <Navigate to="/join" replace />;
  return <EmployeeWorkspace key={id} employeeId={id} />;
}

function EmployeeWorkspace({ employeeId }: { employeeId: string }) {
  const { data, error: loadError } = useEmployee(employeeId);
  const employee = data?.employee;
  const { ai, aiReady, aiError } = useActivate();
  const signature = `${employee?.selectedId ?? ""}|${data?.attempts.filter((attempt) => attempt.status === "succeeded").map((attempt) => attempt.id).join(",")}|${ai.backgroundRevision ?? ""}`;
  const { images, error: imagesError } = useEmployeeImages(employeeId, signature);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const results = pathname.endsWith("/result");
  const [original, setOriginal] = useState<Blob>();
  const [preferences, setPreferences] = useState<EmployeePreferences>();
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const creating = useRef(false);
  const updating = useRef(false);
  const touchedSource = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => { document.title = "Thiệp của bạn · Thiệp Studio"; }, []);
  useEffect(() => {
    if (!touchedSource.current && images.length) setOriginal(images[images.length - 1].original);
  }, [images.length]);
  if (!data) return <PortalLayout><p role="status" className="portal-empty">{loadError || "Đang mở hồ sơ…"}</p></PortalLayout>;
  if (!employee) return <PortalLayout><div className="portal-empty"><h1>Chưa tìm thấy hồ sơ</h1><p>Hãy nhập lại mã nhân viên của bạn.</p><Link className="primary-button" to="/join">Nhập lại mã</Link></div></PortalLayout>;
  const remaining = Math.max(0, GENERATION_LIMIT - employee.generated - employee.pending);
  const selected = images.find((image) => image.id === employee.selectedId);
  const options = preferences ?? employee.preferences ?? {
    concept: ai.concept ?? "business",
    portraitStyle: ai.portraitStyle ?? "3d",
    pose: ai.pose ?? "stronger",
    conceptDescription: ai.conceptDescription ?? "",
  };
  const settings = normalizeAI({ ...ai, ...options });
  const canGenerate = !!original && aiReady && remaining > 0 && employee.pending === 0 && !checking && !busy;
  async function create() {
    if (creating.current || !employee || !canGenerate || !original) return;
    if (settings.concept === "custom" && !settings.conceptDescription) {
      setError("Hãy mô tả concept tùy chỉnh trước khi tạo ảnh.");
      return;
    }
    creating.current = true; setBusy(true); setError(""); setStatus("");
    let attempt: GenerationAttempt | undefined;
    let heartbeat: number | undefined;
    try {
      const reservation = await reserveGeneration(employeeId, uuid(), options);
      if (reservation.reused) return;
      attempt = reservation.attempt;
      heartbeat = window.setInterval(() => { void renewGeneration(attempt!.id).catch(() => {}); }, 30_000);
      const background = await resolveInvitationBackground(settings);
      const now = Date.now();
      const base: EmployeeInvitation = { id: attempt.invitationId, employeeId, code: uuid(), eventId: CAMPAIGN.id, name: employee.name, agency: "", original, background, backgroundRevision: settings.backgroundRevision, sourceVersion: 1, revision: 0, rsvp: "pending", createdAt: now, updatedAt: now };
      const invitation = await withPortrait(base, await generatePortrait(original, background, settings, setStatus));
      await completeGeneration(attempt.id, invitation as EmployeeInvitation);
      if (mounted.current) {
        setStatus("Đã tạo ảnh. Hãy chọn ảnh bạn muốn dùng trên thiệp.");
        navigate("/employee/result");
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Chưa tạo được ảnh. Hãy thử lại.";
      if (attempt) await failGeneration(attempt.id, message).catch(() => {});
      if (mounted.current) setError(message);
    } finally {
      if (heartbeat !== undefined) window.clearInterval(heartbeat);
      creating.current = false; setBusy(false);
    }
  }
  async function update(work: () => Promise<void>, message: string) {
    if (updating.current) return;
    updating.current = true; setSaving(true); setError(""); setStatus("");
    try { await work(); setStatus(message); }
    catch (e) { setError(e instanceof Error ? e.message : "Chưa lưu được lựa chọn."); }
    finally { updating.current = false; setSaving(false); }
  }
  return <PortalLayout>
    <div className="employee-heading"><div><h1>Xin chào, {employee.name}</h1><p>Tạo ảnh bạn yêu thích, chọn thiệp và xác nhận tham dự.</p></div><div className="employee-heading-actions"><div className="employee-quota" aria-label="Lượt tạo ảnh"><span className="employee-code-inline">{employee.code}</span><strong>{employee.generated}<span>/5</span></strong><span>ảnh đã tạo · Còn {remaining} lượt</span></div><button className="portal-plain-button" disabled={busy} onClick={() => { logoutEmployee(); navigate("/join", { replace: true }); }}><LogOut size={17} />Đổi mã nhân viên</button></div></div>
    <nav className="employee-tabs" aria-label="Các bước tạo thiệp"><Link to="/employee/create" aria-current={!results ? "page" : undefined}><ImagePlus size={18} />Tạo ảnh</Link><Link to="/employee/result" aria-current={results ? "page" : undefined}><MailOpen size={18} />Ảnh & tham dự <span>{employee.generated}</span></Link></nav>
    <ErrorMessage>{error || loadError || imagesError || aiError}</ErrorMessage>
    {status && <p className="portal-success" role="status"><Check size={18} />{status}</p>}
    {employee.pending > 0 && !busy && <p className="portal-notice" role="status">Ảnh của bạn đang được tạo ở tab khác. Lượt tạo sẽ cập nhật khi hoàn tất.</p>}
    {!results ? <div className="employee-create-grid"><section className="employee-create-form">
      <h2>Ảnh chân dung của bạn</h2>
      <UploadField label="Ảnh chân dung nhân viên" value={original} disabled={busy || employee.pending > 0} onCheckingChange={setChecking} onChange={(blob) => { touchedSource.current = true; setOriginal(blob); setError(""); }} />
      <div className="employee-portrait-options">
        <h2>Concept và kiểu avatar</h2>
        <PortraitOptions value={settings} disabled={busy || employee.pending > 0 || !aiReady} onChange={(value) => {
          setPreferences({ concept: value.concept ?? "business", portraitStyle: value.portraitStyle ?? "3d", pose: value.pose ?? "stronger", conceptDescription: value.conceptDescription ?? "" });
          setError("");
        }} />
      </div>
      {employee.generated >= GENERATION_LIMIT && <p className="portal-notice">Bạn đã dùng đủ 5 lượt. Bạn vẫn có thể chọn ảnh đã tạo, xác nhận tham dự và tải thiệp.</p>}
      <button type="button" className="primary-button full" disabled={!canGenerate} onClick={() => void create()}>{busy ? <><LoaderCircle size={18} className="spin" />Đang tạo ảnh…</> : employee.generated >= GENERATION_LIMIT ? "Đã dùng đủ 5 lượt" : `Tạo ảnh · Còn ${remaining} lượt`}</button>
      <p className="portal-muted generation-policy">Chỉ tính lượt khi có ảnh hoàn tất. Lỗi tạo ảnh không trừ lượt.</p>
    </section><aside className="employee-create-aside"><h2>Thiệp mang dấu ấn của bạn</h2><img src="/studio/sample-portrait.png" alt="Chân dung minh họa" /><p className="preview-caption">Ví dụ chân dung theo concept Doanh nhân</p><p>Mỗi lần tạo sẽ được giữ lại để bạn chọn. Có ảnh ưng ý là có thể xác nhận tham dự ngay.</p></aside></div> : <>
      {!images.length ? <div className="portal-empty employee-empty-gallery"><ImagePlus size={40} strokeWidth={1.4} /><h2>Bộ ảnh của bạn đang trống</h2><p>Tạo ảnh đầu tiên để chọn thiệp và xác nhận tham dự.</p><Link className="primary-button" to="/employee/create">Tạo ảnh đầu tiên</Link></div> : <>
        <div className="portal-section-heading"><div><h2>Chọn ảnh cho thiệp của bạn</h2><p className="portal-muted">Chọn một trong {images.length} ảnh đã tạo. Bạn có thể đổi lựa chọn bất cứ lúc nào.</p></div>{remaining > 0 && <Link className="file-button" to="/employee/create">Tạo thêm ảnh</Link>}</div>
        <div className="employee-gallery">{images.map((image, index) => <article key={image.id} className={`employee-result-card ${employee.selectedId === image.id ? "is-selected" : ""}`}><ImagePreview blob={image.preview} alt={`Thiệp nhân viên ${employee.name} · Ảnh ${index + 1}`} /><div><strong>Ảnh {index + 1}</strong><span>{CONCEPTS[image.selection?.concept ?? "business"].label}{image.selection && ` · ${POSES[image.selection.pose]}`}</span><button type="button" className={employee.selectedId === image.id ? "chosen-image-button" : "file-button"} disabled={saving || employee.selectedId === image.id} aria-label={`Chọn ảnh ${index + 1}`} onClick={() => void update(() => selectEmployeeInvitation(employeeId, image.id), `Đã chọn ảnh ${index + 1} cho thiệp của bạn.`)}>{employee.selectedId === image.id ? <><Check size={17} />Đang chọn</> : "Chọn ảnh này"}</button></div></article>)}</div>
        <section className="employee-attendance" aria-labelledby="attendance-title"><div><h2 id="attendance-title">Hẹn gặp bạn tại sự kiện</h2><p>{selected ? "Thiệp đã sẵn sàng. Hãy xác nhận tham dự và tải ảnh của bạn." : "Hãy chọn ảnh phía trên để xác nhận tham dự và tải thiệp."}</p>
          {employee.rsvp !== "pending" && <p className={`employee-rsvp-result rsvp-${employee.rsvp}`} role="status">{employee.rsvp === "yes" ? "Bạn đã xác nhận tham dự." : "Đã ghi nhận bạn chưa thể tham dự."} <span>{formatTime(employee.respondedAt)}</span></p>}
        </div><div className="employee-attendance-actions"><button className="primary-button" disabled={!selected?.issued || saving || employee.rsvp === "yes"} onClick={() => void update(() => respondEmployee(employeeId, "yes"), "Đã xác nhận tham dự. Hẹn gặp bạn tại sự kiện!")}><Check size={18} />{employee.rsvp === "yes" ? "Đã xác nhận tham dự" : "Tôi sẽ tham dự"}</button>
          <button className="file-button" disabled={!selected?.issued || saving} onClick={() => void update(async () => {
            if (!selected) return;
            const current = await getEmployeeInvitation(selected.id);
            if (!current?.issued) throw new Error("Thiệp chưa sẵn sàng để tải. Hãy chọn lại ảnh.");
            download(current.issued.card, `thiep-${employee.code}.png`);
          }, "")}><Download size={18} />Tải thiệp PNG</button>
          <button className="text-button" disabled={!selected?.issued || saving || employee.rsvp === "no"} onClick={() => void update(() => respondEmployee(employeeId, "no"), "Đã lưu phản hồi chưa thể tham dự.")}>Tôi chưa thể tham dự</button>
        </div></section>
      </>}
    </>}
  </PortalLayout>;
}
