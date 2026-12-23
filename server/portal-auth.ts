import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { SqliteStore, StoreError } from "./sqlite-store.ts";
import { CAMPAIGN } from "../src/activate/types.ts";
import { withLimit } from "./generation-limit.ts";

/** `secondPassword` is the second-level password asked for before employees are imported or deleted. */
export type PortalCredentials = { username?: string; password?: string; secondPassword?: string };
type Session = { role: "admin" | "employee"; employeeId?: string; expires: number };
const ttl = 8 * 60 * 60 * 1000;
const cookies = { admin: "event_admin_session", employee: "event_employee_session" };
export const NOT_QUALIFIED_CODE = "NOT_QUALIFIED"; // mirrored in src/campaign/CampaignNotice.tsx
export const NOT_QUALIFIED_MESSAGE = "Mã Số Đại Lý chưa nằm trong danh sách tạm đạt vé chương trình, Anh Chị Đại lý hãy nỗ lực hơn nữa đến ngày 31/12/2026 để nhận thư mời nhé!";
const SECOND_ATTEMPTS = 5, SECOND_LOCK_MS = 5 * 60_000;
const codeOf = (value: string) => value.normalize("NFKC").trim().toLocaleUpperCase("vi");
const equal = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export class PortalAuth {
  private sessions = new Map<string, Session>();
  private failures = new Map<string, { count: number; until: number }>();
  constructor(private credentials: PortalCredentials) {}
  private token(request: Request, role: Session["role"]) {
    return (request.headers.get("cookie") ?? "").split(";").map(value => value.trim()).find(value => value.startsWith(`${cookies[role]}=`))?.slice(cookies[role].length + 1);
  }
  session(request: Request, role: Session["role"]): Session | undefined {
    const token = this.token(request, role), session = token ? this.sessions.get(token) : undefined;
    if (!session || session.role !== role || session.expires <= Date.now()) {
      if (token) this.sessions.delete(token);
      return;
    }
    return session;
  }
  private cookie(request: Request, role: Session["role"], value: string, maxAge: number) {
    const secure = new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
    return `${cookies[role]}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
  }
  async handle(request: Request, db: SqliteStore): Promise<Response> {
    const headers = new Headers({ "Cache-Control": "no-store" });
    const path = new URL(request.url).pathname;
    if (path === "/api/auth/session" && request.method === "GET") {
      const employee = this.session(request, "employee");
      return Response.json({ admin: !!this.session(request, "admin"), employee: employee ? withLimit(db, db.get("employees", employee.employeeId!)) : undefined }, { headers });
    }
    if (request.method !== "POST") throw new StoreError("Phương thức chưa hợp lệ.", 405);
    const reader = request.body?.getReader(), chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) while (true) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > 4096) { void reader.cancel(); throw new StoreError("Thông tin đăng nhập quá dài.", 413); }
      chunks.push(part.value);
    }
    let input;
    try { input = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); }
    catch { throw new StoreError("Thông tin đăng nhập chưa hợp lệ."); }
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new StoreError("Thông tin đăng nhập chưa hợp lệ.");
    if (path === "/api/auth/logout") {
      const role = input.role === "admin" ? "admin" : "employee", token = this.token(request, role);
      if (token) this.sessions.delete(token);
      headers.set("Set-Cookie", this.cookie(request, role, "", 0));
      return Response.json({ ok: true }, { headers });
    }
    if (!["/api/auth/admin", "/api/auth/employee"].includes(path)) throw new StoreError("Không tìm thấy thao tác đăng nhập.", 404);
    const role = path.endsWith("/admin") ? "admin" : "employee";
    if (role === "admin" && (!this.credentials.username || !this.credentials.password)) throw new StoreError("Máy chủ chưa cấu hình tài khoản trong env.", 503);
    const login = typeof input.username === "string" ? input.username.trim().slice(0, 160) : "";
    const password = typeof input.password === "string" ? input.password : "";
    for (const [key, failure] of this.failures) if (failure.until < Date.now()) this.failures.delete(key);
    const key = `${role}:${login}`, failure = this.failures.get(key);
    if (failure && failure.count >= 8) throw new StoreError("Bạn đã thử đăng nhập nhiều lần. Hãy chờ một phút rồi thử lại.", 429);
    const employee = role === "employee" ? db.all("employees", "AND event_id=? AND code=?", [CAMPAIGN.id, codeOf(login)])[0] : undefined;
    // Employees sign in with their own ma_nhan_vien as password (same normalisation as the code); admin uses env.
    const passwordOk = role === "admin" ? equal(password, this.credentials.password ?? "") : !!employee && equal(codeOf(password.slice(0, 160)), employee.code);
    if (!passwordOk || (role === "admin" ? !equal(login, this.credentials.username ?? "") : !employee)) {
      if (this.failures.size < 2000 || failure) this.failures.set(key, { count: (failure?.count ?? 0) + 1, until: failure?.until ?? Date.now() + 60_000 });
      // Agency code not on the list: tell the agent directly, whatever password was typed.
      if (role === "employee" && !employee) throw new StoreError(NOT_QUALIFIED_MESSAGE, 403, NOT_QUALIFIED_CODE);
      throw new StoreError(role === "admin" ? "Tài khoản hoặc mật khẩu chưa đúng." : "Mã đại lý hoặc mật khẩu chưa đúng.", 401);
    }
    this.failures.delete(key);
    for (const [token, session] of this.sessions) if (session.expires <= Date.now()) this.sessions.delete(token);
    if (this.sessions.size >= 5000) throw new StoreError("Máy chủ đang có nhiều phiên đăng nhập. Hãy thử lại sau.", 503);
    const old = this.token(request, role); if (old) this.sessions.delete(old);
    const token = randomBytes(32).toString("base64url");
    this.sessions.set(token, { role, employeeId: employee?.id, expires: Date.now() + ttl });
    headers.set("Set-Cookie", this.cookie(request, role, token, ttl / 1000));
    return Response.json({ admin: role === "admin", employee: withLimit(db, employee) }, { headers });
  }
  /** Second-level check, on top of the admin session. The counter is shared by all sessions: signing in again does not reset it. */
  confirmSecondPassword(password: string) {
    const expected = this.credentials.secondPassword;
    if (!expected) throw new StoreError("Máy chủ chưa có mật khẩu cấp 2. Hãy đặt ADMIN_DELETE_PASSWORD trong .env rồi khởi động lại.", 503);
    const key = "second-password", saved = this.failures.get(key), failure = saved && saved.until > Date.now() ? saved : undefined;
    if (failure && failure.count >= SECOND_ATTEMPTS) throw new StoreError("Đã nhập sai mật khẩu cấp 2 nhiều lần. Hãy chờ 5 phút rồi thử lại.", 429);
    if (!equal(password, expected)) {
      this.failures.set(key, { count: (failure?.count ?? 0) + 1, until: Date.now() + SECOND_LOCK_MS });
      throw new StoreError("Mật khẩu cấp 2 chưa đúng.", 403);
    }
    this.failures.delete(key);
  }
  /** Signs a deleted employee out everywhere. */
  revokeEmployee(employeeId: string) {
    for (const [token, session] of this.sessions) if (session.employeeId === employeeId) this.sessions.delete(token);
  }
  /** Signs every guest out, after all employees are removed. Admin sessions stay. */
  revokeAllEmployees() {
    for (const [token, session] of this.sessions) if (session.role === "employee") this.sessions.delete(token);
  }
  authorize(request: Request, operation: string, db: SqliteStore, args?: any) {
    if (operation === "status" || operation === "configuration/get") return;
    if (this.session(request, "admin")) return;
    const session = this.session(request, "employee");
    if (!session) throw new StoreError("Hãy đăng nhập để tiếp tục.", 401);
    const allowed = ["employees/get", "employees/snapshot", "employees/images", "employees/select", "attempts/reserve", "attempts/renew", "attempts/fail", "attempts/complete", "invitations/get", "campaign/recompose"];
    if (!allowed.includes(operation)) throw new StoreError("Tài khoản không có quyền thực hiện thao tác này.", 403);
    if (args === undefined) return;
    if (operation === "attempts/reserve" && !args.registration) throw new StoreError("Hãy điền thông tin nhận thư mời.");
    if (operation === "attempts/complete" && !args.invitation?.campaign) throw new StoreError("Thiệp sự kiện chưa hoàn tất.");
    let owner = args.employeeId;
    if (["employees/get", "employees/snapshot"].includes(operation)) owner = args.id;
    if (["attempts/renew", "attempts/fail"].includes(operation)) owner = db.get("attempts", args.id)?.employeeId;
    if (operation === "attempts/complete") owner = args.invitation?.employeeId;
    if (["invitations/get", "campaign/recompose"].includes(operation)) owner = db.get("invitations", args.id)?.employeeId;
    if (!owner || owner !== session.employeeId) throw new StoreError("Không tìm thấy hồ sơ của bạn.", 403);
  }
}
