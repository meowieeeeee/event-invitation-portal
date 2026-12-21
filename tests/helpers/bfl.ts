/** Deterministic async BFL API without network or generation charges. */
export function bflMock(image: Uint8Array, submit?: typeof fetch): typeof fetch {
  return async (url, init) => {
    const path = String(url);
    if (path.includes("/flux-3.1-image")) return submit ? submit(url, init) : Response.json({ polling_url: "https://api.bfl.ai/v1/get_result?id=test" });
    if (path.includes("/get_result")) return Response.json({ status: "Ready", result: { sample: "https://delivery.bfl.ai/test.png" } });
    if (path === "https://delivery.bfl.ai/test.png") return new Response(Buffer.from(image));
    throw new Error("Unexpected BFL URL");
  };
}
export const bflSubmitted = () => Response.json({ polling_url: "https://api.bfl.ai/v1/get_result?id=test" });
