import type { Employee } from "../../activate/employees/types";
import { SecondPasswordDialog } from "./SecondPasswordDialog";

type DeleteEmployeeDialogProps = { employee: Employee; onDelete: (password: string) => Promise<void>; onClose: () => void };

export function DeleteEmployeeDialog({ employee, onDelete, onClose }: DeleteEmployeeDialogProps) {
  return <SecondPasswordDialog title={`Xóa ${employee.name}?`} submitLabel="Xóa nhân viên" onConfirm={onDelete} onClose={onClose}>
    <p>Mã {employee.code}. Hồ sơ{employee.generated > 0 ? `, thư mời và ${employee.generated} ảnh đã tạo` : ""} sẽ bị xóa vĩnh viễn, không khôi phục được.{employee.pending > 0 && " Người này đang tạo ảnh, lượt đó sẽ bị hủy."}</p>
  </SecondPasswordDialog>;
}
