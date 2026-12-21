import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  Settings2,
  Upload,
  X,
  MailOpen,
  PlusSquare,
  Layers,
  ScanLine,
  Monitor,
  ArrowUpRight,
  Database,
  Users,
  UserRound,
} from "lucide-react";
import { useActivate, useObjectURL } from "./context";
import { validateImage } from "./images";
import { GENERATION_POSES, POSES, type ConceptId, type GenerationPose, type SessionAI } from "./types";
import { CONCEPTS, MAX_CONCEPT_DESCRIPTION } from "./concepts";
import { StandaloneLayout } from "./StandaloneLayout";

export function ImageBlob({
  blob,
  alt,
  className,
  onLoad,
  onError,
}: {
  blob?: Blob;
  alt: string;
  className?: string;
  onLoad?: () => void;
  onError?: () => void;
}) {
  const url = useObjectURL(blob);
  return url ? (
    <img
      src={url}
      alt={alt}
      className={className}
      onLoad={onLoad}
      onError={onError}
    />
  ) : null;
}
export function ErrorMessage({ children }: { children?: ReactNode }) {
  return children ? (
    <p className="form-error" role="alert">
      {children}
    </p>
  ) : null;
}
export function CampaignLayout({ children }: { children: ReactNode }) {
  const { openConfig } = useActivate();
  const { pathname } = useLocation();
  const section = /\/kiosk\/?$/.test(pathname)
    ? "Kiosk"
    : pathname.startsWith("/invitations/")
      ? "Chi tiết thiệp"
      : pathname.startsWith("/invitations")
        ? "Thiệp của tôi"
        : "Tạo mới";
  useEffect(() => {
    document.title = `${section} · Thiệp Studio`;
  }, [section]);
  if (/^\/kiosk\/?$/.test(pathname)) return <StandaloneLayout>{children}</StandaloneLayout>;
  return (
    <div className="campaign-page">
      <a className="skip-link" href="#workspace">
        Đến nội dung chính
      </a>
      <aside className="studio-sidebar">
        <Link to="/" aria-label="Trang chủ Thiệp Studio" className="studio-brand">
          <MailOpen size={27} strokeWidth={1.8} />
          <span>Thiệp Studio</span>
        </Link>
        <nav className="studio-nav" aria-label="Điều hướng">
          <Link
            to="/create"
            aria-current={
              pathname === "/create" ? "page" : undefined
            }
            className={
              pathname === "/create" ? "active" : undefined
            }
          >
            <PlusSquare size={19} />
            Tạo thiệp
          </Link>
          <NavLink to="/invitations">
            <Layers size={19} />
            Thiệp của tôi
          </NavLink>
          <NavLink to="/demo/kiosk">
            <ScanLine size={19} />
            Kiosk
          </NavLink>
        </nav>
        <div className="sidebar-utilities">
          <Link to="/admin" title="Quản trị nhân viên"><Users size={19} />Quản trị nhân viên<ArrowUpRight size={15} /></Link>
          <Link to="/join" title="Cổng nhân viên"><UserRound size={19} />Cổng nhân viên<ArrowUpRight size={15} /></Link>
          <Link
            to="/led"
            target="_blank"
            rel="noopener"
            title="Mở màn hình LED"
          >
            <Monitor size={19} />
            Màn hình LED
            <ArrowUpRight size={15} />
          </Link>
          <button onClick={openConfig} title="Cấu hình demo">
            <Settings2 size={19} />
            Cấu hình demo
          </button>
        </div>
      </aside>
      <div className="studio-workspace">
        <header className="campaign-header">
          <div className="workspace-breadcrumb">
            <span>Thiệp mời</span>
            <span aria-hidden="true">/</span>
            <strong>{section}</strong>
          </div>
          <span className="local-storage-note">
            <Database size={14} />
            Dữ liệu sự kiện dùng chung
          </span>
        </header>
        <main className="campaign-main" id="workspace" tabIndex={-1}>
          {children}
        </main>
        <footer className="campaign-footer">
          <p>
            Thiệp Studio <span aria-hidden="true">·</span> Dữ liệu được lưu
            trên máy chủ sự kiện
          </p>
        </footer>
      </div>
    </div>
  );
}
export function UploadField({
  label,
  value,
  onChange,
  disabled = false,
  error,
  compact = false,
  onCheckingChange,
}: {
  label: string;
  value?: Blob;
  onChange: (blob?: Blob) => void | Promise<void>;
  disabled?: boolean;
  error?: string;
  compact?: boolean;
  onCheckingChange?: (checking: boolean) => void;
}) {
  const [localError, setLocalError] = useState(""),
    [checking, setChecking] = useState(false);
  async function choose(file?: File) {
    if (!file || disabled || checking) return;
    setChecking(true);
    onCheckingChange?.(true);
    setLocalError("");
    try {
      const blob = await validateImage(file);
      await onChange(blob);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : "Không đọc được ảnh.");
    } finally {
      setChecking(false);
      onCheckingChange?.(false);
    }
  }
  return (
    <div className={`upload-field ${compact ? "small-upload" : ""}`}>
      <div
        className={`drop-area ${value ? "has-image" : ""}`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void choose(e.dataTransfer.files[0]);
        }}
      >
        {value ? (
          <ImageBlob blob={value} alt={label} />
        ) : (
          <Upload size={30} strokeWidth={1.4} />
        )}
        <div>
          <strong>
            {checking
              ? "Đang kiểm tra ảnh…"
              : value
                ? "Đổi ảnh đã chọn"
                : "Chọn ảnh hoặc kéo thả tại đây"}
          </strong>
          <span>JPG, PNG · Tối đa 5 MB</span>
        </div>
        <input
          type="file"
          accept="image/jpeg,image/png"
          aria-label={label}
          disabled={disabled || checking}
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {value && (
        <button
          type="button"
          className="text-button remove-file"
          disabled={disabled}
          onClick={() => {
            setLocalError("");
            void onChange(undefined);
          }}
        >
          Xóa ảnh
        </button>
      )}
      <ErrorMessage>{localError || error}</ErrorMessage>
    </div>
  );
}
export function InvitationBackgroundField({
  background,
  onBackground,
  disabled = false,
  shared = false,
}: {
  background?: Blob;
  onBackground: (b?: Blob) => void;
  disabled?: boolean;
  shared?: boolean;
}) {
  return (
    <section className="invitation-background-field">
        <h2 className="form-section-title">Ảnh nền thiệp</h2>
        <UploadField
          label="Ảnh nền thiệp"
          value={background}
          onChange={onBackground}
          disabled={disabled}
          compact
        />
        <p className="field-help">
          {shared ? "Nền chung do quản trị viên áp dụng cho toàn bộ thiệp. Thay đổi trong Cấu hình nền." : "Không tải ảnh thì dùng nền sự kiện mặc định. Nền chung do quản trị viên áp dụng được ưu tiên cho toàn bộ thiệp."}
        </p>
    </section>
  );
}
export function PortraitOptions({ value, onChange, disabled = false }: {
  value: SessionAI;
  onChange: (value: SessionAI) => void;
  disabled?: boolean;
}) {
  const conceptId = value.concept ?? "business";
  return <fieldset className="portrait-options" disabled={disabled}>
    <label className="stacked-field">
      Concept sự kiện
      <select value={conceptId} onChange={(event) => onChange({ ...value, concept: event.target.value as ConceptId })}>
        {Object.entries(CONCEPTS).map(([id, concept]) => <option key={id} value={id}>{concept.label}</option>)}
      </select>
    </label>
    <p className="field-help">{CONCEPTS[conceptId].description}</p>
    <label className="stacked-field">
      Phong cách chân dung
      <select value={value.portraitStyle ?? "3d"} onChange={(event) => onChange({ ...value, portraitStyle: event.target.value as "3d" | "photo" })}>
        <option value="3d">Chân dung 3D · Tạo hình nhẹ</option>
        <option value="photo">Ảnh chân dung studio chân thực</option>
      </select>
    </label>
    <label className="stacked-field">
      Pose
      <select aria-label="Pose" value={value.pose ?? "stronger"} onChange={(event) => onChange({ ...value, pose: event.target.value as GenerationPose })}>
        {GENERATION_POSES.map(pose => <option key={pose} value={pose}>{POSES[pose]}</option>)}
      </select>
    </label>
    <label className="stacked-field">
      Mô tả bổ sung {conceptId === "custom" ? "(bắt buộc)" : "(tùy chọn)"}
      <textarea value={value.conceptDescription ?? ""} maxLength={MAX_CONCEPT_DESCRIPTION} rows={3}
        required={conceptId === "custom"}
        placeholder="Ví dụ: Chiến binh tương lai, giáp trắng xanh, phong cách sang trọng."
        onChange={(event) => onChange({ ...value, conceptDescription: event.target.value })} />
    </label>
    <p className="field-help">{value.conceptDescription?.length ?? 0}/{MAX_CONCEPT_DESCRIPTION} ký tự · Giữ khuôn mặt rõ, không che bằng mặt nạ.</p>
  </fieldset>;
}

