import type { Cutout, CutoutMode } from "./cutout-worker.ts";

/** Work owned by one plugin and used by another, shared like the queues in queue-registry.ts so that
 * main.ts and vite.config.ts do not have to pass instances around. */
export type Services = {
  cutout: (bytes: Uint8Array, mode: CutoutMode) => Promise<Cutout>;
  /** Same validation, queue and retries as POST /api/portrait/generate. */
  generate: (request: Request, onStart?: () => void) => Promise<Response>;
};
const services: Partial<Services> = {};

/** Returns a function that withdraws the service, unless someone else has replaced it since. */
export function provideService<K extends keyof Services>(name: K, value: Services[K]): () => void {
  services[name] = value;
  return () => { if (services[name] === value) delete services[name]; };
}
/** Looked up on every call: plugins attach in any order. */
export function service<K extends keyof Services>(name: K): Services[K] {
  return ((...args: unknown[]) => {
    const run = services[name] as ((...args: unknown[]) => unknown) | undefined;
    return run ? run(...args) : Promise.reject(new Error(`Service is not running: ${name}`));
  }) as Services[K];
}
