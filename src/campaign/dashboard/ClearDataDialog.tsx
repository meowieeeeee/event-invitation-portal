import type { Employee } from "../../activate/employees/types";
import { SecondPasswordDialog } from "./SecondPasswordDialog";

type ClearDataDialogProps = { employees: Employee[]; onClear: (password: string) => Promise<void>; onClose: () => void };

export function ClearDataDialog({ employees, onClear, onClose }: ClearDataDialogProps) {
  const images = employees.reduce((total, person) => total + person.generated, 0), pending = employees.filter(person => person.pending > 0).length;
  return <SecondPasswordDialog title="Xóa toàn bộ dữ liệu?" submitLabel="Xóa toàn bộ" onConfirm={onClear} onClose={onClose}>
    <p><strong>{employees.length} nhân viên</strong>, <strong>{images} ảnh đã tạo</strong>, toàn bộ thư mời và lịch sử import sẽ bị xóa vĩnh viễn, không khôi phục được.</p>
    {pending > 0 && <p>{pending} người đang tạo ảnh, các lượt đó sẽ bị hủy.</p>}
    <p>Nên bấm “Xuất báo cáo” ở tab Quản lý thư mời để lưu danh sách trước khi xóa.</p>
  </SecondPasswordDialog>;
}