export function Configuration() {
  const { ai, setAI, setBackground, aiReady, aiError, configOpen, closeConfig } = useActivate();
  const administrator = useLocation().pathname.startsWith("/admin");
  const dialog = useRef<HTMLDialogElement>(null);
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<SessionAI>(ai);
  const [saving, setSaving] = useState(false);
  const [checkingBackground, setCheckingBackground] = useState(false);
  const [saveError, setSaveError] = useState("");
  const applying = useRef(false);
  const conceptId = draft.concept ?? "business";
  useEffect(() => {
    // Take a draft on opening; another tab must not overwrite edits in progress.
    if (configOpen) {
      setDraft(ai);
      setSaveError("");
    }
  }, [configOpen, aiReady]);
  async function apply() {
    if (applying.current || !aiReady || checkingBackground) return;
    if (!administrator && conceptId === "custom" && !draft.conceptDescription?.trim()) {
      setSaveError("Hãy mô tả concept tùy chỉnh trước khi áp dụng.");
      return;
    }
    applying.current = true;
    setSaving(true);
    setSaveError("");
    try {
      if (administrator) await setBackground(draft.invitationBackground);
      else await setAI(draft);
      closeConfig();
    } catch {
      setSaveError("Chưa lưu được cấu hình lên máy chủ. Hãy kiểm tra kết nối rồi thử lại.");
    } finally {
      applying.current = false;
      setSaving(false);
    }
  }
  useEffect(() => {
    if (configOpen) dialog.current?.showModal();
    else dialog.current?.close();
  }, [configOpen]);
  useEffect(() => {
    if (!configOpen) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetch("/api/portrait/status", {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data: { configured?: unknown } = await response.json();
        if (typeof data.configured !== "boolean") throw new Error();
        if (!controller.signal.aborted) setConfigured(data.configured);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(
            "Chưa tải được thông tin cấu hình. Hãy đóng và mở lại cửa sổ này.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [configOpen]);
  return (
    <dialog
      ref={dialog}
      className="campaign-dialog"
      onCancel={(e) => { if (saving || checkingBackground) e.preventDefault(); else closeConfig(); }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving && !checkingBackground) closeConfig();
      }}
      aria-labelledby="config-title"
    >
      <div className="dialog-heading">
        <h2 id="config-title">{administrator ? "Cấu hình sự kiện" : "Cấu hình demo"}</h2>
        <button
          aria-label="Đóng cấu hình"
          className="icon-button"
          onClick={closeConfig}
          disabled={saving || checkingBackground}
        >
          <X size={20} />
        </button>
      </div>
      <fieldset className="concept-fields" disabled={saving || !aiReady || checkingBackground}>
        {!administrator && <PortraitOptions value={draft} onChange={(value) => { setDraft(value); setSaveError(""); }} />}
        <div className="concept-background">
          <h3>Nền thiệp chung</h3>
          <UploadField label="Nền thiệp chung" compact
            value={draft.invitationBackground} disabled={saving}
            onCheckingChange={setCheckingBackground}
            onChange={(background) => setDraft((previous) => ({
              ...previous,
              invitationBackground: background, conceptBackgrounds: undefined,
            }))} />
          <p className="field-help">Một nền dùng cho tất cả concept, cả thiệp đã tạo và thiệp mới. Khi bỏ ảnh, toàn bộ thiệp trở về nền sự kiện mặc định.</p>
        </div>
      </fieldset>
      <p className="field-help">Nền mới tự cập nhật khi mở thiệp. Avatar, pose, lượt tạo và phản hồi tham dự được giữ nguyên.</p>
      <ErrorMessage>{saveError || aiError}</ErrorMessage>
      <details className="concept-service">
        <summary>Cấu hình dịch vụ chân dung</summary>
      <label className="stacked-field">
        Nguồn chân dung
        <input value="Black Forest Labs" disabled readOnly />
      </label>
      <label className="stacked-field">
        Trạng thái API
        <input
          className="credential-value"
          value={loading ? "Đang tải…" : configured ? "Đã cấu hình" : "Chưa cấu hình"}
          disabled
          readOnly
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <label className="stacked-field">
        BFL API key
        <input
          type="text"
          value="*****"
          disabled
          readOnly
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <p className="field-help">
        Điền BFL_API_KEY trong môi trường máy chủ rồi khởi động lại dịch vụ.
      </p>
      <ErrorMessage>{error}</ErrorMessage>
      <p className="field-help">Model: FLUX 3.1 Image fast (cố định).</p>
      </details>
      <button className="primary-button full" disabled={saving || !aiReady || checkingBackground} onClick={() => void apply()}>
        {saving ? "Đang lưu…" : "Áp dụng cấu hình"}
      </button>
    </dialog>
  );
}
