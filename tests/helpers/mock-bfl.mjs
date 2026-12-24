/** Loaded with `node --import` by playwright.config.ts: the test server never reaches the real AI provider.
 * Requests are appended to MOCK_BFL_LOG; writing "moderated" to MOCK_BFL_MODE makes the provider refuse. */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const real = globalThis.fetch, { MOCK_BFL_LOG: log, MOCK_BFL_MODE: mode, MOCK_BFL_MS = "0" } = process.env;
const jobs = new Map(); let sequence = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  if (!url.hostname.endsWith("bfl.ai")) return real(input, init);
  if (url.pathname === "/v1/flux-3.1-image") {
    const id = String(++sequence); jobs.set(id, Date.now() + Number(MOCK_BFL_MS));
    if (log) appendFileSync(log, `${init.body}\n`);
    return Response.json({ polling_url: `https://api.bfl.ai/v1/get_result?id=${id}` });
  }
  if (url.pathname === "/v1/get_result") {
    if (mode && existsSync(mode) && readFileSync(mode, "utf8") === "moderated") return Response.json({ status: "Content Moderated" });
    return Response.json(Date.now() < (jobs.get(url.searchParams.get("id")) ?? 0) ? { status: "Pending" } : { status: "Ready", result: { sample: "https://delivery.bfl.ai/a.png" } });
  }
  return new Response(readFileSync("public/studio/sample-portrait.png"), { headers: { "Content-Type": "image/png" } });
};
