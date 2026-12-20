import type { ReactNode } from "react";
import { HomeLink } from "../HomeLink";
import "./portal.css";

export function PortalLayout({ children }: { children: ReactNode }) {
  return <div className="employee-portal">
    <a href="#portal-main" className="skip-link">Đến nội dung chính</a>
    <header className="portal-header">
      <HomeLink className="portal-brand" />
    </header>
    <main id="portal-main" className="portal-main">{children}</main>
    <footer className="portal-footer">Dữ liệu sự kiện được lưu và đồng bộ trên máy chủ.</footer>
  </div>;
}
