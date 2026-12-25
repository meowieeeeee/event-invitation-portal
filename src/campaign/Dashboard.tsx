import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, Route, Routes } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { portal } from "./api";
import { CAMPAIGN_ASSETS } from "./locations";
import { DashboardContent } from "./dashboard/DashboardContent";
import { DashboardShell } from "./dashboard/DashboardShell";
import { DataPage } from "./dashboard/DataPage";
import { QueuePage } from "./dashboard/QueuePage";
import { errorText } from "./dashboard/format";
import "./campaign.css";
import "./dashboard/dashboard.css";

export default function Dashboard() {
  const [authenticated, setAuthenticated] = useState(false), [checking, setChecking] = useState(true);
  const [username, setUsername] = useState(""), [password, setPassword] = useState(""), [signing, setSigning] = useState(false), [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(""); const loggingIn = useRef(false);
  useEffect(() => {
    document.title = "Quản lý thư mời · Manulife 2027";
    let active = true;
    void portal.session().then(session => { if (active) setAuthenticated(session.admin); })
      .catch(error => { if (active) setError(errorText(error)); }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, []);
  function login(event: FormEvent) {
    event.preventDefault(); if (loggingIn.current) return; loggingIn.current = true; setSigning(true); setError("");
    void portal.login("admin", username, password).then(() => { setAuthenticated(true); setPassword(""); setShowPassword(false); })
      .catch(error => setError(errorText(error))).finally(() => { loggingIn.current = false; setSigning(false); });
  }
  if (checking) return <main className="dashboard-login"><p role="status">Đang kiểm tra đăng nhập…</p></main>;
  if (authenticated) return <DashboardShell onLogout={async () => { await portal.logout("admin"); setAuthenticated(false); setPassword(""); }}><Routes>
    <Route index element={<DashboardContent />} />
    <Route path="hang-cho" element={<QueuePage />} />
    <Route path="du-lieu" element={<DataPage />} />
    <Route path="*" element={<Navigate to="/dashboard" replace />} />
  </Routes></DashboardShell>;
  return <main className="dashboard-login dashboard-signin">
    <div className="dashboard-signin-art">
      <img src={CAMPAIGN_ASSETS.background} alt="Manulife · Kỷ nguyên xanh · Stronger Faster Better" fetchPriority="high" />
      {/* The artwork carries the logo; on phones it is cropped to the title, so the logo is placed over it. */}
      <Link className="dashboard-signin-logo" to="/" aria-label="Trang nhận thư mời"><img src={CAMPAIGN_ASSETS.logo} alt="Manulife" /></Link>
    </div>
    <section className="dashboard-signin-form" aria-labelledby="signin-heading"><div>
      <h1 id="signin-heading">Quản trị sự kiện</h1><p className="dashboard-signin-intro">Đăng nhập để quản lý danh sách và thư mời.</p>
      <form onSubmit={login}>
        <div className="dashboard-signin-field"><label htmlFor="signin-username">Tài khoản</label>
          <input id="signin-username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={event => setUsername(event.target.value)} required maxLength={160} disabled={signing} /></div>
        <div className="dashboard-signin-field"><label htmlFor="signin-password">Mật khẩu</label>
          <div className="dashboard-signin-password">
            <input id="signin-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" autoCapitalize="none" spellCheck={false} value={password} onChange={event => setPassword(event.target.value)} required maxLength={128} disabled={signing} />
            <button type="button" aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"} disabled={signing} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}</button>
          </div></div>
        {error && <p className="dashboard-error" role="alert">{error}</p>}
        <button className="dashboard-primary" disabled={signing}>{signing ? "Đang đăng nhập…" : "Đăng nhập"}</button>
      </form>
      <Link className="dashboard-back" to="/">Về trang nhận thư mời</Link>
    </div></section>
  </main>;
}
