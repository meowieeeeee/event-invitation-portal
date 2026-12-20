import { uuid } from "./uuid";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, LoaderCircle } from "lucide-react";
import {
  CampaignLayout,
  InvitationBackgroundField,
  UploadField,
  ErrorMessage,
} from "./ui";
import { useActivate } from "./context";
import { resolveInvitationBackground } from "./images";
import { generatePortrait } from "./ai";
import { withPortrait } from "./render";
import { saveInvite } from "./db";
import { CAMPAIGN, type Invite } from "./types";

import { CONCEPTS } from "./concepts";

export default function Create() {
  const { ai, aiReady, aiError, openConfig } = useActivate(),
    navigate = useNavigate();
  const [name, setName] = useState(""),
    [original, setOriginal] = useState<Blob>(),
    [background, setBackground] = useState<Blob>();
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false);
  const sending = useRef(false);
  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current || !aiReady) return;
    const issues: Record<string, string> = {};
    if (!name.trim()) issues.name = "Hãy nhập họ tên.";
    if (!original) issues.photo = "Hãy chọn ảnh chân dung.";
    setErrors(issues);
    if (Object.keys(issues).length) return;
    sending.current = true;
    setBusy(true);
    try {
      const bg = await resolveInvitationBackground(ai, background),
        now = Date.now();
      const base: Invite = {
        id: uuid(),
        code: uuid(),
        eventId: CAMPAIGN.id,
        name: name.trim(),
        agency: "",
        original: original!,
        background: bg,
        backgroundRevision: ai.backgroundRevision,
        sourceVersion: 1,
        revision: 0,
        rsvp: "pending",
        createdAt: now,
        updatedAt: now,
      };
      const invite = await withPortrait(
        base,
        await generatePortrait(original!, bg, ai),
      );
      await saveInvite(invite);
      navigate(`/invitations/${invite.id}`);
    } catch (e) {
      setErrors({
        ai:
          e instanceof Error ? e.message : "Chưa tạo được thiệp. Hãy thử lại.",
      });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <CampaignLayout>
      <header className="page-hero">
        <h1>Tạo thiệp mời</h1>
        <p>Nhập thông tin, tải ảnh chân dung và để AI dựng thiệp cho bạn.</p>
      </header>
      <div className="create-workspace">
        <form
          onSubmit={(e) => void create(e)}
          noValidate
          className="individual-form"
        >
          <fieldset disabled={busy || !aiReady} className="form-panel">
            <div className="active-concept">
              <p>Concept: <strong>{CONCEPTS[ai.concept ?? "business"].label}</strong> · {ai.portraitStyle === "photo" ? "Chân thực" : "Hoạt hình 3D"}</p>
              <button type="button" className="text-button" onClick={openConfig}>Đổi concept</button>
            </div>
            <h2 className="form-section-title">Thông tin khách mời</h2>
            <div className="form-row">
              <label htmlFor="agent-name">Họ và tên</label>
              <div>
                <input
                  id="agent-name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setErrors((prev) => ({ ...prev, name: "" }));
                  }}
                  maxLength={160}
                  placeholder="Nhập họ tên của bạn"
                  autoComplete="name"
                  aria-invalid={!!errors.name}
                />
                <ErrorMessage>{errors.name}</ErrorMessage>
              </div>
            </div>
            <div className="form-row photo-row">
              <h2 className="form-section-title">Ảnh chân dung</h2>
              <UploadField
                label="Ảnh chân dung"
                value={original}
                onChange={(blob) => {
                  setOriginal(blob);
                  setErrors((prev) => ({ ...prev, photo: "" }));
                }}
                disabled={busy}
                error={errors.photo}
              />
            </div>
            <InvitationBackgroundField
              background={ai.invitationBackground ?? background}
              onBackground={setBackground}
              disabled={busy || !!ai.backgroundRevision}
              shared={!!ai.backgroundRevision}
            />
            <ErrorMessage>{errors.ai || aiError}</ErrorMessage>
            {errors.ai && /cấu hình/i.test(errors.ai) && (
              <button
                type="button"
                className="text-button"
                onClick={openConfig}
              >
                Mở cấu hình demo
              </button>
            )}
            <button
              type="submit"
              className="primary-button create-button"
              disabled={busy}
            >
              {busy ? (
                <>
                  <LoaderCircle className="spin" size={19} />
                  Đang tạo chân dung AI…
                </>
              ) : (
                <>
                  Tạo thiệp mời
                  <ArrowRight size={20} />
                </>
              )}
            </button>
          </fieldset>
        </form>
        <aside className="create-preview" aria-label="Thiệp minh họa">
          <h2>Từ chân dung đến lời mời</h2>
          <div className="sample-invitation">
            <div className="sample-invitation-heading">
              <span>THƯ MỜI THAM DỰ</span>
              <strong>
                Kết nối hôm nay.
                <br />
                Kiến tạo ngày mai.
              </strong>
            </div>
            <img
              src="/studio/sample-portrait.png"
              alt="Chân dung 3D trên thiệp minh họa"
              width="1024"
              height="1536"
            />
            <div className="sample-invitation-name">
              <span>TRÂN TRỌNG KÍNH MỜI</span>
              <strong>Minh Anh</strong>
            </div>
          </div>
          <p>Thiệp minh họa · Bản của bạn sẽ được tạo sau khi gửi thông tin.</p>
        </aside>
      </div>
    </CampaignLayout>
  );
}
