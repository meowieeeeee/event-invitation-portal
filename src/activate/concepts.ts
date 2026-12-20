import { GENERATION_POSES, type ConceptId, type Outfit, type SessionAI } from "./types.ts";

type Concept = {
  label: string;
  description: string;
  outfits: readonly Outfit[];
  prompt: string;
};

export const CONCEPTS: Record<ConceptId, Concept> = {
  business: {
    label: "Doanh nhân",
    description: "Trang phục công sở lịch lãm, tự tin và thân thiện.",
    outfits: ["suit", "blazer", "shirt"],
    prompt: "A polished business-event portrait with a confident, approachable presence.",
  },
  superhero: {
    label: "Superhero",
    description: "Siêu anh hùng với trang phục riêng, tư thế mạnh mẽ và khuôn mặt rõ.",
    outfits: ["superhero"],
    prompt: "An original superhero character posing for a friendly corporate celebration, with the person's own face and hair clearly recognizable.",
  },
  astronaut: {
    label: "Phi hành gia",
    description: "Bộ đồ thám hiểm không gian, ánh sáng tương lai, không đội mũ kín mặt.",
    outfits: ["astronaut"],
    prompt: "A space-exploration event portrait with refined technical details and a calm, optimistic mood.",
  },
  royal: {
    label: "Hoàng gia",
    description: "Trang phục hoàng gia với họa tiết tinh tế và tư thế trang trọng.",
    outfits: ["royal"],
    prompt: "A royal ceremonial event portrait with an elegant, dignified and welcoming presence.",
  },
  custom: {
    label: "Tùy chỉnh",
    description: "Mô tả trang phục, màu sắc và không khí bạn muốn.",
    outfits: ["custom"],
    prompt: "An original event portrait whose clothing, materials and mood follow the supplied wardrobe brief.",
  },
};

export const DEFAULT_AI: SessionAI = { portraitStyle: "3d", concept: "business", pose: "stronger" };
export const MAX_CONCEPT_DESCRIPTION = 400;

export function normalizeAI(value: SessionAI): SessionAI {
  const concept = value.concept && Object.hasOwn(CONCEPTS, value.concept)
    ? value.concept
    : "business";
  return {
    portraitStyle: value.portraitStyle === "photo" ? "photo" : "3d",
    pose: GENERATION_POSES.find(pose => pose === value.pose) ?? "stronger",
    concept,
    conceptDescription: (value.conceptDescription ?? "").trim().slice(0, MAX_CONCEPT_DESCRIPTION),
    conceptBackgrounds: value.conceptBackgrounds,
    // Read older per-concept settings as one shared background, independent of
    // the employee's personal concept selection.
    invitationBackground: value.invitationBackground ?? value.conceptBackgrounds?.[concept] ?? Object.values(value.conceptBackgrounds ?? {}).find(Boolean),
    backgroundRevision: value.backgroundRevision,
  };
}
