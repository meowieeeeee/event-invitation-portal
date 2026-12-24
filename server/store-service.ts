import { PORTRAIT_MATTE_VERSION } from "../src/activate/matte-version.ts";
import { createHash, randomUUID } from "node:crypto";
import { SqliteStore, StoreError, type StoreName } from "./sqlite-store.ts";
import { CAMPAIGN, type LedState } from "../src/activate/types.ts";
import { normalizeAI, DEFAULT_AI } from "../src/activate/concepts.ts";
import { GENERATION_LEASE_MS, MAX_GENERATION_LIMIT, type Employee, type GenerationAttempt, type EmployeeInvitation, type ImportRow } from "../src/activate/employees/types.ts";
import { publishReady } from "../src/activate/publication.ts";
import { enqueueLedState, advanceLedState, LED_QUEUE_DELAY } from "../src/activate/led-state.ts";
import { normalizeLocation } from "../src/campaign/locations.ts";
import { normalizeGuestType } from "../src/campaign/guest-type.ts";
import { JOB_STAGES, TimingsSchema } from "../src/campaign/invitation-job.ts";
import { CAMPAIGN_COMPOSITION_VERSION, CAMPAIGN_LAYOUT_VERSION } from "../src/campaign/layout.ts";
import { LIMIT_SETTING, defaultLimit, limitOf, withLimit } from "./generation-limit.ts";

const codeOf = (value: string) => value.normalize("NFKC").trim().toLocaleUpperCase("vi");
const validate = (code: string, name: string) => !code || !/^[\p{L}\p{N}_.-]{1,64}$/u.test(code) || !name || name.length > 160;
/** Only known steps with sane numbers are kept. */
const timingsOf = (value: unknown) => { const parsed = TimingsSchema.safeParse(value); return parsed.success ? { timings: parsed.data } : {}; };
const fail = (message: string, status = 400): never => { throw new StoreError(message, status); };

