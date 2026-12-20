import { useState, useSyncExternalStore } from "react";
import { CheckCircle2, LoaderCircle, X } from "lucide-react";
import { getMigrationState, subscribeMigration } from "./legacy-migration";

export function StorageMigration() {
  const state = useSyncExternalStore(subscribeMigration, getMigrationState);
  const [closed, setClosed] = useState(false);
  if (closed || state.phase === "idle" || (!state.total && state.phase !== "error")) return null;
  return <div className={`data-transfer data-transfer-${state.phase}`} role={state.phase === "error" ? "alert" : "status"}>
    {state.phase === "moving" ? <LoaderCircle className="spin" size={18} /> : <CheckCircle2 size={18} />}
    <div>{state.phase === "moving" ? `Đang chuyển dữ liệu cũ: ${state.completed}/${state.total} mục…` : state.phase === "error" ? state.error : `Đã chuyển ${state.completed} mục dữ liệu cũ. Bản gốc trong trình duyệt vẫn được giữ.`}
      {state.conflicts > 0 && <small>{state.conflicts} mục trùng được lưu riêng. Quản trị viên có thể tải bản sao trong danh sách nhân viên.</small>}</div>
    {state.phase === "error" ? <button type="button" onClick={() => window.location.reload()}>Tải lại</button> : state.phase === "done" && <button type="button" aria-label="Đóng thông báo chuyển dữ liệu" onClick={() => setClosed(true)}><X size={18} /></button>}
  </div>;
}
