import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import { Composer } from "../server/composer";
import { BusyError } from "../server/concurrency";
import { InvitationJobs, createInvitationHandler, type JobOptions } from "../server/invitation-jobs";
import { SqliteStore } from "../server/sqlite-store";
import { storeService } from "../server/store-service";
import { followInvitation } from "../src/campaign/follow-invitation";
import type { JobRequest } from "../src/campaign/invitation-job";
import { CAMPAIGN } from "../src/activate/types";

const png = readFileSync("public/nhan-thu-moi/avatar.png"), face = { x: .4, y: .1, width: .2, height: .2 };
const request = (patch: Partial<JobRequest> = {}): JobRequest => ({ requestId: crypto.randomUUID(), pose: "better", agencyName: "HCMC", location: "dalat", ...patch });
function setup(patch: Partial<ConstructorParameters<typeof InvitationJobs>[1]> = {}, options: JobOptions = {}) {
  const folder = mkdtempSync(join(tmpdir(), "job-")), db = new SqliteStore(join(folder, "db.sqlite"), { imageDir: join(folder, "images") });
  storeService(db, "employees/import", { rows: [{ code: "A1", name: "Nguyễn Văn A" }, { code: "B2", name: "Trần Thị B" }], filename: "a.xlsx" });
  const [a, b] = ["A1", "B2"].map(code => db.all("employees", "AND code=?", [code])[0]!);
  let generated = 0;
  const jobs = new InvitationJobs(db, {
    cutout: async (_, mode) => mode === "cutout" ? { bytes: png, elapsedMs: 1 } : { bytes: png, elapsedMs: 1, face, count: 1 },
    generate: async (_, onStart) => { generated++; onStart?.(); return new Response(png, { headers: { "Content-Type": "image/png" } }); },
    composer: { card: async () => png, referencesFor: async () => ({ shirt: png, pose: png, hand: png }) }, ...patch,
  }, { busyDelayMs: 1, ...options });
  const person = (id: string) => storeService(db, "employees/get", { id });
  const settled = (id: string) => expect.poll(() => jobs.status(id).state).not.toBe("running");
  return { db, jobs, a, b, person, settled, generated: () => generated, done: () => { jobs.close(); db.close(); rmSync(folder, { recursive: true, force: true }); } };
}