export function storeService(db: SqliteStore, operation: string, args: any = {}, testMode = false): any {
  const get = (store: StoreName, id: string) => db.get(store, id);
  const put = (store: StoreName, value: any, key?: string) => db.put(store, value, key);
  const employee = (id: string): Employee => {
    const person = get("employees", id);
    return person?.eventId === CAMPAIGN.id ? person : fail("Hãy nhập lại mã đại lý.", 404);
  };
  const registration = (person: Employee, value: any): Employee => {
    // Imported profile data is authoritative and locked: the form may only fill a field the import left empty.
    // The name always comes from the employee list.
    const stored = (field: string | undefined) => field?.trim() ?? "";
    const chosen = normalizeLocation(person.location) ?? normalizeLocation(value?.location);
    if (!chosen) return fail(value?.location === undefined ? "Hồ sơ chưa có địa điểm tham dự. Vui lòng liên hệ ban tổ chức." : "Địa điểm không hợp lệ. Hãy chọn Đà Lạt hoặc Hạ Long.");
    if (person.pending > 0) return fail("Ảnh của bạn đang được xử lý. Hãy chờ hoàn tất trước khi tạo tiếp.", 409);
    const name = person.name.trim();
    const agencyName = stored(person.agencyName) || String(value?.agencyName ?? "").trim();
    // ma_dai_ly is merged into ma_nhan_vien: the agency code is always the employee code.
    const agencyCode = person.code;
    if (!name || name.length > 160 || agencyName.length > 120 || !agencyCode || agencyCode.length > 64 || /[\r\n\x00-\x1f]/.test(name+agencyName+agencyCode)) return fail("Hãy điền đủ tên và mã đại lý hợp lệ.");
    return { ...person, registeredName: name, agencyName, agencyCode, location: chosen };
  };
  const recover = (now = Date.now()) => {
    for (const attempt of db.all<GenerationAttempt>("attempts", "AND status='pending'")) {
      if (attempt.expiresAt > now) continue;
      const person = get("employees", attempt.employeeId);
      if (person) put("employees", { ...person, pending: Math.max(0, person.pending - 1), updatedAt: now });
      put("attempts", { ...attempt, status: "failed", finishedAt: now, error: "Phiên tạo bị gián đoạn. Lượt tạo đã được hoàn lại." });
    }
  };
  return db.transaction(() => {
    switch (operation) {
      case "status": return { instanceId: db.instanceId, storage: "sqlite" };
      case "migration/identify": return createHash("sha256").update(JSON.stringify(args.manifest)).digest("hex");
      case "employees/import": {
        if (!Array.isArray(args.rows) || args.rows.length > 10_000) return fail("Danh sách tối đa 10.000 nhân viên.");
        const summary = { id: randomUUID(), eventId: CAMPAIGN.id, filename: String(args.filename ?? "").slice(0, 255), inserted: 0, skipped: 0, invalid: 0, updatedLocations: 0, createdAt: Date.now() };
        for (const row of args.rows as ImportRow[]) {
          const code = codeOf(String(row.code ?? "")), name = String(row.name ?? "").trim();
          const location = normalizeLocation(row.location);
          const agencyName = String(row.agencyName ?? "").trim(), agencyCode = code; // ma_dai_ly merged into ma_nhan_vien
          const guestType = normalizeGuestType(row.guestType);
          const badAgency = agencyName.length > 120 || agencyCode.length > 64 || /[\r\n\x00-\x1f]/.test(agencyName + agencyCode);
          if (row.error || validate(code, name) || badAgency || (row.guestType && !guestType) || ((args.requireLocation || row.location !== undefined) && !location)) { summary.invalid++; continue; }
          const existing = db.all<Employee>("employees", "AND event_id=? AND code=?", [CAMPAIGN.id, code])[0];
          if (existing) {
            // Only fill profile fields that are still empty; never overwrite what is stored.
            const filled: Partial<Employee> = {
              ...(!existing.location && location ? { location } : {}),
              ...(!existing.agencyName && agencyName ? { agencyName } : {}),
              ...(!existing.guestType && guestType ? { guestType } : {}),
              ...(existing.agencyCode !== agencyCode ? { agencyCode } : {}),
            };
            if (Object.keys(filled).length) { put("employees", { ...existing, ...filled, updatedAt: Date.now() }); summary.updatedLocations++; }
            else summary.skipped++;
            continue;
          }
          const now = Date.now();
          put("employees", { id: randomUUID(), eventId: CAMPAIGN.id, code, name, location, ...(agencyName ? { agencyName } : {}), ...(agencyCode ? { agencyCode } : {}), ...(guestType ? { guestType } : {}), generated: 0, pending: 0, rsvp: "pending", createdAt: now, updatedAt: now });
          summary.inserted++;
        }
        put("imports", summary); return summary;
      }
      case "employees/find": return db.all("employees", "AND event_id=? AND code=?", [CAMPAIGN.id, codeOf(String(args.code ?? ""))])[0];
      case "employees/get": { const value = get("employees", args.id); return value?.eventId === CAMPAIGN.id ? withLimit(db, value) : undefined; }
      case "employees/refund-expired": recover(); return;
      case "employees/recover": recover(testMode && typeof args.now === "number" ? args.now : Date.now()); return;
      case "employees/snapshot": {
        recover(); const value = get("employees", args.id);
        return { employee: value?.eventId === CAMPAIGN.id ? withLimit(db, value) : undefined, attempts: db.all("attempts", "AND employee_id=? ORDER BY created_at DESC", [args.id]) };
      }
      case "employees/dashboard": {
        recover();
        const employees = db.all<Employee>("employees", "AND event_id=?", [CAMPAIGN.id]).sort((a,b) => a.code.localeCompare(b.code, "vi", { numeric: true })).map(person => withLimit(db, person));
        const ids = new Set(employees.map(e => e.id));
        return { employees, attempts: db.all<GenerationAttempt>("attempts").filter(a => ids.has(a.employeeId)), imports: db.all("imports", "AND event_id=? ORDER BY created_at DESC LIMIT 20", [CAMPAIGN.id]), legacyArchives: db.count("archive"), generationLimit: defaultLimit(db) };
      }
      case "attempts/reserve": {
        recover();
        const existing = get("attempts", args.requestId);
        if (existing) { if (existing.employeeId !== args.employeeId) return fail("Yêu cầu tạo ảnh không hợp lệ."); return { attempt: existing, reused: true }; }
        const original = employee(args.employeeId);
        const person = args.registration ? registration(original, args.registration) : original;
        const limit = limitOf(db, person);
        if (person.generated + person.pending >= limit) return fail(person.generated >= limit ? "Bạn đã hết lượt tạo ảnh. Hãy chọn ảnh đã có để tham dự và tải thiệp." : "Các lượt còn lại đang được xử lý. Hãy chờ ảnh hoàn tất.", 409);
        const ai = args.preferences ? normalizeAI(args.preferences) : undefined;
        if (ai?.concept === "custom" && !ai.conceptDescription) return fail("Hãy mô tả concept tùy chỉnh trước khi tạo ảnh.");
        const preferences = ai ? { concept: ai.concept ?? "business", portraitStyle: ai.portraitStyle ?? "3d", pose: ai.pose ?? "stronger", conceptDescription: ai.conceptDescription ?? "" } : person.preferences;
        const now = Date.now();
        const attempt = { id: args.requestId, employeeId: person.id, invitationId: `employee-${randomUUID()}`, status: "pending", createdAt: now, expiresAt: now + GENERATION_LEASE_MS };
        put("employees", { ...person, preferences, pending: person.pending + 1, updatedAt: now }); put("attempts", attempt);
        return { attempt, reused: false, employee: withLimit(db, { ...person, preferences, pending: person.pending + 1, updatedAt: now }) };
      }
      case "attempts/renew": {
        const attempt = get("attempts", args.id);
        if (attempt?.status === "pending" && attempt.expiresAt > Date.now()) put("attempts", { ...attempt, expiresAt: Date.now() + GENERATION_LEASE_MS });
        return;
      }
      case "attempts/fail": {
        const attempt = get("attempts", args.id);
        if (attempt?.status === "pending") {
          const person = get("employees", attempt.employeeId), now = Date.now();
          if (person) put("employees", { ...person, pending: Math.max(0, person.pending - 1), updatedAt: now });
          put("attempts", { ...attempt, status: "failed", error: String(args.error).slice(0,500), finishedAt: now,
            ...(JOB_STAGES.includes(args.stage) ? { failedStage: args.stage } : {}), ...(typeof args.detail === "string" && args.detail ? { detail: args.detail.slice(0,100) } : {}), ...timingsOf(args.timings) });
        }
        return;
      }
      case "attempts/complete": {
        const attempt = get("attempts", args.id), image = args.invitation as EmployeeInvitation;
        if (!attempt || attempt.employeeId !== image?.employeeId || attempt.invitationId !== image?.id || image.eventId !== CAMPAIGN.id) return fail("Kết quả tạo ảnh không khớp với lượt đã đăng ký.");
        if (attempt.status === "succeeded") return;
        if (attempt.status !== "pending" || attempt.expiresAt <= Date.now()) return fail("Phiên tạo đã hết hạn. Hãy tạo lại; lượt lỗi không bị trừ.", 409);
        if (!image.preview?.size || !image.portrait?.size || !image.selection) return fail("Ảnh chưa hoàn tất. Lượt tạo không bị trừ.");
        // The quota was checked at reserve time; an admin lowering the limit meanwhile must not discard an image already generated.
        const person = employee(attempt.employeeId);
        const now = Date.now();
        if (image.campaign && (image.campaign.location !== person.location || image.name !== person.registeredName || (image.agency ?? "") !== (person.agencyName ?? "") || image.campaign.agencyCode !== person.agencyCode)) return fail("Thông tin thiệp không khớp hồ sơ đăng ký. Vui lòng kiểm tra lại.");
        if (image.campaign && person.selectedId) {
          const old = get("invitations", person.selectedId);
          if (old) put("invitations", { ...old, issued: undefined });
        }
        put("invitations", image.campaign ? { ...publishReady(image), rsvp: person.rsvp } : { ...image, issued: undefined, rsvp: "pending" });
        put("employees", { ...person, generated: person.generated + 1, pending: Math.max(0, person.pending - 1), ...(image.campaign ? { selectedId: image.id, receivedAt: now } : {}), updatedAt: now });
        put("attempts", { ...attempt, status: "succeeded", finishedAt: now, ...timingsOf(args.timings) }); return;
      }
      case "settings/generation-limit": {
        const limit = Number(args.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_GENERATION_LIMIT) return fail(`Số ảnh mỗi người cần từ 1 đến ${MAX_GENERATION_LIMIT}.`);
        put("settings", limit, LIMIT_SETTING); return limit;
      }
      case "employees/limit": {
        const person = employee(args.employeeId), next: Employee = { ...person, updatedAt: Date.now() };
        if (args.limit === null) delete next.generationLimit;
        else {
          const limit = Number(args.limit);
          if (!Number.isInteger(limit) || limit < 0 || limit > MAX_GENERATION_LIMIT) return fail(`Số ảnh cần từ 0 đến ${MAX_GENERATION_LIMIT}.`);
          next.generationLimit = limit;
        }
        return withLimit(db, put("employees", next));
      }
      // The second-level password is checked in data-handler before this runs.
      case "employees/delete": {
        const person = employee(args.employeeId), images = db.all("invitations", "AND employee_id=?", [person.id]);
        const attempts = db.all<GenerationAttempt>("attempts", "AND employee_id=?", [person.id]);
        const assets = JSON.stringify([person, images]).matchAll(/"\$asset":"([a-f0-9]{64})"/g);
        const ids = Array.from(assets, match => match[1]!);
        for (const image of images) db.delete("invitations", image.id);
        for (const attempt of attempts) db.delete("attempts", attempt.id);
        db.delete("employees", person.id);
        db.removeUnusedAssets(ids);
        return { id: person.id, code: person.code, name: person.name, images: images.length };
      }
      // Same check as above. Event settings and the migration log stay: without the log, an old browser could upload its data again.
      case "employees/clear": {
        const result = { employees: db.count("employees"), images: db.count("invitations") };
        for (const store of ["employees", "attempts", "invitations", "imports", "archive"] as const) db.clear(store);
        for (const id of ["led-current", "led-ack"]) db.delete("settings", id); // Point at removed cards.
        db.removeUnusedAssets(db.assetIds());
        return result;
      }
      case "employees/images": return db.all("invitations", "AND employee_id=? ORDER BY created_at", [args.employeeId]);
      case "employees/select": {
        const person = employee(args.employeeId), image = get("invitations", args.invitationId);
        if (!image || image.employeeId !== person.id) return fail("Không tìm thấy ảnh của nhân viên này.", 404);
        const published = publishReady(image);
        if (person.selectedId && person.selectedId !== image.id) { const old = get("invitations", person.selectedId); if (old) put("invitations", { ...old, issued: undefined }); }
        put("invitations", { ...published, employeeId: person.id, rsvp: person.rsvp });
        put("employees", { ...person, selectedId: image.id, updatedAt: Date.now() }); return;
      }
      case "employees/respond": {
        if (!["yes","no"].includes(args.rsvp)) return fail("Phản hồi tham dự chưa hợp lệ.");
        const person = employee(args.employeeId), selected = person.selectedId ? get("invitations", person.selectedId) : undefined;
        if (!selected?.issued) return fail("Hãy chọn ảnh trước khi xác nhận tham dự.");
        const now = Date.now();
        put("employees", { ...person, rsvp: args.rsvp, respondedAt: now, updatedAt: now });
        put("invitations", { ...selected, rsvp: args.rsvp, updatedAt: now }); return;
      }
      case "invitations/get": return get("invitations", args.id);
      case "campaign/recompose": {
        const current = get("invitations", args.id);
        if (!current?.campaign) return fail("Không tìm thấy thiệp sự kiện.", 404);
        const repairMatte = !!current.portraitSource && (current.portraitMatteVersion ?? 0) < PORTRAIT_MATTE_VERSION && args.matteVersion === PORTRAIT_MATTE_VERSION;
        if (current._version !== args.version || (current.campaign.version >= CAMPAIGN_COMPOSITION_VERSION && !repairMatte)) return { saved: false, record: current };
        if (repairMatte && (!args.portrait?.size || args.portrait.type !== "image/png")) return fail("Chân dung tách nền chưa hợp lệ.");
        if (args.compositionVersion !== CAMPAIGN_COMPOSITION_VERSION || !args.card?.size || args.card.type !== "image/png") return fail("Bố cục thiệp chưa hợp lệ.");
        // Rebuild only derived pixels; retain source identity, receipt, quota and selection.
        const matte = repairMatte ? { portrait: args.portrait, portraitMatteVersion: PORTRAIT_MATTE_VERSION } : {};
        const next = { ...current, ...matte, campaign: { ...current.campaign, version: CAMPAIGN_COMPOSITION_VERSION }, layoutVersion: CAMPAIGN_LAYOUT_VERSION, preview: args.card,
          issued: current.issued ? { ...current.issued, ...matte, card: args.card, layoutVersion: CAMPAIGN_LAYOUT_VERSION } : undefined };
        return { saved: true, record: put("invitations", next) };
      }
      case "invitations/find": return db.all("invitations", "AND code=?", [args.code])[0];
      case "invitations/list": return db.all("invitations", "AND employee_id IS NULL ORDER BY created_at DESC");
      case "invitations/save": {
        const value = args.record;
        if (value?.eventId !== CAMPAIGN.id || value.employeeId) return fail("Mã sự kiện hoặc thiệp chưa hợp lệ.");
        put("invitations", { ...value, updatedAt: Date.now() }); return;
      }
      case "invitations/patch": {
        const current = get("invitations", args.id);
        if (!current || current.employeeId) return fail("Không tìm thấy thiệp trên máy chủ.", 404);
        return put("invitations", { ...current, ...args.patch, id: current.id, code: current.code, eventId: current.eventId, employeeId: current.employeeId, updatedAt: Date.now() });
      }
      case "invitations/repair": {
        const current = get("invitations", args.id);
        if (!current) return undefined;
        if (current.campaign) return { saved: true, record: current };
        if (current._version !== args.version) return { saved: false, record: current };
        const clean = args.record;
        const backgroundRevision = get("settings", "event-config")?.settings?.backgroundRevision;
        if (backgroundRevision && (clean.backgroundRevision !== backgroundRevision || (current.issued && clean.issued?.backgroundRevision !== backgroundRevision))) return { saved: false, record: current };
        const next = { ...current, portrait: clean.portrait, portraitMatteVersion: clean.portraitMatteVersion, preview: clean.preview, layoutVersion: clean.layoutVersion,
          background: clean.background, backgroundRevision: clean.backgroundRevision, theme: clean.theme,
          issued: current.issued && clean.issued ? { ...current.issued, portrait: clean.issued.portrait, portraitSource: clean.issued.portraitSource, portraitMatteVersion: clean.issued.portraitMatteVersion, card: clean.issued.card, layoutVersion: clean.issued.layoutVersion, background: clean.issued.background, backgroundRevision: clean.issued.backgroundRevision, theme: clean.issued.theme } : current.issued };
        return { saved: true, record: put("invitations", next) };
      }
      case "configuration/get": {
        const config = get("settings", "event-config"), revision = config?.revision ?? "default";
        return { revision, settings: revision !== args.revision ? normalizeAI(config?.settings ?? DEFAULT_AI) : undefined };
      }
      case "configuration/save": {
        const settings = normalizeAI(args.settings);
        if (settings.concept === "custom" && !settings.conceptDescription) return fail("Hãy mô tả concept tùy chỉnh trước khi áp dụng.");
        const previous = normalizeAI(get("settings", "event-config")?.settings ?? DEFAULT_AI);
        const assetKey = (value: unknown) => (value as { $asset?: string } | undefined)?.$asset;
        settings.backgroundRevision = assetKey(settings.invitationBackground) !== assetKey(previous.invitationBackground) ? randomUUID() : previous.backgroundRevision;
        put("settings", { revision: randomUUID(), settings }, "event-config"); return;
      }
      case "configuration/background/save": {
        const previous = normalizeAI(get("settings", "event-config")?.settings ?? DEFAULT_AI), background = args.background;
        if (background && (!background.size || background.size > 5*1024*1024 || !["image/png", "image/jpeg"].includes(background.type))) return fail("Nền thiệp cần là ảnh JPG/PNG tối đa 5 MB.");
        const same = (previous.invitationBackground as unknown as { $asset?: string } | undefined)?.$asset === background?.$asset;
        const settings = { ...previous, invitationBackground: background, conceptBackgrounds: undefined, backgroundRevision: same && previous.backgroundRevision ? previous.backgroundRevision : randomUUID() };
        put("settings", { revision: randomUUID(), settings }, "event-config"); return;
      }
      case "led/background/get": {
        const revision = get("settings", "led-background-revision") ?? "default";
        return { revision, background: revision !== args.revision ? get("settings", "led-background") : undefined };
      }
      case "led/background/save": {
        if (args.background) put("settings", args.background, "led-background"); else db.delete("settings", "led-background");
        put("settings", randomUUID(), "led-background-revision"); return;
      }
      case "led/get": return get("settings", "led-current");
      case "led/save": put("settings", args.value, "led-current"); return;
      case "led/enqueue": { const state = enqueueLedState(get("settings", "led-current"), args.invitationId, args.settings); put("settings", state, "led-current"); return state; }
      case "led/snapshot": {
        const current = get("settings", "led-current"), state = current ? advanceLedState(current) : undefined;
        if (state && state !== current) put("settings", state, "led-current");
        return { state, ack: get("settings", "led-ack") };
      }
      case "led/confirm": {
        const current = get("settings", "led-current") as LedState | undefined, now = Date.now();
        if (!current || current.id !== args.id) return;
        let state = current;
        if (current.scene) {
          if (!args.error) state = { ...current, startedAt: current.startedAt ?? now, scene: { ...current.scene, ...(current.scene.queue.length && current.scene.nextAt === undefined ? { nextAt: now + LED_QUEUE_DELAY } : {}) } };
        } else {
          const pending = !!current.invitationId && current.duration !== undefined && current.startedAt === undefined;
          if (current.invitationId && !pending && current.expiresAt <= now) return;
          if (pending && !args.error) state = { ...current, startedAt: now, expiresAt: now + current.duration! * 1000 };
        }
        const ack = { id: args.id, at: now, ...(args.error ? { error: args.error } : {}) };
        put("settings", state, "led-current"); put("settings", ack, "led-ack"); return { state, ack };
      }
      case "migration/archive": return db.all("archive");
      case "migration/import": {
        const { source, kind, key, value } = args;
        if (typeof source !== "string" || !source || typeof key !== "string") return fail("Thông tin chuyển dữ liệu chưa hợp lệ.");
        const done = db.migrationResult(source, kind, key); if (done) return done;
        let result = { imported: 0, conflicts: 0 };
        if (kind === "employee") {
          const person = value.employee;
          if (person?.eventId !== CAMPAIGN.id) return fail("Dữ liệu thuộc sự kiện khác.");
          const duplicate = get("employees", person.id) ?? db.all("employees", "AND event_id=? AND code=?", [person.eventId, person.code])[0];
          if (duplicate) { put("archive", { id: `${source}:${key}`, source, kind, value, createdAt: Date.now() }); result.conflicts++; }
          else {
            put("employees", { ...person, pending: 0 });
            for (const image of value.invitations ?? []) put("invitations", image);
            for (const attempt of value.attempts ?? []) put("attempts", attempt.status === "pending" ? { ...attempt, status: "failed", finishedAt: Date.now(), error: "Phiên tạo cũ đã kết thúc khi chuyển dữ liệu. Lượt tạo được hoàn lại." } : attempt);
            result.imported++;
          }
        } else {
          const store: StoreName = kind === "invitation" ? "invitations" : kind === "import" ? "imports" : kind === "setting" ? "settings" : "archive";
          if (get(store, key) === undefined) { put(store, value, key); result.imported++; }
          else { put("archive", { id: `${source}:${kind}:${key}`, source, kind, value, createdAt: Date.now() }); result.conflicts++; }
        }
        db.saveMigration(source, kind, key, result); return result;
      }
      case "test/reset": if (testMode) { db.reset(); return; } break;
      case "test/get": if (testMode && ["employees","attempts","invitations","imports","settings"].includes(args.store)) return get(args.store, args.id); break;
      case "test/put": if (testMode && ["employees","attempts","invitations","imports","settings"].includes(args.store)) return put(args.store, args.value, args.key); break;
    }
    return fail("Không tìm thấy thao tác dữ liệu.", 404);
  });
}
