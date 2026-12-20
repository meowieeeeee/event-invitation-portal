import type { Branding } from "./types";

export function resolveBrand(brand: Branding | undefined, company?: string): Branding {
  return { ...brand, company: (company ?? brand?.company ?? "").trim(), title: "", subtitle: "" };
}
