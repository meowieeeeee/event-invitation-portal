import { useEffect } from "react";
import { QueueStatusPanel } from "../QueueStatusPanel";
import { AttemptTable } from "./AttemptTable";

export function QueuePage() {
  useEffect(() => { document.title = "Quản lý hàng chờ · Manulife 2027"; }, []);
  return <>
    <div className="dashboard-band">
      <div className="dashboard-heading"><div><h1>Quản lý hàng chờ</h1><p>Theo dõi từng lượt tạo ảnh của khách</p></div></div>
      <QueueStatusPanel />
    </div>
    <main className="dashboard-queue-main"><AttemptTable /></main>
  </>;
}
