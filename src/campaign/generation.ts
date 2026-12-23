import { canvasBlob, referenceImage, loadImage } from "../activate/images";
import { campaignIdentity } from "./face";
import { ensureCutoutReady } from "../activate/portrait-cutout";
import { poseReferenceImages } from "../activate/pose-reference";
import { GENERATION_POSES, MODELS, type GenerationPose, type PortraitResult } from "../activate/types";
import { CAMPAIGN_ASSETS } from "./locations";
import { fetchWithBusyRetry, type QueueWatcher } from "./busy-retry";

const gestures: Record<GenerationPose, string> = {
  stronger: "Bend the right elbow and raise one compact closed cheering fist beside the right shoulder, as in image 3. Keep the wrist straight and the thumb naturally outside the curled fingers.",
  faster: "Match the Faster v1 reference in images 3 and 4 exactly: right arm extended toward the camera, elbow straight, palm down and wrist level. Account for all FIVE digits: INDEX, MIDDLE, RING and LITTLE fingers curled into the palm, forming four distinct rounded knuckles in a gently curved row, plus ONE separate opposable THUMB attached to the side of that same palm. Match the reference thumb's bent joints, outside placement, short visible tip and thumbnail beside the curled index finger. Keep the thumb naturally compact; do not lengthen it into a hanging straight finger. Keep the four curled fingers distinct from the thumb; no fused, extra or missing digits. Keep natural occlusion: five anatomical digits does not mean five extended fingers or five visible fingertips. Match Image 4 hand silhouette and wrist angle; natural hand size.",
  better: "Copy the Better v1 hand in images 3 and 4. Extend the right arm toward the camera, elbow straight. Raise ONLY the INDEX finger vertically upward. Render FIVE distinct anatomical digits: (1) one upright INDEX; (2) MIDDLE curled into the palm; (3) RING curled beside the middle; (4) LITTLE curled below the ring; (5) one separate bent THUMB beside the index base. Show THREE distinct folded-finger contours with natural creases, not two merged rounded shapes. Keep the thumb and its nail separate from those three curled fingers; do not hide the little finger behind the thumb. Match the reference palm angle and natural overlaps so all five digits are accounted for while only the index is extended. One palm, five digits, one wrist; no extra finger, fused fingers or missing little finger. Keep the entire hand sharp and inside the frame.",
};
export function eventPortraitPrompt(pose: GenerationPose) {
  return [
    `Required pose: ${pose.toUpperCase()}. Image 3 is the arm/hand pose guide. Image 4 is a magnified crop of the SAME active right hand, not another hand. Match its finger arrangement, thumb placement, wrist rotation and natural overlaps. ${gestures[pose]} The active RIGHT hand must be clearly visible at upper-chest or shoulder height, above the waist and clear of the face. Identity and gesture are both mandatory.`,
    "Hand anatomy: each hand has exactly FIVE anatomical digits attached once to one palm. Match Image 4, natural knuckles, finger lengths and continuous wrist anatomy. No extra, fused, missing or detached digits. Curled fingers stay naturally occluded; do not spread them to show five fingertips. Match skin tone and age to image 1.",
    "Required wardrobe for EVERY pose: the Manulife green SHORT-SLEEVED crew-neck T-shirt from image 2. BOTH sleeve hems end on the UPPER ARMS, halfway from shoulder to elbow or higher. Both elbows, forearms and wrists are BARE SKIN. One T-shirt layer, no undersleeves or jacket. Keep the white three-bar emblem centred on the chest. Image 2 supplies fabric, neckline and emblem only; discard ALL clothing shown in that pose reference, including sleeve length.",
    "Edit image 1 into ONE waist-up event portrait. Image 1 is the ONLY source of identity. Preserve exact facial proportions, cheekbone planes, jaw angles, chin, eye spacing, nose, lips and age. No beautification, face slimming, rounded jaw, enlarged eyes or skin smoothing. Change clothing and arm position only; preserve hair accessories. Images 3 and 4 supply pose, never facial features.",
    "Use a balanced natural silhouette, proportionate shoulders, waist and arms, comfortable T-shirt fit; no exaggerated muscles or waist narrowing. Match image 3 shoulder, elbow and wrist positions without mirroring. Keep hands proportional to the head, no wide-angle enlarged fist.",
    "Preserve the original head tilt, face angle, gaze and EXACT expression from image 1, including the same visible teeth and smile creases. Keep facial asymmetry, pores, fine lines, hairline and original glasses. Bare eyes stay bare without eyewear. Adapt the neck and body to the original head angle; never straighten or re-sculpt the face. Use natural photographic skin texture and coherent face/body lighting, no waxy skin, glamour retouching or CGI finish.",
    "Preserve the hairstyle, hair colour, hairline, fine strands and all hair accessories visible in image 1, including bows, ribbons, scrunchies, clips and headbands. Keep each accessory's original shape, colour, size and placement; do not remove or replace it.",
    "The inactive LEFT hand resting ON THE HIP follows image 3; ONLY that hand rests there. Exactly two arms, each connected once to its own shoulder, elbow and wrist. Image 3 and Image 4 show the same active hand at different scales: render it ONCE. Never add a hand inset, collage or duplicate arm.",
    "Frame the entire head and complete active hand with clear margins. Keep face/hands sharp, gently brighten with soft fill light; preserve natural skin tone, pores and highlights. Use an evenly lit plain neutral gray #B8B8B8 background for later removal. Invitation artwork is added separately.",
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
export async function generateEventPortrait(original: Blob, pose: GenerationPose, seed: number, queue: QueueWatcher = {}): Promise<PortraitResult> {
  await ensureCutoutReady();
  const [identity, wardrobe, references] = await Promise.all([campaignIdentity(original, queue), shirtReference(), poseReferenceImages(pose)]);
  const form = new FormData();
  form.set("model", MODELS.flux31Fast); form.set("seed", String(seed));
  form.set("input_image_0", identity, "identity.png");
  form.set("input_image_1", wardrobe, "manulife-shirt.png");
  form.set("input_image_2", references.pose, `${pose}.png`);
  form.set("input_image_3", references.hand, `${pose}-hand-detail.png`);
  form.set("prompt", eventPortraitPrompt(pose));
  let response: Response;
  // Server may queue up to ~90 s plus ~170 s provider time; 429 busy answers are retried.
  try { response = await fetchWithBusyRetry(() => fetch("/api/portrait/generate", { method: "POST", body: form, signal: AbortSignal.timeout(280_000) }), queue); }
  catch { throw new Error("Dịch vụ tạo ảnh chưa phản hồi. Ảnh và thông tin của bạn vẫn được giữ, lượt lỗi không bị trừ."); }
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || "Chưa tạo được chân dung. Hãy thử lại.");
  }
  const blob = await response.blob(); await loadImage(blob);
  return { blob, identityReference: identity, demo: false, selection: { style: "photo", bodyStyle: "balanced", concept: "business", conceptDescription: "Áo thun xanh Manulife theo ảnh tham chiếu", conceptVersion: 30, outfit: "custom", pose, seed, palette: ["#00a758", "#0434e9"], model: MODELS.flux31Fast } };
}
export function randomGesture() {
  const random = crypto.getRandomValues(new Uint32Array(2));
  return { pose: GENERATION_POSES[random[0] % GENERATION_POSES.length], seed: random[1] };
}
export function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}
