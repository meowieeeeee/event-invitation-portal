import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { exportEmployeeReport } from "../../activate/employees/excel";
import { GENERATION_LIMIT, type Employee } from "../../activate/employees/types";
import { NO_FILTERS, filterEmployees, summarize, type DirectoryFilters } from "./directory";
import { DeleteEmployeeDialog } from "./DeleteEmployeeDialog";
import { EmployeeDetail } from "./EmployeeDetail";
import { EmployeeDirectory } from "./EmployeeDirectory";
import { ProgressOverview } from "./ProgressOverview";
import { useDashboard } from "./useDashboard";

const NO_EMPLOYEES: Employee[] = [];

export function DashboardContent() {
  const { data, busy, error, action, setDefaultLimit, setEmployeeLimit, deleteEmployee } = useDashboard();
  const [filters, setFilters] = useState<DirectoryFilters>(NO_FILTERS), [page, setPage] = useState(0);
  const [detailId, setDetailId] = useState<string>(), [removing, setRemoving] = useState<Employee>(), [notice, setNotice] = useState("");

  useEffect(() => { document.title = "Quản lý thư mời · Manulife 2027"; }, []);
  const employees = data?.employees ?? NO_EMPLOYEES, defaultLimit = data?.generationLimit ?? GENERATION_LIMIT;
  const summary = useMemo(() => summarize(employees), [employees]);
  const visible = useMemo(() => filterEmployees(employees, filters), [employees, filters]);
  const detail = employees.find(person => person.id === detailId);
  const changeFilters = (patch: Partial<DirectoryFilters>) => { setFilters(value => ({ ...value, ...patch })); setPage(0); };

  return <>
    <div className="dashboard-band">
      <div className="dashboard-heading"><div><h1>Quản lý thư mời</h1><p>Hội nghị Phát động kinh doanh 2027</p></div>
        <button type="button" className="dashboard-outline" disabled={!data || busy} onClick={() => void action(async () => { if (data) await exportEmployeeReport(data); })}><Download size={17} aria-hidden="true" />Xuất báo cáo</button></div>
      <ProgressOverview summary={summary} loading={!data} filters={filters} onFilter={changeFilters} />
    </div>
    <main className="dashboard-main">
      {error && <p className="dashboard-error" role="alert">{error}</p>}
      {notice && <p className="dashboard-notice" role="status">{notice}</p>}
      <EmployeeDirectory loaded={!!data} total={employees.length} visible={visible} defaultLimit={defaultLimit} filters={filters} onFilter={changeFilters} page={page} onPage={setPage}
        onDefaultLimit={setDefaultLimit} onEmployeeLimit={setEmployeeLimit} onDetail={setDetailId} onDelete={setRemoving} />
    </main>
    {detail && <EmployeeDetail employee={detail} defaultLimit={defaultLimit} onLimit={limit => setEmployeeLimit(detail, limit)} onClose={() => setDetailId(undefined)} />}
    {removing && <DeleteEmployeeDialog key={removing.id} employee={removing} onClose={() => setRemoving(undefined)}
      onDelete={async password => { await deleteEmployee(removing, password); setRemoving(undefined); setNotice(`Đã xóa ${removing.name} (${removing.code}).`); }} />}
  </>;
}
