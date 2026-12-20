// Browser-side fixture access to the isolated test server, never enabled in dev.
export async function openDB(_name: string) {
  const { rawDataCall } = await import("../../src/activate/data-client");
  return {
    get: (store: string, id: string) => rawDataCall("test/get", { store, id }),
    put: (store: string, value: unknown, key?: string) => rawDataCall("test/put", { store, value, key }),
    close() {},
  };
}
