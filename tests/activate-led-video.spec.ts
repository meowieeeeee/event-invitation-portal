import { test, expect, chromium } from "./fixtures";
import {
  seedLedInvites,
  displayLedInvite,
  waitForLedAck,
} from "./helpers/led-fixtures";

test.use({
  launchOptions: {
    args: ["--autoplay-policy=document-user-activation-required"],
  },
});

test("Nền LED vẫn tự chạy khi audio bị chặn; bấm mở tiếng, tự lặp và không khởi động lại khi thêm/xóa avatar", async ({
  page,
  context,
}) => {
  const ids = await seedLedInvites(page, 2);
  const led = await context.newPage();
  await led.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    let clicked = false;
    document.addEventListener(
      "click",
      () => {
        clicked = true;
      },
      true,
    );
    HTMLMediaElement.prototype.play = async function () {
      if (!this.muted && !clicked)
        throw new DOMException("Audio needs a click", "NotAllowedError");
      return await play.call(this);
    };
  });
  await led.goto("/led");
  const video = led.locator(".led-background-video");
  await expect(video).toHaveClass(/is-playing/);
  await expect(video).toHaveJSProperty("autoplay", true);
  await expect(video).toHaveJSProperty("loop", true);
  await expect(video).toHaveJSProperty("muted", true);
  await expect(video).toHaveJSProperty("playsInline", true);
  await expect(video).toHaveJSProperty("controls", false);
  await led.getByRole("button", { name: "Bật âm thanh" }).click();
  await expect(video).toHaveJSProperty("muted", false);
  await expect(video).toHaveJSProperty("volume", 1);
  await expect(led.getByRole("button", { name: "Bật âm thanh" })).toHaveCount(
    0,
  );
  await expect
    .poll(() =>
      video.evaluate((element) => (element as HTMLVideoElement).currentTime),
    )
    .toBeGreaterThan(0.1);
  const viewport = await led.locator(".led-background-layer").boundingBox();
  const screen = await led.locator(".led-screen").boundingBox();
  expect(viewport).toEqual(screen);
  await expect(led.locator(".led-background-layer")).toHaveCSS(
    "overflow",
    "hidden",
  );
  await expect(video).toHaveCSS("object-fit", "cover");
  await video.evaluate((element) => {
    const video = element as HTMLVideoElement;
    (window as any).__backgroundVideo = video;
    (window as any).__videoReloads = 0;
    video.addEventListener("emptied", () => (window as any).__videoReloads++);
  });
  for (const id of ids)
    await waitForLedAck(page, await displayLedInvite(page, id));
  expect(
    await video.evaluate(
      (element) => element === (window as any).__backgroundVideo,
    ),
  ).toBe(true);
  expect(await led.evaluate(() => (window as any).__videoReloads)).toBe(0);
  await expect(led.locator(".led-portrait img")).toHaveCount(2);
  await video.evaluate(async (element) => {
    const video = element as HTMLVideoElement;
    await new Promise<void>((resolve) => {
      video.addEventListener("seeked", () => resolve(), { once: true });
      video.currentTime = video.duration - 0.25;
    });
  });
  await expect
    .poll(
      () =>
        video.evaluate((element) => (element as HTMLVideoElement).currentTime),
      { timeout: 10000 },
    )
    .toBeLessThan(2);
  await expect(video).toHaveJSProperty("paused", false);
  await expect(video).toHaveJSProperty("muted", false);
  const clearId = await page.evaluate(async () => {
    const { clearLed } = await import("/src/activate/led-bus.ts");
    const { DEFAULT_SETTINGS } = await import("/src/activate/types.ts");
    return (await clearLed(DEFAULT_SETTINGS)).id;
  });
  await waitForLedAck(page, clearId);
  await expect(led.locator(".led-portrait")).toHaveCount(0);
  await expect(video).toHaveJSProperty("paused", false);
  expect(
    await video.evaluate(
      (element) => element === (window as any).__backgroundVideo,
    ),
  ).toBe(true);
});

test.describe("Trình duyệt cho phép autoplay có tiếng", () => {
  test("Nền LED phát âm thanh ngay khi mở trang", async ({ baseURL }) => {
    const browser = await chromium.launch({
      channel: "chrome",
      args: ["--autoplay-policy=no-user-gesture-required"],
    });
    try {
      const page = await browser.newPage({ baseURL });
      await page.goto("/led");
      const video = page.locator(".led-background-video");
      await expect(video).toHaveClass(/is-playing/);
      await expect(video).toHaveJSProperty("muted", false);
      await expect(video).toHaveJSProperty("paused", false);
      await expect(
        page.getByRole("button", { name: "Bật âm thanh" }),
      ).toHaveCount(0);
      await expect
        .poll(() =>
          video.evaluate(
            (element) =>
              (
                element as HTMLVideoElement & {
                  webkitAudioDecodedByteCount: number;
                }
              ).webkitAudioDecodedByteCount,
          ),
        )
        .toBeGreaterThan(0);
    } finally {
      await browser.close();
    }
  });
});

test("Video nền tải lỗi vẫn dùng ảnh dự phòng, avatar và xác nhận LED tiếp tục hoạt động", async ({
  page,
  context,
}) => {
  const [id] = await seedLedInvites(page, 1);
  const led = await context.newPage();
  await led.route("**/Motion_video_for_banner_138968c6.mp4", (route) =>
    route.abort(),
  );
  const errors: string[] = [];
  led.on("pageerror", (error) => errors.push(error.message));
  await led.goto("/led");
  await waitForLedAck(page, await displayLedInvite(page, id));
  await expect(led.locator(".led-background-video")).not.toHaveClass(
    /is-playing/,
  );
  await expect(led.locator(".led-screen")).toHaveCSS(
    "background-image",
    /Gemini_Generated_Image_t6y331t6y331t6y3/,
  );
  await expect(
    led.getByAltText("Chân dung đã duyệt Khách chuyển động 1", { exact: true }),
  ).toBeVisible();
  await expect(led.getByRole("alert")).toHaveCount(0);
  expect(errors).toEqual([]);
});
