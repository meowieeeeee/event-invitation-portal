import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { errorText } from "./format";
import { SecondPasswordField } from "./SecondPasswordField";

type SecondPasswordDialogProps = { title: string; children: ReactNode; submitLabel: string; onConfirm: (password: string) => Promise<void>; onClose: () => void };

/** Permanent removal, confirmed with the second-level password. The server is what verifies it. */
export function SecondPasswordDialog({ title, children, submitLabel, onConfirm, onClose }: SecondPasswordDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null), field = useRef<HTMLInputElement>(null), sending = useRef(false);
  const [password, setPassword] = useState(""), [deleting, setDeleting] = useState(false), [error, setError] = useState("");
  useEffect(() => { const element = dialog.current!; element.showModal(); field.current?.focus(); return () => element.close(); }, []);
  const close = () => { if (!sending.current) onClose(); };
  async function submit(event: FormEvent) {
    event.preventDefault(); if (sending.current) return;
    sending.current = true; setDeleting(true); setError("");
    // The parent closes this dialog on success.
    try { await onConfirm(password); }
    catch (error) { setError(errorText(error)); setPassword(""); requestAnimationFrame(() => field.current?.focus()); }
    finally { sending.current = false; setDeleting(false); }
  }
  return <dialog ref={dialog} className="dashboard-detail dashboard-delete" aria-labelledby="delete-heading" aria-describedby="delete-description" onCancel={event => { event.preventDefault(); close(); }}>
    <h2 id="delete-heading">{title}</h2>
    <div id="delete-description">{children}</div>
    <form onSubmit={event => void submit(event)}>
      <SecondPasswordField ref={field} value={password} onChange={setPassword} error={error} disabled={deleting} />
      <div className="dashboard-delete-actions"><button type="button" className="dashboard-cancel" disabled={deleting} onClick={close}>Hủy</button><button className="dashboard-danger" disabled={deleting || !password}>{deleting ? "Đang xóa…" : submitLabel}</button></div>
    </form>
  </dialog>;
}
