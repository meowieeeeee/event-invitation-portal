import type { ReactNode } from "react";
import { HomeLink } from "./HomeLink";

export function StandaloneLayout({ children }: { children: ReactNode }) {
  return <div className="standalone-page">
    <a className="skip-link" href="#standalone-main">Đến nội dung chính</a>
    <header className="standalone-header"><div><HomeLink /></div></header>
    <main className="standalone-main" id="standalone-main">{children}</main>
  </div>;
}
