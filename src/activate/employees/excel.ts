import type { Cell } from "exceljs";
import { download } from "../images";
import { normalizeCode, validateEmployeeRow } from "./storage";
import { formatTime } from "./hooks";
import type { ImportRow, DashboardSnapshot } from "./types";
import { LOCATIONS, normalizeLocation } from "../../campaign/locations";

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "");
function text(cell: Cell) {
  if (cell.type === 6 || cell.type === 10) return ""; // Formula/error cells are not employee data.
  if (typeof cell.value === "number") {
    if (!Number.isSafeInteger(cell.value)) return "";
    if (/^0{2,}$/.test(cell.numFmt ?? "")) return String(cell.value).padStart(cell.numFmt.length, "0");
  }
  return cell.text.trim();
}

export async function readEmployeesExcel(file: File, requireLocation = false): Promise<ImportRow[]> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Hãy chọn file Excel .xlsx hoặc tải file mẫu bên dưới.");
  if (!file.size || file.size > 5 * 1024 * 1024) throw new Error("File Excel cần có dữ liệu và không vượt quá 5 MB.");
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(await file.arrayBuffer()); }
  catch { throw new Error("Không đọc được file Excel. Hãy lưu lại dưới dạng .xlsx rồi thử lại."); }
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount > 10_001) throw new Error("File cần có một bảng, tối đa 10.000 nhân viên.");
  let header = 0, codeColumn = 0, nameColumn = 0, locationColumn = 0;
  for (let r = 1; r <= Math.min(10, sheet.rowCount); r++) {
    let code = 0, name = 0, location = 0;
    sheet.getRow(r).eachCell((cell, column) => {
      const label = plain(cell.text);
      if (["manhanvien", "manv", "msnv", "masonhanvien", "employeecode", "code"].includes(label)) code = column;
      if (["hoten", "hovaten", "ten", "tennhanvien", "hotennhanvien", "fullname", "name"].includes(label)) name = column;
      if (["diadiem", "noitochuc", "location", "destination"].includes(label)) location = column;
    });
    if (code && name) { header = r; codeColumn = code; nameColumn = name; locationColumn = location; break; }
  }
  if (!header) throw new Error("Thiếu cột ma_nhan_vien và ho_ten. Hãy dùng file mẫu hoặc đặt lại tên cột.");
  if (requireLocation && !locationColumn) throw new Error("Thiếu cột dia_diem. Hãy dùng file mẫu gồm mã nhân viên, họ tên và địa điểm.");
  const rows: ImportRow[] = [], seen = new Set<string>();
  for (let r = header + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    if (!row.hasValues) continue;
    const code = normalizeCode(text(row.getCell(codeColumn))), name = text(row.getCell(nameColumn));
    let error = validateEmployeeRow(code, name);
    const rawLocation = locationColumn ? text(row.getCell(locationColumn)) : "", location = normalizeLocation(rawLocation);
    if (!error && (requireLocation || rawLocation) && !location) error = "Địa điểm cần là Đà Lạt hoặc Hạ Long";
    if (!error && seen.has(code)) error = "Mã trùng trong file";
    if (!error) seen.add(code);
    rows.push({ row: r, code, name, location, ...(error ? { error } : {}) });
  }
  if (!rows.length) throw new Error("File chưa có nhân viên. Hãy thêm dữ liệu bên dưới dòng tiêu đề.");
  return rows;
}
async function exportWorkbook(headers: string[], rows: (string | number)[][], filename: string) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Nhan vien");
  sheet.addRow(headers);
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF17624B" } };
  for (const row of rows) sheet.addRow(row);
  sheet.columns.forEach((column, index) => { column.width = index === 1 ? 32 : 24; });
  sheet.getColumn(1).numFmt = "@";
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  const bytes = await workbook.xlsx.writeBuffer();
  download(new Blob([new Uint8Array(bytes).buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
}
export function downloadEmployeeTemplate() {
  return exportWorkbook(["ma_nhan_vien", "ho_ten", "dia_diem"], [["ML001", "Nguyễn Minh Anh", "Đà Lạt"], ["ML002", "Trần Hoàng Nam", "Hạ Long"], ["ML003", "Lê Thị Mai", "Đà Lạt"], ["ML004", "Phạm Quang Huy", "Hạ Long"], ["ML005", "Võ Ngọc Linh", "Đà Lạt"]], "mau-nhan-vien.xlsx");
}
export function exportEmployeeReport(snapshot: DashboardSnapshot) {
  const failed = new Map<string, number>();
  for (const attempt of snapshot.attempts) if (attempt.status === "failed") failed.set(attempt.employeeId, (failed.get(attempt.employeeId) ?? 0) + 1);
  return exportWorkbook(["ma_nhan_vien", "ho_ten", "dia_diem", "ten_tren_thiep", "ten_dai_ly", "ma_dai_ly", "tao_thanh_cong", "dang_xu_ly", "tao_loi", "nhan_thu_moi", "nhan_luc"], snapshot.employees.map((employee) => [employee.code, employee.name, employee.location ? LOCATIONS[employee.location].label : "Chưa có địa điểm", employee.registeredName ?? "", employee.agencyName ?? "", employee.agencyCode ?? "", employee.generated, employee.pending, failed.get(employee.id) ?? 0, employee.receivedAt ? "Đã nhận" : "Chưa nhận", formatTime(employee.receivedAt)]), "bao-cao-nhan-thu-moi.xlsx");
}
