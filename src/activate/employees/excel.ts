import type { Cell } from "exceljs";
import { download } from "../images";
import { normalizeCode, validateAgency, validateEmployeeRow } from "./storage";
import { normalizeLocation } from "../../campaign/locations";
import { formatTime } from "./hooks";
import type { ImportRow, DashboardSnapshot } from "./types";

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "");
function text(cell: Cell) {
  if (cell.type === 6 || cell.type === 10) return ""; // Formula/error cells are not employee data.
  if (typeof cell.value === "number") {
    if (!Number.isSafeInteger(cell.value)) return "";
    if (/^0{2,}$/.test(cell.numFmt ?? "")) return String(cell.value).padStart(cell.numFmt.length, "0");
  }
  return cell.text.trim();
}

export async function readEmployeesExcel(file: File): Promise<ImportRow[]> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Hãy chọn file Excel .xlsx hoặc tải file mẫu bên dưới.");
  if (!file.size || file.size > 5 * 1024 * 1024) throw new Error("File Excel cần có dữ liệu và không vượt quá 5 MB.");
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(await file.arrayBuffer()); }
  catch { throw new Error("Không đọc được file Excel. Hãy lưu lại dưới dạng .xlsx rồi thử lại."); }
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount > 10_001) throw new Error("File cần có một bảng, tối đa 10.000 nhân viên.");
  let header = 0, codeColumn = 0, nameColumn = 0, agencyNameColumn = 0, agencyCodeColumn = 0, locationColumn = 0;
  for (let r = 1; r <= Math.min(10, sheet.rowCount); r++) {
    let code = 0, name = 0, agencyName = 0, agencyCode = 0, location = 0;
    sheet.getRow(r).eachCell((cell, column) => {
      const label = plain(cell.text);
      if (["manhanvien", "manv", "msnv", "masonhanvien", "employeecode", "code"].includes(label)) code = column;
      if (["hoten", "hovaten", "ten", "tennhanvien", "hotennhanvien", "fullname", "name"].includes(label)) name = column;
      if (["tendaily", "daily", "agencyname", "agency"].includes(label)) agencyName = column;
      if (["madaily", "masodaily", "msdl", "agencycode"].includes(label)) agencyCode = column;
      if (["diadiem", "noithamdu", "location"].includes(label)) location = column;
    });
    if (code && name) { header = r; codeColumn = code; nameColumn = name; agencyNameColumn = agencyName; agencyCodeColumn = agencyCode; locationColumn = location; break; }
  }
  if (!header) throw new Error("Thiếu cột ma_nhan_vien và ho_ten. Hãy dùng file mẫu hoặc đặt lại tên cột.");
  const rows: ImportRow[] = [], seen = new Set<string>();
  for (let r = header + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    if (!row.hasValues) continue;
    const code = normalizeCode(text(row.getCell(codeColumn))), name = text(row.getCell(nameColumn));
    const agencyName = agencyNameColumn ? text(row.getCell(agencyNameColumn)) : "";
    const agencyCode = agencyCodeColumn ? text(row.getCell(agencyCodeColumn)) : "";
    const locationText = locationColumn ? text(row.getCell(locationColumn)) : "", location = normalizeLocation(locationText);
    let error = validateEmployeeRow(code, name) || validateAgency(agencyName, agencyCode);
    if (!error && locationText && !location) error = "Địa điểm cần là Đà Lạt hoặc Hạ Long";
    if (!error && seen.has(code)) error = "Mã trùng trong file";
    if (!error) seen.add(code);
    rows.push({ row: r, code, name, ...(agencyName ? { agencyName } : {}), ...(agencyCode ? { agencyCode } : {}), ...(location ? { location } : {}), ...(error ? { error } : {}) });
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
  return exportWorkbook(["ma_nhan_vien", "ho_ten", "ten_dai_ly", "ma_dai_ly", "dia_diem"], [
    ["ML001", "Nguyễn Minh Anh", "HCMC", "000123", "Đà Lạt"], ["ML002", "Trần Hoàng Nam", "Hà Nội", "000456", "Hạ Long"],
    ["ML003", "Lê Thị Mai", "Đà Nẵng", "000789", "Đà Lạt"], ["ML004", "Phạm Quang Huy", "Cần Thơ", "001012", "Hạ Long"],
    ["ML005", "Võ Ngọc Linh", "Hải Phòng", "001345", "Đà Lạt"],
  ], "mau-nhan-vien.xlsx");
}
export function exportEmployeeReport(snapshot: DashboardSnapshot) {
  const failed = new Map<string, number>();
  for (const attempt of snapshot.attempts) if (attempt.status === "failed") failed.set(attempt.employeeId, (failed.get(attempt.employeeId) ?? 0) + 1);
  return exportWorkbook(["ma_nhan_vien", "ho_ten", "ten_tren_thiep", "ten_dai_ly", "ma_dai_ly", "tao_thanh_cong", "dang_xu_ly", "tao_loi", "nhan_thu_moi", "nhan_luc"], snapshot.employees.map((employee) => [employee.code, employee.name, employee.registeredName ?? "", employee.agencyName ?? "", employee.agencyCode ?? "", employee.generated, employee.pending, failed.get(employee.id) ?? 0, employee.receivedAt ? "Đã nhận" : "Chưa nhận", formatTime(employee.receivedAt)]), "bao-cao-nhan-thu-moi.xlsx");
}
