import { useEffect, useRef, useState } from "react";
import { Volume2 } from "lucide-react";
import { useObjectURL } from "./context";
import type { LedBackgroundMedia } from "./types";

export const LED_POSTER = "/demo/Gemini_Generated_Image_t6y331t6y331t6y3.png";
const LED_VIDEO = "/demo/Motion_video_for_banner_138968c6.mp4";

export function LedBackground({
  media,
  onReady,
  onError,
}: {
  media?: LedBackgroundMedia;
  onReady: () => void;
  onError: (message: string) => void;
}) {
  const url = useObjectURL(media?.blob);
  if (media && !url) return null;
  if (media?.kind === "image") return (
    <div className="led-background-layer" aria-hidden="true">
      <img className="led-background-image" src={url} alt="" onLoad={onReady}
        onError={() => onError("Không tải được ảnh nền LED. Hãy chọn ảnh khác trong cấu hình nền.")} />
    </div>
  );
  return <VideoBackground key={url || "default"} src={url || LED_VIDEO} custom={!!media} onReady={onReady} onError={onError} />;
}

function VideoBackground({ src, custom, onReady, onError }: {
  src: string;
  custom: boolean;
  onReady: () => void;
  onError: (message: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [posterReady, setPosterReady] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  useEffect(() => {
    const image = new Image();
    image.onload = () => setPosterReady(true);
    image.onerror = () => setPosterFailed(true);
    image.src = LED_POSTER;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, []);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    let active = true;
    element.muted = false;
    element.defaultMuted = false;
    const play = async () => {
      if (!active) return;
      try {
        await element.play();
      } catch (error) {
        if (!active) return;
        // Keep the background moving when the browser requires a click for audio.
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          element.muted = true;
          try {
            await element.play();
            return;
          } catch {
            if (!active) return;
          }
        }
        if (active) setVideoFailed(true);
      }
    };
    const resume = () => {
      if (document.visibilityState === "visible") play();
    };
    play();
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", resume);
      element.pause();
    };
  }, []);

  useEffect(() => {
    if (!videoFailed) return;
    if (custom) {
      onError("Không phát được video nền LED. Hãy chọn video khác trong cấu hình nền.");
      return;
    }
    if (posterReady) onReady();
    else if (posterFailed)
      onError("Không tải được nền LED. Hãy tải lại trang.");
  }, [videoFailed, posterReady, posterFailed, onReady, onError, custom]);

  const enableSound = () => {
    const element = video.current;
    if (!element) return;
    element.muted = false;
    element.volume = 1;
    void element.play().catch(() => {
      if (video.current !== element) return;
      element.muted = true;
      void element.play().catch(() => setVideoFailed(true));
    });
  };

  return (
    <>
      <div className="led-background-layer" aria-hidden="true">
        <video
          ref={video}
          className={`led-background-video ${custom ? "is-custom" : ""} ${playing && !videoFailed ? "is-playing" : ""}`}
          src={src}
          poster={LED_POSTER}
          autoPlay
          loop
          playsInline
          preload="auto"
          controls={false}
          disablePictureInPicture
          aria-hidden="true"
          tabIndex={-1}
          onVolumeChange={(event) =>
            setSoundEnabled(
              !event.currentTarget.muted && event.currentTarget.volume > 0,
            )
          }
          onPlaying={() => {
            setPlaying(true);
            setSoundEnabled(
              !!video.current &&
                !video.current.muted &&
                video.current.volume > 0,
            );
            setVideoFailed(false);
            onReady();
          }}
          onError={() => setVideoFailed(true)}
        />
      </div>
      {playing && !videoFailed && !soundEnabled && (
        <button
          type="button"
          className="led-sound-button"
          onClick={enableSound}
        >
          <Volume2 size={18} aria-hidden="true" />
          Bật âm thanh
        </button>
      )}
    </>
  );
}
