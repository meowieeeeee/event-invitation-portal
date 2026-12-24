import type { Region } from "../campaign/draw.ts";
import type { GenerationPose } from "./types.ts";

export const POSE_REFERENCES: Readonly<Record<GenerationPose, string>> = {
  stronger: "/pose-references/stronger-v1.webp",
  faster: "/pose-references/faster-v1.webp",
  better: "/pose-references/better-v1.webp",
};
/** Normalized regions with the complete active hand and wrist, not the face. */
export const HAND_REGIONS: Readonly<Record<GenerationPose, Region>> = {
  stronger: [.03, .025, .21, .32], faster: [.20, .27, .31, .28], better: [.12, .015, .27, .49],
};
