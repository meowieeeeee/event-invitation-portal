import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { ActivateProvider } from "./activate/context";
import { Configuration } from "./activate/ui";
import Create from "./activate/Create";
import { StorageMigration } from "./activate/StorageMigration";
const Invitation = lazy(() => import("./activate/Invitation"));
const InvitationList = lazy(() =>
  import("./activate/Invitation").then((m) => ({ default: m.InvitationList })),
);
const Kiosk = lazy(() => import("./activate/Kiosk"));
const Led = lazy(() => import("./activate/LedScreen"));
const Admin = lazy(() => import("./activate/employees/Admin"));
const Employee = lazy(() => import("./activate/employees/Employee"));
const Join = lazy(() => import("./activate/employees/Employee").then((module) => ({ default: module.Join })));
const Recipient = lazy(() => import("./campaign/Recipient"));
const Dashboard = lazy(() => import("./campaign/Dashboard"));
export default function App() {
  return <Suspense fallback={<main className="route-loading" role="status">Đang tải…</main>}><Routes>
    <Route path="/" element={<Recipient />} />
    <Route path="/nhan-thu-moi" element={<Recipient />} />
    <Route path="/dashboard/*" element={<Dashboard />} />
    <Route path="/admin/*" element={<Navigate to="/dashboard" replace />} />
    <Route path="/join" element={<Navigate to="/" replace />} />
    <Route path="/employee/*" element={<Navigate to="/" replace />} />
    <Route path="/*" element={<LegacyApp />} />
  </Routes></Suspense>;
}
function LegacyApp() {
  return (
    <ActivateProvider>
      <StorageMigration />
      <Suspense
        fallback={
          <main className="route-loading" role="status">
            Đang tải…
          </main>
        }
      >
        <Routes>
          <Route path="/create" element={<Create />} />
          <Route path="/invitations" element={<InvitationList />} />
          <Route path="/invitations/:id" element={<Invitation />} />
          <Route path="/kiosk" element={<Kiosk />} />
          <Route path="/demo/kiosk" element={<Kiosk />} />
          <Route path="/led" element={<Led />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/admin/login" element={<Admin />} />
          <Route path="/join" element={<Join />} />
          <Route path="/employee" element={<Navigate to="/employee/create" replace />} />
          <Route path="/employee/create" element={<Employee />} />
          <Route path="/employee/result" element={<Employee />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <Configuration />
    </ActivateProvider>
  );
}
