import type { GuestType } from "../campaign/guest-type";
export const CAMPAIGN = {
  id: "manulife-activate-next-2026",
  title: "THƯ MỜI",
  slogan: "",
  date: "18:00 · 18.12.2026",
  venue: "GEM Center, TP. Hồ Chí Minh",
  width: 1080,
  height: 1440,
};
export const MODELS = {
  flux31Fast: "flux-3.1-image",
  klein4b: "@cf/black-forest-labs/flux-2-klein-4b",
} as const;
export type PortraitModel = (typeof MODELS)[keyof typeof MODELS];
export const OUTFITS = {
  suit: "Vest",
  blazer: "Blazer",
  shirt: "Sơ mi",
  superhero: "Trang phục siêu anh hùng",
  astronaut: "Bộ đồ phi hành gia",
  royal: "Trang phục hoàng gia",
  custom: "Trang phục theo concept",
} as const;
export const POSES = {
  stronger: "Stronger",
  faster: "Faster",
  better: "Better",
  // Keep legacy labels so saved invitations still display their original pose.
  crossed: "Khoanh tay",
  thumbs: "Giơ ngón cái",
  heart: "Tạo tim bằng tay",
  strong: "Gồng hai tay phía trước",
  heroic: "Tư thế siêu anh hùng",
  explorer: "Tư thế nhà thám hiểm",
  regal: "Tư thế trang trọng",
} as const;
export type ConceptId = "business" | "superhero" | "astronaut" | "royal" | "custom";
export type Outfit = keyof typeof OUTFITS;
export type Pose = keyof typeof POSES;
export const GENERATION_POSES = ["stronger", "faster", "better"] as const satisfies readonly Pose[];
export type GenerationPose = (typeof GENERATION_POSES)[number];
export type BodyStyle = "natural" | "balanced" | "strong";
export type Selection = {
  bodyStyle?: BodyStyle;
  style?: "3d" | "photo" | "original";
  outfit: Outfit;
  pose: Pose;
  seed: number;
  palette: string[];
  model: PortraitModel | "demo";
  concept?: ConceptId;
  conceptDescription?: string;
  conceptVersion?: number;
};
export type PublicSettings = { ledWidth: number; ledHeight: number };
export const DEFAULT_SETTINGS: PublicSettings = {
  ledWidth: 1920,
  ledHeight: 1080,
};
export type SessionAI = {
  invitationBackground?: Blob;
  backgroundRevision?: string;
  portraitStyle?: "3d" | "photo";
  pose?: GenerationPose;
  concept?: ConceptId;
  conceptDescription?: string;
  conceptBackgrounds?: Partial<Record<ConceptId, Blob>>;
};
export type EventConfiguration = { revision: string; settings: SessionAI };
export type Branding = {
  company: string;
  title: string;
  subtitle: string;
  logo?: Blob;
  logoSource?: "upload" | "catalog" | "lookup" | "wordmark";
  logoCompany?: string;
};
export type CardTheme = {
  accent: string;
  text: string;
  muted: string;
  shade: string;
};
export type PortraitResult = {
  blob: Blob;
  identityReference?: Blob;
  selection: Selection;
  demo: boolean;
};
export type Issued = {
  backgroundRevision?: string;
  branding?: Branding;
  theme?: CardTheme;
  layoutVersion?: number;
  name: string;
  agency: string;
  portrait: Blob;
  portraitSource?: Blob;
  /** Exact face crop sent to the generator, retained for identity diagnostics. */
  portraitIdentity?: Blob;
  portraitMatteVersion?: number;
  background: Blob;
  card: Blob;
  selection: Selection;
  demo: boolean;
  issuedAt: number;
  sourceVersion: number;
  revision: number;
};
export type Invite = {
  campaign?: { location: "dalat" | "halong"; agencyCode: string; guestType?: GuestType; version: number };
  backgroundRevision?: string;
  employeeId?: string;
  branding?: Branding;
  theme?: CardTheme;
  layoutVersion?: number;
  id: string;
  code: string;
  eventId: string;
  name: string;
  agency: string;
  original: Blob;
  background: Blob;
  sourceVersion: number;
  revision: number;
  portrait?: Blob;
  /** Unmodified AI response, retained so matte fixes can rebuild lost pixels. */
  portraitSource?: Blob;
  /** Exact face crop sent to the generator; does not replace the original photo. */
  portraitIdentity?: Blob;
  portraitMatteVersion?: number;
  selection?: Selection;
  portraitVersion?: number;
  preview?: Blob;
  demo?: boolean;
  issued?: Issued;
  rsvp: "pending" | "yes" | "no";
  createdAt: number;
  updatedAt: number;
};
export type LedPerson = {
  invitationId: string;
  requestId: string;
  queuedAt: number;
  /** Zero-based fixed position, from left to right. Assigned when shown. */
  slot?: number;
};
export type LedScene = {
  visible: LedPerson[];
  queue: LedPerson[];
  nextAt?: number;
};
export type LedState = {
  id: string;
  invitationId: string | null;
  createdAt: number;
  expiresAt: number;
  /** A new request waits for the LED image to load before its clock starts. */
  duration?: number;
  startedAt?: number;
  width: number;
  height: number;
  scene?: LedScene;
};
export type LedAck = { id: string; at: number; error?: string };
export type LedSnapshot = { state?: LedState; ack?: LedAck };
export type LedBackgroundMedia = {
  id: string;
  name: string;
  kind: "image" | "video";
  blob: Blob;
};
