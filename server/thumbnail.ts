import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { Limiter } from "./concurrency.ts";

/** `thumbnail` for galleries, `preview` for one card on a whole phone screen. */
export type SmallSize = "thumbnail" | "preview";
export type Thumbnailer = (id: string, bytes: Uint8Array, size: SmallSize) => Promise<Buffer>;
const TIMEOUT_MS = 15_000, MAX_OUTPUT = 2 * 1024 * 1024;

function run(command: string, script: string, bytes: Uint8Array, name: SmallSize): Promise<Buffer> {
  return new Promise((done, reject) => {
    const child = spawn(command, [script, name], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, timeout: TIMEOUT_MS, killSignal: "SIGKILL" });
    const chunks: Buffer[] = []; let size = 0;
    child.stdout.on("data", (chunk: Buffer) => { size += chunk.length; if (size > MAX_OUTPUT) child.kill("SIGKILL"); else chunks.push(chunk); });
    child.stdin.on("error", () => {}); // The exit code below reports the failure.
    child.on("error", reject);
    child.on("close", code => {
      const image = Buffer.concat(chunks);
      if (code === 0 && image[0] === 255 && image[1] === 216) done(image); else reject(new Error(`thumbnail exited with ${code}`));
    });
    child.stdin.end(bytes);
  });
}
/** Separate short-lived processes, so previews never wait behind portraits being cut out. */
export function createThumbnailer(root: string, python?: string): Thumbnailer {
  const command = python || resolve(root, ".venv-cutout", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const script = resolve(root, "server/thumbnail.py"), limiter = new Limiter({ concurrency: 2, maxQueue: 200, maxWaitMs: 20_000 });
  const pending = new Map<string, Promise<Buffer>>();
  return (id, bytes, size) => {
    const key = `${size}:${id}`; let job = pending.get(key);
    if (!job) { job = limiter.run(() => run(command, script, bytes, size)).finally(() => pending.delete(key)); pending.set(key, job); }
    return job;
  };
}
