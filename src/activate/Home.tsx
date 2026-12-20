import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowRight, ShieldCheck, UserRound } from "lucide-react";
import { HomeLink } from "./HomeLink";
import "./home.css";

const screens = [
  { title: "Quản trị viên", to: "/admin", icon: ShieldCheck, description: "Import danh sách nhân viên, theo dõi lượt tạo ảnh và tham dự.", steps: [
    { title: "Đăng nhập", text: "Mở Quản trị viên và nhập mã demo 123456." },
    { title: "Import Excel", text: "Tải file mẫu, điền mã nhân viên và họ tên rồi import danh sách." },
    { title: "Theo dõi kết quả", text: "Xem ai đã tạo ảnh, số lượt đã dùng và trạng thái tham dự. Xuất báo cáo khi cần." },
  ] },
  { title: "Nhân viên", to: "/join", icon: UserRound, description: "Nhập mã nhân viên, tạo ảnh và nhận thiệp mời của bạn.", steps: [
    { title: "Nhập mã nhân viên", text: "Dùng mã đã được quản trị viên import trong danh sách." },
    { title: "Tạo ảnh của bạn", text: "Tải ảnh rõ mặt, chọn concept, kiểu avatar, pose và thêm prompt nếu muốn. Tối đa 5 ảnh thành công." },
    { title: "Nhận thiệp", text: "Bấm vào ảnh để xem lớn, chọn ảnh ưng ý, xác nhận tham dự và tải thiệp." },
  ] },
];

export default function Home() {
  const [activeScreen, setActiveScreen] = useState(screens[0].to);
  const guideRef = useRef<HTMLElement>(null);
  const activeGuide = screens.find(screen => screen.to === activeScreen)!;
  useEffect(() => { document.title = "Chọn màn hình · Thiệp Studio"; }, []);
  return (
    <div className="launch-page">
      <header className="launch-header"><HomeLink /></header>
      <main className="launch-main">
        <div className="launch-heading"><h1>Chọn màn hình để bắt đầu</h1><p>Tạo ảnh cá nhân, nhận thiệp mời và xác nhận tham dự.</p></div>
        <nav className="launch-grid" aria-label="Chọn màn hình">
          {screens.map(({ title, to, icon: Icon, description }) => (
            <div key={to} className={`launch-card ${activeScreen === to ? "launch-active" : ""}`}>
              <Link to={to} aria-label={title} className="launch-button" onMouseEnter={() => setActiveScreen(to)} onFocus={() => setActiveScreen(to)}>
                <span className="launch-icon"><Icon size={32} strokeWidth={1.6} aria-hidden="true" /></span>
                <div><h2>{title}</h2><p>{description}</p></div>
                <ArrowRight className="launch-arrow" size={28} strokeWidth={1.6} aria-hidden="true" />
              </Link>
              <button type="button" className="launch-guide-trigger" aria-label={`Xem hướng dẫn ${title}`} aria-controls="quick-guide" aria-pressed={activeScreen === to} onClick={() => {
                setActiveScreen(to);
                guideRef.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
              }}>Xem hướng dẫn <ArrowDown size={15} aria-hidden="true" /></button>
            </div>
          ))}
        </nav>
        <section id="quick-guide" ref={guideRef} className="launch-guide" aria-labelledby="quick-guide-title" aria-live="polite" aria-atomic="true">
          <h2 id="quick-guide-title">Hướng dẫn · {activeGuide.title}</h2>
          <ol className="launch-guide-steps">
            {activeGuide.steps.map(step => <li key={step.title}><h3>{step.title}</h3><p>{step.text}</p></li>)}
          </ol>
        </section>
      </main>
      <footer className="launch-footer">Dữ liệu sự kiện được dùng chung giữa các thiết bị.</footer>
    </div>
  );
}