test("Tạo trọn thư mời trên máy chủ; gửi trùng không tạo hai lần, không trừ hai lượt", async () => {
  const s = setup();
  try {
    const first = request();
    expect(s.jobs.start(s.a.id, first, png).state).toBe("running"); s.jobs.start(s.a.id, first, png);
    await s.settled(s.a.id); const status = s.jobs.status(s.a.id);
    expect(status.state).toBe("done"); expect(s.generated()).toBe(1); expect(s.jobs.start(s.a.id, first, png)).toEqual(status);
    const person = s.person(s.a.id), saved = storeService(s.db, "invitations/get", { id: person.selectedId });
    expect(person).toMatchObject({ generated: 1, pending: 0, location: "dalat", agencyName: "HCMC" }); expect(person.receivedAt).toBeGreaterThan(0);
    expect(saved).toMatchObject({ name: "Nguyễn Văn A", campaign: { location: "dalat", agencyCode: "A1" }, selection: { pose: "better" } });
    for (const key of ["original", "portrait", "portraitSource", "portraitIdentity", "preview"]) expect(saved[key].$asset, key).toMatch(/^[a-f0-9]{64}$/);
    expect(saved.issued.card).toEqual(saved.preview);
  } finally { s.done(); }
});
test("Cột VIP: VIP ẩn khu vực và mã, KHACHMOI chỉ ẩn mã, để trống thì in đủ", async () => {
  const printed: unknown[] = [];
  const s = setup({ composer: { card: async ({ agencyName, agencyCode }) => { printed.push([agencyName, agencyCode]); return png; }, referencesFor: async () => ({ shirt: png, pose: png, hand: png }) } });
  try {
    const add = (rows: object[]) => storeService(s.db, "employees/import", { rows, filename: "vip.xlsx" });
    expect(add([{ code: "V1", name: "Khách V", agencyName: "Huế", guestType: "vip" }, { code: "K1", name: "Khách K", agencyName: "Huế", guestType: "KHACHMOI" }, { code: "X1", name: "Sai", guestType: "VIPP" }])).toMatchObject({ inserted: 2, invalid: 1 });
    // Re-importing fills the column for people already in the list, and never replaces a stored value.
    expect(add([{ code: "A1", name: "Nguyễn Văn A", guestType: "vip" }, { code: "V1", name: "Khách V", guestType: "khachmoi" }])).toMatchObject({ updatedLocations: 1, skipped: 1 });
    const expected = { V1: ["", ""], K1: ["Huế", ""], A1: ["", ""], B2: ["HCMC", "B2"] };
    for (const [code, text] of Object.entries(expected)) {
      const { id } = storeService(s.db, "employees/find", { code });
      s.jobs.start(id, request(), png); await s.settled(id);
      expect(s.jobs.status(id).state).toBe("done"); expect(printed.pop(), code).toEqual(text);
      const person = s.person(id);
      expect(storeService(s.db, "invitations/get", { id: person.selectedId }).campaign.guestType).toBe(person.guestType);
    }
  } finally { s.done(); }
});
test("Lỗi thì hoàn lượt và nói rõ lý do", async () => {
  const cases = [
    [{ cutout: async () => ({ bytes: png, elapsedMs: 1, face: null, count: 2 }) }, "nhiều khuôn mặt"],
    [{ cutout: async () => ({ bytes: png, elapsedMs: 1, face: null, count: 0 }) }, "Chưa nhìn rõ khuôn mặt"],
    [{ generate: async () => Response.json({ error: "BFL đã chặn bằng bộ lọc nội dung." }, { status: 422 }) }, "bộ lọc nội dung"],
    [{ composer: { card: async () => { throw new Error("/app/secret/path"); }, referencesFor: async () => ({ shirt: png, pose: png, hand: png }) } }, "Chưa tạo được thư mời"],
  ] as const;
  for (const [patch, text] of cases) {
    const s = setup(patch as never);
    try {
      s.jobs.start(s.a.id, request(), png); await s.settled(s.a.id);
      const status = s.jobs.status(s.a.id); expect(status.state).toBe("failed"); expect(JSON.stringify(status)).toContain(text); expect(JSON.stringify(status)).not.toContain("secret");
      expect(s.person(s.a.id)).toMatchObject({ generated: 0, pending: 0 });
      s.jobs.start(s.a.id, request(), png); // The guest may try again at once.
    } finally { s.done(); }
  }
});
test("Hàng chờ đầy hoặc BFL quá tải: đợi rồi làm tiếp, không báo lỗi cho khách", async () => {
  let cuts = 0, calls = 0;
  const s = setup({
    cutout: async (_, mode) => { if (++cuts === 1) throw new BusyError("đầy", "QUEUE_FULL", 1); return { bytes: png, elapsedMs: 1, ...(mode === "cutout" ? {} : { face, count: 1 }) }; },
    generate: async () => ++calls < 3 ? Response.json({ error: "bận", code: calls === 1 ? "QUEUE_FULL" : "PROVIDER_BUSY" }, { status: 429 }) : new Response(png, { headers: { "Content-Type": "image/png" } }),
  });
  try { s.jobs.start(s.a.id, request(), png); await s.settled(s.a.id); expect(s.jobs.status(s.a.id).state).toBe("done"); expect(calls).toBe(3); }
  finally { s.done(); }
});
test("Tách nền trả luôn tọa độ mặt thì không phân tích lại; thời gian từng đoạn được lưu", async () => {
  const modes: string[] = [], cards: string[] = []; let used: unknown;
  const s = setup({
    cutout: async (_, mode) => { modes.push(mode); return { bytes: png, elapsedMs: 1, face, count: 1 }; },
    generate: async (_, onStart) => { await new Promise(resolve => setTimeout(resolve, 60)); onStart?.(); await new Promise(resolve => setTimeout(resolve, 80)); return new Response(png, { headers: { "Content-Type": "image/png", "Server-Timing": "draw;dur=60, download;dur=20" } }); },
    composer: { card: async request => { used = request.face; return png; }, referencesFor: async () => ({ shirt: png, pose: png, hand: png }) }, onCard: id => cards.push(id),
  });
  try {
    const sent = request(); s.jobs.start(s.a.id, sent, png, 1_234); await s.settled(s.a.id);
    expect(modes).toEqual(["identity", "cutout"]); expect(used).toEqual(face);
    expect(cards).toEqual([storeService(s.db, "invitations/get", { id: s.person(s.a.id).selectedId }).preview.$asset]);
    const { timings } = s.db.get("attempts", sent.requestId); expect(timings).toMatchObject({ upload: 1_234, download: 20 });
    expect(timings.queued).toBeGreaterThanOrEqual(50); expect(timings.queued).toBeLessThan(120); expect(timings.draw).toBeGreaterThanOrEqual(50); expect(timings.draw).toBeLessThan(120);
  } finally { s.done(); }
});
test("Tách nền không tìm thấy mặt: vẫn ghép, không phân tích thêm lần nữa", async () => {
  const modes: string[] = [];
  const s = setup({ cutout: async (_, mode) => { modes.push(mode); return { bytes: png, elapsedMs: 1, face: mode === "identity" ? face : null, count: 1 }; } });
  try { s.jobs.start(s.a.id, request(), png); await s.settled(s.a.id); expect(s.jobs.status(s.a.id).state).toBe("done"); expect(modes).toEqual(["identity", "cutout"]); } finally { s.done(); }
});
test("Đếm số người ở từng bước, đúng thứ tự xử lý", async () => {
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; }); let calls = 0;
  const s = setup({ generate: async (_, onStart) => { if (++calls === 1) onStart?.(); await gate; return new Response(png, { headers: { "Content-Type": "image/png" } }); } });
  const people = () => Object.fromEntries(s.jobs.load().map(step => [step.stage, step.people]));
  try {
    expect(s.jobs.load().map(step => step.stage)).toEqual(["identity", "queued", "portrait", "cutout", "compose"]);
    s.jobs.start(s.a.id, request(), png); s.jobs.start(s.b.id, request(), png);
    await expect.poll(people).toEqual({ identity: 0, queued: 1, portrait: 1, cutout: 0, compose: 0 });
    expect(s.jobs.load(Date.now() + 5_000).find(step => step.stage === "queued")!.longestMs).toBeGreaterThanOrEqual(5_000);
    release(); await s.settled(s.a.id); await s.settled(s.b.id);
    expect(Object.values(people())).toEqual([0, 0, 0, 0, 0]);
  } finally { release(); s.done(); }
});
test("Hết hạn mức BFL thì báo ngay, không thử mãi", async () => {
  let calls = 0; const s = setup({ generate: async () => { calls++; return Response.json({ error: "hết hạn mức", code: "PROVIDER_QUOTA" }, { status: 429 }); } });
  try { s.jobs.start(s.a.id, request(), png); await s.settled(s.a.id); expect(s.jobs.status(s.a.id).state).toBe("failed"); expect(calls).toBe(1); } finally { s.done(); }
});
test("Nhân viên bị xóa giữa chừng: không để lại ảnh; máy chủ khởi động lại: hoàn lượt", async () => {
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  const s = setup({ composer: { card: async () => { await gate; return png; }, referencesFor: async () => ({ shirt: png, pose: png, hand: png }) } });
  try {
    s.jobs.start(s.a.id, request(), png); await expect.poll(() => JSON.stringify(s.jobs.status(s.a.id))).toContain("compose");
    storeService(s.db, "employees/delete", { employeeId: s.a.id }); release(); await s.settled(s.a.id);
    expect(s.jobs.status(s.a.id).state).toBe("failed"); expect(s.db.assetIds()).toEqual([]);
    storeService(s.db, "attempts/reserve", { employeeId: s.b.id, requestId: "old", registration: { location: "halong" } }); expect(s.person(s.b.id).pending).toBe(1);
    s.jobs.recover(); expect(s.person(s.b.id)).toMatchObject({ pending: 0, generated: 0 });
  } finally { s.done(); }
});
test("API: chỉ khách đã đăng nhập, chỉ thấy lượt của chính mình, từ chối dữ liệu sai", async () => {
  const s = setup(); let who: string | undefined;
  const handle = createInvitationHandler(s.jobs, { session: () => who ? { role: "employee", employeeId: who, expires: Infinity } : undefined });
  const send = (fields: Record<string, string | Blob>, headers = {}) => { const form = new FormData(); for (const [key, value] of Object.entries(fields)) form.set(key, value); return handle(new Request("http://t.local/api/invitations/create", { method: "POST", body: form, headers })); };
  const photo = new Blob([png], { type: "image/png" }), status = async () => (await handle(new Request("http://t.local/api/invitations/status"))).json();
  try {
    expect((await send({ ...request(), photo })).status).toBe(401);
    who = s.a.id;
    expect((await send({ ...request(), photo }, { origin: "http://evil.local" })).status).toBe(403);
    expect((await send({ ...request(), pose: "../x", photo })).status).toBe(400);
    expect((await send({ ...request() })).status).toBe(400);
    expect((await send({ ...request(), photo: new Blob(["<svg/>"]) })).status).toBe(400);
    expect((await send({ ...request(), photo: new Blob([new Uint8Array(16 * 1024 * 1024)]) })).status).toBe(413);
    expect(s.person(s.a.id).pending).toBe(0); expect(await status()).toEqual({ state: "none" });
    // An id sent by the browser is ignored: the job belongs to the session.
    expect((await send({ ...request(), employeeId: s.b.id, photo })).status).toBe(202);
    await s.settled(s.a.id); expect((await status()).state).toBe("done");
    who = s.b.id; expect(await status()).toEqual({ state: "none" });
  } finally { s.done(); }
});
test("Theo dõi: rớt mạng và lỗi proxy chỉ làm hỏi lại", async () => {
  const real = globalThis.fetch, stages: string[] = []; let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    if (calls === 1) return Response.json({ state: "running", id: "x", stage: "portrait", stageMs: 5 });
    if (calls === 2) throw new TypeError("network");
    if (calls === 3) return new Response("<html>524</html>", { status: 524 });
    return Response.json({ state: "done", id: "x", invitationId: "i" });
  }) as typeof fetch;
  try { expect(await followInvitation(job => stages.push(job.stage), new AbortController().signal, { pollMs: 1 })).toEqual({ state: "done", id: "x", invitationId: "i" }); expect(stages).toEqual(["portrait"]); expect(calls).toBe(4); }
  finally { globalThis.fetch = real; }
});
test("Bộ ghép thư mời: PNG 1080x1920, ảnh mẫu tối đa 511 px, lỗi một ảnh không làm hỏng ảnh sau", async () => {
  const composer = new Composer(process.cwd(), 2), size = (bytes: Uint8Array) => [Buffer.from(bytes).readUInt32BE(16), Buffer.from(bytes).readUInt32BE(20)];
  const card = { location: "halong" as const, name: "Nguyễn Thị Hoàng Anh Ánh Dương", agencyName: "", agencyCode: "001", face };
  try {
    await expect(composer.card({ ...card, portrait: new Uint8Array([1, 2, 3]) })).rejects.toThrow();
    for (const image of await Promise.all([1, 2, 3].map(() => composer.card({ ...card, portrait: png })))) expect(size(image)).toEqual([1080, 1920]);
    const { shirt, pose, hand } = await composer.referencesFor("faster");
    for (const image of [shirt, pose, hand]) expect(Math.max(...size(image))).toBeLessThanOrEqual(511);
    expect(size(shirt)[0]! / size(shirt)[1]!).toBeLessThan(.7); // A fabric swatch, without the flat sleeves.
  } finally { composer.close(); }
});
