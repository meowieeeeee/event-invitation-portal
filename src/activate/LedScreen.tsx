import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { getInvite } from "./db";
import { subscribeLed, acknowledge } from "./led-bus";
import { ledScene } from "./led-state";
import { LedPortrait } from "./LedPortrait";
import { LedBackground, LED_POSTER } from "./LedBackground";
import type { Invite, LedState } from "./types";
import { useLedBackground } from "./led-background-media";
import { LedBackgroundConfig } from "./LedBackgroundConfig";
import { HomeLink } from "./HomeLink";

export default function Led() {
  const background = useLedBackground();
  const [state, setState] = useState<LedState>();
  const [portraits, setPortraits] = useState<Record<string, Invite>>({});
  const cache = useRef(new Map<string, Invite>());
  const [ready, setReady] = useState<Set<string>>(new Set());
  const presented = useCallback((requestId: string) => {
    setReady((previous) =>
      previous.has(requestId) ? previous : new Set([...previous, requestId]),
    );
  }, []);
  const [failure, setFailure] = useState<{ key: string; message: string }>();
  const [screenError, setScreenError] = useState("");
  const [readyBackground, setReadyBackground] = useState<string>();
  const backgroundReady =
    background.loaded && readyBackground === background.revision;
  const [backgroundFailure, setBackgroundFailure] = useState<{
    revision?: string;
    message: string;
  }>();
  const backgroundFailed = useCallback(
    (message: string) => {
      setBackgroundFailure({ revision: background.revision, message });
    },
    [background.revision],
  );
  const backgroundPresented = useCallback(() => {
    setReadyBackground(background.revision);
    setBackgroundFailure(undefined);
  }, [background.revision]);
  const visible = ledScene(state).visible;
  const visibleKey = visible.map((p) => p.requestId).join("|");
  const error =
    screenError ||
    background.error ||
    (backgroundFailure?.revision === background.revision
      ? backgroundFailure?.message
      : "") ||
    (failure?.key === visibleKey ? failure.message : "");
  const readyKey = visible
    .filter((p) => ready.has(p.requestId))
    .map((p) => p.requestId)
    .join("|");

  useEffect(
    () =>
      subscribeLed(
        ({ state: next }) => setState(next),
        () =>
          setScreenError("Không đọc được trạng thái LED. Hãy tải lại trang."),
      ),
    [],
  );
  useEffect(() => {
    let alive = true;
    const ids = new Set(visible.map((p) => p.requestId));
    for (const id of cache.current.keys())
      if (!ids.has(id)) cache.current.delete(id);
    setReady((previous) => new Set([...previous].filter((id) => ids.has(id))));
    setPortraits(Object.fromEntries(cache.current));
    const missing = visible.filter((p) => !cache.current.has(p.requestId));
    void Promise.all(
      missing.map(async (person) => {
        const invite = await getInvite(person.invitationId);
        if (!invite?.issued?.portrait?.size)
          throw new Error(
            "LED không tìm thấy thiệp có chân dung đã được duyệt.",
          );
        return { person, invite };
      }),
    )
      .then((records) => {
        if (!alive) return;
        for (const { person, invite } of records)
          cache.current.set(person.requestId, invite);
        setPortraits(Object.fromEntries(cache.current));
      })
      .catch((e) => {
        if (alive)
          setFailure({
            key: visibleKey,
            message:
              e instanceof Error
                ? e.message
                : "LED không đọc được ảnh chân dung.",
          });
      });
    return () => {
      alive = false;
    };
  }, [visibleKey]);
  useEffect(() => {
    if (!state) return;
    if (error) {
      void acknowledge(state, error).catch(() => {});
      return;
    }
    if (!backgroundReady || readyKey !== visibleKey) return;
    // Confirm only after every portrait has finished entering. This starts the
    // ten-second queue clock with the whole scene visible, including after reload.
    void acknowledge(state).catch(() =>
      setScreenError("Chưa gửi được xác nhận LED."),
    );
  }, [state?.id, visibleKey, readyKey, backgroundReady, error]);

  return (
    <main className="led-page" aria-label="Màn hình LED">
      <HomeLink className="home-link led-home-link" />
      <div
        className={`led-screen ${visible.length ? "showing-agent" : "waiting"}`}
        style={
          {
            backgroundImage: `url("${LED_POSTER}")`,
            "--card-accent": "#8dfce4",
          } as CSSProperties
        }
      >
        {background.loaded && (
          <LedBackground
            key={background.revision}
            media={background.background}
            onReady={backgroundPresented}
            onError={backgroundFailed}
          />
        )}
        <div
          className="led-avatar-row"
          role="group"
          aria-label={`${visible.length} avatar trên LED`}
        >
          {visible.map((person) => {
            const invite = portraits[person.requestId];
            return (
              <div
                className="led-portrait"
                key={person.requestId}
                data-invitation-id={person.invitationId}
                data-slot={person.slot}
              >
                {invite?.issued && (
                  <LedPortrait
                    requestId={person.requestId}
                    portrait={invite.issued.portrait}
                    name={invite.issued.name}
                    backgroundReady={
                      backgroundReady || ready.has(person.requestId)
                    }
                    onPresented={presented}
                    onError={() =>
                      setFailure({
                        key: visibleKey,
                        message:
                          "LED không tải được ảnh chân dung. Hãy tạo lại và duyệt thiệp rồi gửi lại.",
                      })
                    }
                  />
                )}
              </div>
            );
          })}
        </div>
        {error ? (
          <p className="led-waiting-copy" role="alert">
            {error}
          </p>
        ) : (
          <span className="sr-only" role="status">
            {visible.length
              ? `${visible.length} avatar đang hiển thị`
              : "Sẵn sàng kích hoạt tiềm năng"}
          </span>
        )}
      </div>
      <LedBackgroundConfig
        background={background.background}
        loaded={background.loaded}
      />
    </main>
  );
}
