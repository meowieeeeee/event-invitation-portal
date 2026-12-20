import { loadImage } from "./image-utils";
export async function decodeQR(file: File): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
    throw new Error("Hãy chọn ảnh thư mời PNG, JPG hoặc WebP.");
  if (file.size > 20 * 1024 * 1024) throw new Error("Ảnh vượt quá 20 MB.");
  const image = await loadImage(file);
  const scale = Math.min(
    1,
    1800 / Math.max(image.naturalWidth, image.naturalHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { default: jsQR } = await import("jsqr");
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const result = jsQR(data.data, data.width, data.height, {
    inversionAttempts: "attemptBoth",
  });
  if (!result)
    throw new Error(
      "Không đọc được QR từ ảnh. Chọn đúng file PNG thư mời đã tải xuống.",
    );
  return result.data;
}
