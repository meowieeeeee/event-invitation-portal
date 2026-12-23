import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import { SqliteStore } from "../server/sqlite-store";
import { storeService } from "../server/store-service";
import { CAMPAIGN } from "../src/activate/types";
import { CAMPAIGN_COMPOSITION_VERSION } from "../src/campaign/layout";
import { PORTRAIT_MATTE_VERSION } from "../src/activate/matte-version";

const run = promisify(execFile);

test("Nền xám quanh tóc: giữ mặt, tóc mảnh, áo xám và bỏ qua ảnh không phù hợp", async () => {
  const python = process.env.CUTOUT_PYTHON || resolve(".venv-cutout", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const { stderr } = await run(python, ["-m", "unittest", "discover", "-s", "tests", "-p", "test_neutral_matte.py"], { timeout: 30_000 });
  expect(stderr).toContain("Ran 7 tests");
  expect(stderr).toContain("OK");
});

test("Sửa matte cũ trên thiệp hiện tại giữ ảnh AI, lượt tạo, pose và ngày phát hành", () => {
  const db = new SqliteStore(":memory:");
  try {
    storeService(db, "employees/import", { rows: [{ code: "MATTE12", name: "Khách sửa nền", location: "dalat" }] });
    const person = storeService(db, "employees/find", { code: "MATTE12" });
    const { attempt, employee } = storeService(db, "attempts/reserve", { employeeId: person.id, requestId: "matte12", registration: { name: person.name, agencyName: "HCMC", agencyCode: "123456", location: "dalat" } });
    const source = db.asset(new Uint8Array([1, 2, 3]), "image/png");
    const repaired = db.asset(new Uint8Array([4, 5, 6]), "image/png");
    const selection = { pose: "better", outfit: "custom", model: "flux-3.1-image", seed: 1, palette: [] };
    storeService(db, "attempts/complete", { id: attempt.id, invitation: {
      id: attempt.invitationId, employeeId: employee.id, eventId: CAMPAIGN.id, code: "matte12-card",
      name: employee.registeredName, agency: employee.agencyName,
      campaign: { location: employee.location, agencyCode: employee.agencyCode, version: CAMPAIGN_COMPOSITION_VERSION },
      original: source, portraitSource: source, portrait: source, portraitMatteVersion: PORTRAIT_MATTE_VERSION - 1,
      preview: source, background: source, sourceVersion: 1, portraitVersion: 1, revision: 1, selection,
      createdAt: Date.now(), updatedAt: Date.now(), rsvp: "pending",
    } });
    const before = db.get("invitations", attempt.invitationId);
    const quota = db.get("employees", employee.id);
    const result = storeService(db, "campaign/recompose", { id: before.id, version: before._version, compositionVersion: CAMPAIGN_COMPOSITION_VERSION, portrait: repaired, card: repaired, matteVersion: PORTRAIT_MATTE_VERSION });
    expect(result.saved).toBe(true);
    const after = db.get("invitations", attempt.invitationId);
    expect(after.portraitMatteVersion).toBe(PORTRAIT_MATTE_VERSION);
    expect(after.portrait).toEqual(repaired);
    expect(after.issued.portrait).toEqual(repaired);
    expect(after.preview).toEqual(repaired);
    expect(after.portraitSource).toEqual(source);
    expect(after.original).toEqual(source);
    expect(after.selection).toEqual(selection);
    expect(after.issued.issuedAt).toBe(before.issued.issuedAt);
    expect(db.get("employees", employee.id)).toEqual(quota);
  } finally { db.close(); }
});
