import { canvasBlob, referenceImage, loadImage } from "../activate/images";
import { campaignIdentity } from "./face";
import { ensureCutoutReady } from "../activate/portrait-cutout";
import { poseReferenceImage } from "../activate/pose-reference";
import { GENERATION_POSES, MODELS, type GenerationPose, type PortraitResult } from "../activate/types";
import { CAMPAIGN_ASSETS } from "./locations";
import { fetchWithBusyRetry } from "./busy-retry";

const gestures: Record<GenerationPose, string> = {
  stronger: "Bend the right elbow and raise one compact closed cheering fist beside the right shoulder, as in image 2. Keep the wrist straight and the thumb naturally outside the curled fingers.",
  faster: "Fully extend the right arm toward the camera with a straight elbow and level wrist. Hold the closed fist horizontally, palm down, with a natural horizontal row of four knuckles facing the camera. The thumb wraps outside the curled fingers. Keep realistic hand-to-head proportions.",
  better: "Fully extend the right arm toward the camera with the elbow straight. Raise ONLY the INDEX finger vertically upward, the finger immediately beside the thumb. Curl the middle, ring and little fingers into the palm and fold the thumb across them. Exactly one upright finger. Keep the whole hand inside the frame.",
};
export function eventPortraitPrompt(pose: GenerationPose) {
  return [
    `Required pose: ${pose.toUpperCase()}. Image 2 is the arm/hand pose guide. ${gestures[pose]} The active RIGHT hand must be clearly visible at upper-chest or shoulder height, above the waist and clear of the face. This gesture is required in the finished image.`,
    "Required wardrobe for EVERY pose: the Manulife green SHORT-SLEEVED crew-neck T-shirt from image 1. BOTH sleeve hems end on the UPPER ARMS, no farther than halfway from shoulder to elbow. Both elbows, forearms and wrists are BARE SKIN. Show a clear fabric-to-skin boundary at each sleeve hem. Use a single T-shirt layer, with no undersleeves, jacket or arm coverings. Keep the white three-bar emblem centred on the chest.",
    "Edit image 0 into ONE waist-up event portrait of that exact person. Image 0 is the ONLY source of identity. Facial identity AND the selected arm gesture are both mandatory; satisfy them together. Keep the original facial proportions, eye shape, nose, lips, jawline, skin tone, age, hairstyle and individual features. Change the clothing and arm position, not the person.",
    "Use a balanced, refined natural silhouette with proportionate shoulders, waist and arms and a comfortable T-shirt fit. Avoid exaggerated muscularity, shoulder width or waist narrowing. Image 2 supplies ONLY joint positions and the hand gesture, never the pose model's physique. Keep the neck, torso and hands proportional to the head with restrained foreshortening. Body styling must not alter facial features or replace the required gesture.",
    "Present the face FRONT-FACING at eye level, looking DIRECTLY INTO THE CAMERA. Gently lift a lowered chin, turn a tilted head toward the lens and keep the head upright with naturally open eyes. Preserve the original natural expression as closely as the gaze change allows. Keep facial texture and individual asymmetries without beautifying or changing age.",
    "Match the exact presence OR ABSENCE of face accessories and headwear in image 0. Bare eyes stay bare if no eyewear is present. Use no face or appearance details from the pose model.",
    "The inactive LEFT hand resting ON THE HIP follows image 2; ONLY that hand rests there. The active RIGHT arm performs the selected gesture instead. Exactly two arms, each connected once to its own shoulder, elbow and wrist. Each hand has FIVE anatomical digits; a closed fist has four curled fingers and a thumb naturally outside, without forcing hidden fingertips into view.",
    "Image 1 supplies the required green fabric, neckline and white three-bar chest emblem. Dress this posed body in the matching bright Manulife green short-sleeved crew-neck T-shirt with the short sleeve length specified above. Image 2 supplies ONLY the pose: discard ALL clothing shown in that pose reference. Never transfer its sleeve length or garment type. The short-sleeved shirt follows the required arm geometry rather than replacing the gesture with a static catalogue pose.",
    "Frame the entire head and the complete active hand with clear margins. Keep both face and active hand sharp with natural proportions and moderate perspective. Use a plain evenly lit neutral gray #B8B8B8 background for later removal. Invitation artwork is added separately.",
  ].join("\n\n");
}
let shirt: Promise<Blob> | undefined;
export function shirtReference() {
  return shirt ??= fetch(CAMPAIGN_ASSETS.shirt, { signal: AbortSignal.timeout(15_000) }).then(async response => {
    // Vite/SPA fallback trả index.html (200) cho file tĩnh không tồn tại: kiểm tra Content-Type.
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error("Không tải được ảnh áo tham chiếu. Hãy tải lại trang.");
    const image = await loadImage(await response.blob()), crop = document.createElement("canvas");
    // Keep the neckline/chest emblem and fabric, excluding both flat sleeves.
    // A full flat-lay shirt competes with the posed body's shoulder/arm geometry.
    const x = image.naturalWidth * .30, y = image.naturalHeight * .12;
    crop.width = Math.round(image.naturalWidth * .40); crop.height = Math.round(image.naturalHeight * .70);
    crop.getContext("2d")!.drawImage(image, x, y, crop.width, crop.height, 0, 0, crop.width, crop.height);
    return referenceImage(await canvasBlob(crop));
  }).catch(error => { shirt = undefined; throw error; });
}
export async function generateEventPortrait(original: Blob, pose: GenerationPose, seed: number, onWait?: (message: string) => void): Promise<PortraitResult> {
  await ensureCutoutReady();
  const [identity, wardrobe, reference] = await Promise.all([campaignIdentity(original, onWait), shirtReference(), poseReferenceImage(pose)]);
  const form = new FormData();
  form.set("model", MODELS.klein4b); form.set("seed", String(seed));
  form.set("input_image_0", identity, "identity.png");
  form.set("input_image_1", wardrobe, "manulife-shirt.png");
  form.set("input_image_2", reference, `${pose}.png`);
  form.set("prompt", eventPortraitPrompt(pose));
  let response: Response;
  // Server may queue up to ~90 s plus ~170 s provider time; 429 busy answers are retried.
  try { response = await fetchWithBusyRetry(() => fetch("/api/portrait/generate", { method: "POST", body: form, signal: AbortSignal.timeout(280_000) }), { onWait }); }
  catch { throw new Error("Dịch vụ tạo ảnh chưa phản hồi. Ảnh và thông tin của bạn vẫn được giữ, lượt lỗi không bị trừ."); }
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || "Chưa tạo được chân dung. Hãy thử lại.");
  }
  const blob = await response.blob(); await loadImage(blob);
  return { blob, identityReference: identity, demo: false, selection: { style: "photo", bodyStyle: "balanced", concept: "business", conceptDescription: "Áo thun xanh Manulife theo ảnh tham chiếu", conceptVersion: 20, outfit: "custom", pose, seed, palette: ["#00a758", "#0434e9"], model: MODELS.klein4b } };
}
export function randomGesture() {
  const random = crypto.getRandomValues(new Uint32Array(2));
  return { pose: GENERATION_POSES[random[0] % GENERATION_POSES.length], seed: random[1] };
}
export function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}
