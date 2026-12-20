import { Link } from "react-router-dom";
import { Mail } from "lucide-react";

export function HomeLink({ className = "home-link" }: { className?: string }) {
  return <Link to="/" className={className} aria-label="Trang chủ Thiệp Studio"><Mail size={27} strokeWidth={1.7} aria-hidden="true" /><span>Thiệp Studio</span></Link>;
}
