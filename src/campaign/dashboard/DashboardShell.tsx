import { useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { Database, ExternalLink, ListOrdered, LogOut, Mail } from "lucide-react";
import { CAMPAIGN_ASSETS } from "../locations";
import { errorText } from "./format";

/** Frame of the admin area: navigation on the left (on top on small screens), the open page beside it. */
export function DashboardShell({ onLogout, children }: { onLogout: () => Promise<void>; children: ReactNode }) {
  const [leaving, setLeaving] = useState(false), [error, setError] = useState("");
  const logout = () => { setLeaving(true); setError(""); void onLogout().catch(error => { setError(errorText(error)); setLeaving(false); }); };
  return <div className="event-dashboard">
    <header className="dashboard-sidebar">
      <Link className="dashboard-logo" to="/" aria-label="Trang nhận thư mời"><img src={CAMPAIGN_ASSETS.logo} alt="Manulife" /></Link>
      <nav className="dashboard-nav" aria-label="Quản trị">
        <NavLink to="/dashboard" end><Mail size={18} aria-hidden="true" />Quản lý thư mời</NavLink>
        <NavLink to="/dashboard/hang-cho"><ListOrdered size={18} aria-hidden="true" />Quản lý hàng chờ</NavLink>
        <NavLink to="/dashboard/du-lieu"><Database size={18} aria-hidden="true" />Quản lý dữ liệu</NavLink>
      </nav>
      <div className="dashboard-account">
        {error && <p role="alert">{error}</p>}
        <Link to="/"><ExternalLink size={16} aria-hidden="true" />Trang nhận thư mời</Link>
        <button type="button" disabled={leaving} onClick={logout}><LogOut size={16} aria-hidden="true" />Đăng xuất</button>
        <small>Version 1.0.1</small>
      </div>
    </header>
    <div className="dashboard-page">{children}</div>
  </div>;
}
