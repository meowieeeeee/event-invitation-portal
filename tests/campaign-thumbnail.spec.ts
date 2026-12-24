import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import { createDataHandler } from "../server/data-handler";
import { SqliteStore } from "../server/sqlite-store";

const png = readFileSync("public/nhan-thu-moi/avatar.png"), jpeg = Buffer.from([255, 216, 255, 217]);
const get = (handle: (request: Request) => Promise<Response>, id: string) => handle(new Request(`http://test.local/api/assets/${id}/thumbnail`));

test("Ảnh xem trước: tạo một lần, lưu cạnh ảnh gốc, xóa cùng ảnh gốc", async () => {
  const folder = mkdtempSync(join(tmpdir(), "thumb-")), db = new SqliteStore(join(folder, "db.sqlite"), { imageDir: join(folder, "images") });
  try {
    const { $asset: id } = db.asset(png, "image/png"); let made = 0; const sizes: string[] = [];
    const handle = createDataHandler(db, false, undefined, async (_id, _bytes, size) => { made++; sizes.push(size); return jpeg; });
    for (let i = 0; i < 2; i++) {
      const response = await get(handle, id);
      expect(response.headers.get("content-type")).toBe("image/jpeg");
      expect(Buffer.from(await response.arrayBuffer())).toEqual(jpeg);
    }
    expect(made).toBe(1);
    expect((await handle(new Request(`http://test.local/api/assets/${id}/preview`))).headers.get("content-type")).toBe("image/jpeg"); expect(sizes).toEqual(["thumbnail", "preview"]);
    expect((await handle(new Request(`http://test.local/api/assets/${id}/other`))).status).toBe(404);
    const shard = join(folder, "images", id.slice(0, 2));
    expect(existsSync(join(shard, `${id}.thumb.jpg`))).toBe(true);
    db.transaction(() => db.removeUnusedAssets([id]));
    expect(readdirSync(shard)).toEqual([]);
  } finally { db.close(); rmSync(folder, { recursive: true, force: true }); }
});
test("Không tạo được ảnh xem trước thì trả ảnh gốc và không cache", async () => {
  const db = new SqliteStore(":memory:");
  try {
    const { $asset: id } = db.asset(png, "image/png");
    const response = await get(createDataHandler(db, false, undefined, async () => { throw new Error("no python"); }), id);
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(png);
  } finally { db.close(); }
});
