export const LOCATIONS = {
  dalat: { label: "Đà Lạt", background: "/da-lat/DALAT.png", keyVisual: "/da-lat/TEXT%20KV.png" },
  halong: { label: "Hạ Long", background: "/ha-long/HALONG.png", keyVisual: "/ha-long/TEXT%20KV.png" },
} as const;
export type EventLocation = keyof typeof LOCATIONS;
export function normalizeLocation(value: unknown): EventLocation | undefined {
  const name = String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z]/g, "");
  return name === "dalat" ? "dalat" : name === "halong" ? "halong" : undefined;
}
export const CAMPAIGN_ASSETS = {
  background: "/nhan-thu-moi/DANG%20KY.png", logo: "/nhan-thu-moi/LOGO.png",
  emblem: "/nhan-thu-moi/M.png", title: "/nhan-thu-moi/TEXT%20KV.png",
  sample: "/nhan-thu-moi/avatar.png", shirt: "/nhan-thu-moi/ao.jpeg",
};
