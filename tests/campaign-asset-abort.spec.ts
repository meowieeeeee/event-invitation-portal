import { createServer, get, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, readdirSync, readlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import { dataProxy } from "../server/data-handler";
import { SqliteStore } from "../server/sqlite-store";

test("Khách ngắt khi đang tải ảnh: máy chủ đóng file, tải lại vẫn đủ ảnh", async () => {
  test.skip(process.platform !== "linux", "Đếm file đang mở qua /proc");
  const dir = mkdtempSync(join(tmpdir(), "portal-abort-")), images = join(dir, "images"), path = join(dir, "db.sqlite");
  const seed = new SqliteStore(path, { imageDir: images }), size = 30_000_000, id = seed.asset(new Uint8Array(size).fill(7), "image/png").$asset; seed.close();
  const opened = () => readdirSync("/proc/self/fd").filter(fd => { try { return readlinkSync(`/proc/self/fd/${fd}`).startsWith(images); } catch { return false; } }).length;
  const stack: ((req: IncomingMessage, res: ServerResponse, next: () => void) => void)[] = [];
  const server = createServer((req, res) => stack[0]!(req, res, () => { res.statusCode = 404; res.end(); }));
  try {
    (dataProxy(path, false, undefined, images).configureServer as unknown as (host: unknown) => void)({ middlewares: { use: (fn: never) => stack.push(fn) }, httpServer: server });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/assets/${id}`;
    for (let i = 0; i < 10; i++) await new Promise<void>(resolve => { const request = get(url, response => response.once("data", () => { request.destroy(); resolve(); })); request.on("error", () => {}); });
    await expect.poll(opened).toBe(0);
    expect((await (await fetch(url)).arrayBuffer()).byteLength).toBe(size);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); rmSync(dir, { recursive: true, force: true }); }
});
