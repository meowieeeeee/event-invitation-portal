import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { portal } from "./api";
import { CAMPAIGN_ASSETS } from "./locations";
import { DashboardContent } from "./dashboard/DashboardContent";
import { errorText } from "./dashboard/format";
import "./campaign.css";
import "./dashboard/dashboard.css";

export default function Dashboard() {
  const [authenticated, setAuthenticated] = useState(false), [checking, setChecking] = useState(true);
  const [username, setUsername] = useState(""), [password, setPassword] = useState(""), [signing, setSigning] = useState(false);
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
    void portal.login("admin", username, password).then(() => { setAuthenticated(true); setPassword(""); })
      .catch(error => setError(errorText(error))).finally(() => { loggingIn.current = false; setSigning(false); });
  }
  if (checking) return <main className="dashboard-login"><p role="status">Đang kiểm tra đăng nhập…</p></main>;
  if (authenticated) return <DashboardContent onLogout={async () => { await portal.logout("admin"); setAuthenticated(false); setPassword(""); }} />;
  return <main className="dashboard-login"><section className="dashboard-login-panel">
    <Link to="/" aria-label="Trang nhận thư mời"><img src={CAMPAIGN_ASSETS.logo} alt="Manulife" /></Link>
    <h1>Quản trị sự kiện</h1><p>Đăng nhập để quản lý danh sách và thư mời.</p>
    <form onSubmit={login}>
      <label>Tài khoản<input name="username" autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required maxLength={160} disabled={signing} /></label>
      <label>Mật khẩu<input name="password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required maxLength={128} disabled={signing} /></label>
      {error && <p className="dashboard-error" role="alert">{error}</p>}
      <button className="dashboard-primary" disabled={signing}>{signing ? "Đang đăng nhập…" : "Đăng nhập"}</button>
    </form><Link className="dashboard-back" to="/">Về trang nhận thư mời</Link>
  </section></main>;
}
