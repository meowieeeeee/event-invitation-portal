import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
const root = process.cwd(), windows = process.platform === "win32";
function run(executable, args) {
  const result = spawnSync(executable, args, { cwd: root, stdio: "inherit", env: { ...process.env, U2NET_HOME: resolve(root, ".cutout-models"), OMP_NUM_THREADS: "2", NUMBA_NUM_THREADS: "2" } });
  if (result.error || result.status !== 0) { console.error("Cài đặt tách nền chưa hoàn tất. Cần Python 3.12+ và kết nối để tải thư viện/model."); process.exit(1); }
}
const python = resolve(root, ".venv-cutout", windows ? "Scripts/python.exe" : "bin/python");
if (!existsSync(python)) run(process.env.CUTOUT_SETUP_PYTHON || (windows ? "python" : "python3"), ["-m", "venv", ".venv-cutout"]);
run(python, ["-m", "pip", "install", "--disable-pip-version-check", "-r", "server/requirements-cutout.txt"]);
run(python, ["server/background_worker.py", "--prepare"]);
