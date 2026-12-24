/** Optional `vip` column of the employee list. Without it the card shows region and employee code as usual. */
export const GUEST_TYPES = {
  vip: { label: "VIP", showsRegion: false, showsCode: false },
  khachmoi: { label: "Khách mời", showsRegion: true, showsCode: false },
} as const;
export type GuestType = keyof typeof GUEST_TYPES;

/** Accepts "VIP", "KHACHMOI", "Khách mời", "khach_moi"… */
export function normalizeGuestType(value: unknown): GuestType | undefined {
  const name = String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return name === "vip" ? "vip" : name === "khachmoi" ? "khachmoi" : undefined;
}
/** The region and code to print on the card; a hidden field becomes empty. */
export function printedAgency(guestType: GuestType | undefined, agencyName: string, agencyCode: string): { agencyName: string; agencyCode: string } {
  const type = guestType && GUEST_TYPES[guestType];
  return { agencyName: !type || type.showsRegion ? agencyName : "", agencyCode: !type || type.showsCode ? agencyCode : "" };
}
