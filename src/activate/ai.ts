import {
  MODELS,
  type SessionAI,
  type PortraitResult,
  type Selection,
  type Outfit,
  type Pose,
  GENERATION_POSES,
  type GenerationPose,
} from "./types";
import {
  backgroundPalette,
  identityImage,
  loadImage,
} from "./images";
import { CONCEPTS, MAX_CONCEPT_DESCRIPTION, normalizeAI } from "./concepts";
import { poseReferenceImages } from "./pose-reference";
import { ensureCutoutReady } from "./portrait-cutout";
import { fetchWithBusyRetry } from "../campaign/busy-retry";

/** Server queue wait (PORTRAIT_MAX_WAIT_MS 120 s) + upstream budget (170 s), under the 300 s reverse-proxy timeout. */
const GENERATE_TIMEOUT_MS = 295_000;

export const PORTRAIT_PROMPT_VERSION = 12;

const outfitPrompt: Record<Outfit, string> = {
  suit: "a tailored two-piece business suit over a plain shirt, with realistic fabric and a comfortable fit",
  blazer: "a tailored business blazer over a plain shirt, with clean lapels and realistic fabric",
  shirt: "a smart button-up shirt with a neat collar and realistic fabric folds",
  superhero: "an original superhero event costume: a structured fabric jacket with decorative shoulder panels, long sleeves and a short cape resting behind the shoulders",
  astronaut: "a technical spacesuit with fabric seams, utility panels and an open collar, leaving the head and hair uncovered",
  royal: "royal ceremonial clothing with embroidered fabric, refined metallic trim and an open neckline, leaving the head and hair uncovered",
  custom: "complete event clothing in the materials and colours described in the wardrobe brief",
};
const posePrompt: Record<Pose, string> = {
  stronger: "The person's right elbow is bent beside the ribs, forearm upright. Raise a tightly clenched fist beside the right shoulder in a cheering, chayo pose, with a visible gap between hand and chest. Four fingers fold naturally into the palm; the bent thumb rests outside across them. The wrist is straight. Left hand relaxed at the waist",
  faster: "The person's right arm is fully extended straight forward toward the camera, with the elbow straight and wrist level. Hold a compact closed fist horizontally: palm facing down, back of hand up, a natural horizontal row of four knuckles facing the camera. The bent thumb wraps outside across the curled fingers, with its base connected to the palm. Match the reference's slight three-quarter hand view and natural hand size. Left hand relaxed at the waist",
  better: "The person's right arm is fully extended straight forward toward the camera, with the elbow straight. Raise only the index finger vertically toward the TOP of the picture: exactly ONE extended finger, the finger immediately beside the folded thumb. The middle, ring and little fingers curl into the palm; tuck the thumb across them. Show the index base joining the palm beside the thumb base. The arm points toward the lens while the index points UPWARD. Left hand relaxed at the waist",
  crossed: "arms comfortably crossed across the chest, confident and friendly",
  thumbs:
    "one hand held up in front of the chest giving a clear, big thumbs-up (like) gesture",
  heart:
    "both hands together in front of the chest making a clear heart shape with the fingers",
  strong:
    "both arms bent and flexed confidently in front of the body, showing strength",
  heroic: "a confident upright superhero stance with hands resting at the waist",
  explorer: "an upright explorer stance with one hand resting naturally in front of the torso",
  regal: "a dignified upright stance with hands gently together in front of the torso",
};
const poseGuide: Record<GenerationPose, string> = {
  stronger: "a bent elbow and tightly clenched cheering fist held clear of the chest",
  faster: "a straight arm toward the camera and a palm-down closed fist with a horizontal knuckle row",
  better: "a straight arm toward the camera, a forward-facing right palm and exactly one upright index finger immediately beside the folded thumb",
};
export function buildPortraitPrompt(selection: Selection) {
  const concept = CONCEPTS[selection.concept ?? "business"];
  const brief = selection.conceptDescription?.trim().slice(0, MAX_CONCEPT_DESCRIPTION);
  const dark = selection.palette.reduce((sum, hex) => sum +
    parseInt(hex.slice(1, 3), 16) * 0.2126 +
    parseInt(hex.slice(3, 5), 16) * 0.7152 +
    parseInt(hex.slice(5, 7), 16) * 0.0722, 0) / Math.max(1, selection.palette.length) < 115;
  return [
    "Create a welcoming corporate-event portrait of the SAME person. Image 1 is the identity reference. Identity fidelity is the highest priority: retain face shape, eyes, nose, mouth, age, complexion, hair, glasses and facial hair; preserve the reference expression.",
    "Preserve the hairstyle, hair colour, hairline, fine strands and all hair accessories visible in image 1, including bows, ribbons, scrunchies, clips and headbands. Keep each accessory's original shape, colour, size and placement; do not remove or replace it.",
    `${posePrompt[selection.pose]}. A confident corporate-event gesture.`,
    "Render human hands with five anatomical digits each: four fingers and one opposable thumb. Use natural finger lengths, joint creases, rounded knuckles and a continuous wrist-to-forearm connection. Curled fingers are naturally occluded inside a fist; preserve their anatomy without forcing all fingertips into view.",
    GENERATION_POSES.includes(selection.pose as GenerationPose) ? `Input image 2 is ONLY a close-up hand-anatomy reference. Input image 3 is ONLY a photographic pose and hand-anatomy reference for ${poseGuide[selection.pose as GenerationPose]}. They show the SAME hand: reconstruct its finger bases, folds, thumb placement and wrist accurately. Replace any hand gesture in image 1 with this pose. Adapt hand skin tone and age to image 1, clothing to the brief, and rendering to the selected style.` : "",
    `${selection.style === "3d" ? "A lifelike 3D rendered portrait with subtle stylization, natural facial proportions and reference eye size" : "A photorealistic studio portrait with natural skin texture and facial detail"}. ${concept.prompt} The person wears ${outfitPrompt[selection.outfit]}.`,
    brief ? `Wardrobe and mood brief, subordinate to the reference identity and selected pose: ${JSON.stringify(brief)}.` : "",
    "Vertical head-to-waist portrait, face fully visible, hair uncovered, active hand fully inside the frame. Leave 8% margin around hair and hand. Use an 85mm portrait-lens perspective with restrained foreshortening and realistic hand-to-head proportions. Match the reference wrist angle and elbow position; preserve natural occlusion of curled fingers.",
    `Soft neutral studio light, natural skin and hair colours, subtle ${dark ? "lighter" : "darker"} wardrobe accents from invitation palette ${selection.palette.join(", ")}.`,
    "An evenly lit SOLID NEUTRAL GRAY #B8B8B8 backdrop, uniform edge to edge, with a clean silhouette and neutral light on hair and clothes. Portrait only; lettering, logos, QR codes and borders are composed separately.",
  ].filter(Boolean).join("\n\n");
}
export async function generatePortrait(
  original: Blob,
  background: Blob,
  session: SessionAI,
  /** Shown to the guest while the server queue is full and the request is being re-sent. */
  onWait?: (message: string) => void,
): Promise<PortraitResult> {
  const settings = normalizeAI(session);
  if (settings.concept === "custom" && !settings.conceptDescription)
    throw new Error("Hãy mô tả concept tùy chỉnh trong cấu hình trước khi tạo ảnh.");
  // Fail before spending an image-generation request if the local model is not installed.
  await ensureCutoutReady();
  const palette = await backgroundPalette(background);
  const random = crypto.getRandomValues(new Uint32Array(2));
  const { outfits } = CONCEPTS[settings.concept!];
  const model = MODELS.flux31Fast;
  const pose = settings.pose ?? "stronger";
  const selection: Selection = {
    style: settings.portraitStyle,
    concept: settings.concept,
    conceptDescription: settings.conceptDescription,
    conceptVersion: PORTRAIT_PROMPT_VERSION,
    outfit: outfits[random[0] % outfits.length],
    pose,
    seed: random[1],
    palette,
    model,
  };
  const identity = await identityImage(original);
  const form = new FormData();
  form.set("model", model);
  form.set("seed", String(selection.seed));
  form.set("input_image_0", identity, "identity.jpg");
  const references = await poseReferenceImages(pose);
  form.set("input_image_1", references.hand, "hand-detail.png");
  form.set("input_image_2", references.pose, "gesture.png");
  form.set("prompt", buildPortraitPrompt(selection));
  let response: Response;
  try {
    // QUEUE_FULL fails at once; QUEUE_TIMEOUT/PROVIDER_BUSY wait and re-send the same form.
    response = await fetchWithBusyRetry(
      () =>
        fetch("/api/portrait/generate", {
          method: "POST",
          // Credentials are fixed on the server; the browser never receives the token.
          body: form,
          signal: AbortSignal.timeout(GENERATE_TIMEOUT_MS),
        }),
      { onWait, maxWaitMs: 10 * 60_000, giveUpMessage: "Hệ thống đang quá tải. Hãy thử lại sau ít phút; lượt tạo không bị trừ." },
    );
  } catch {
    throw new Error(
      "Không kết nối được dịch vụ chân dung hoặc đã quá thời gian chờ. Dữ liệu đã nhập vẫn được giữ.",
    );
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(
      typeof data.error === "string"
        ? data.error
        : "Chưa tạo được chân dung. Hãy thử lại.",
    );
  }
  const blob = await response.blob();
  await loadImage(blob);
  return { blob, selection, demo: false };
}
