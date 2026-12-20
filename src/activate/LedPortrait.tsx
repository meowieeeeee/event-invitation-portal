import { useRef, useState } from "react";
import { gsap } from "gsap";
import { useGSAP } from "@gsap/react";
import { ImageBlob } from "./ui";

gsap.registerPlugin(useGSAP);

export function LedPortrait({
  requestId,
  portrait,
  name,
  backgroundReady,
  onPresented,
  onError,
}: {
  requestId: string;
  portrait: Blob;
  name: string;
  backgroundReady: boolean;
  onPresented: (requestId: string) => void;
  onError: () => void;
}) {
  const motion = useRef<HTMLDivElement>(null);
  const presented = useRef(false);
  const [loaded, setLoaded] = useState(false);

  useGSAP(
    () => {
      const target = motion.current;
      if (!target || !loaded || !backgroundReady) return;
      const media = gsap.matchMedia();
      media.add(
        { all: "all", reduceMotion: "(prefers-reduced-motion: reduce)" },
        (context) => {
          const complete = () => {
            presented.current = true;
            onPresented(requestId);
          };
          if (context.conditions?.reduceMotion || presented.current) {
            gsap.set(target, {
              autoAlpha: 1,
              clearProps: "transform,willChange",
            });
            complete();
            return;
          }
          // Animate an inner layer so the five fixed slot transforms never move.
          gsap.set(target, { willChange: "transform,opacity" });
          gsap
            .timeline({ onComplete: complete })
            .fromTo(
              target,
              { autoAlpha: 0, y: 36, scale: 0.97 },
              {
                autoAlpha: 1,
                y: 0,
                scale: 1,
                duration: 1,
                ease: "power3.out",
                overwrite: "auto",
              },
            )
            .set(target, { clearProps: "transform,willChange" });
        },
      );
      return () => media.revert();
    },
    {
      scope: motion,
      dependencies: [loaded, backgroundReady, requestId, onPresented],
      revertOnUpdate: true,
    },
  );

  return (
    <div className="led-portrait-motion" ref={motion}>
      <ImageBlob
        blob={portrait}
        alt={`Chân dung đã duyệt ${name}`}
        onLoad={() => setLoaded(true)}
        onError={onError}
      />
    </div>
  );
}
