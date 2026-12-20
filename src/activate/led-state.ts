import { uuid } from "./uuid.ts";
import type { LedPerson, LedScene, LedState, PublicSettings } from "./types";
export const LED_CAPACITY = 5;
export const LED_QUEUE_DELAY = 10_000;
export const LED_SLOT_ORDER = [2, 1, 3, 0, 4] as const;

function fixedSlots(scene: LedScene): LedScene {
  const occupied = new Set(
    scene.visible.flatMap((p) => (p.slot !== undefined ? [p.slot] : [])),
  );
  if (scene.visible.every((p) => p.slot !== undefined)) return scene;
  return {
    ...scene,
    visible: scene.visible.map((person) => {
      if (person.slot !== undefined) return person;
      const slot = LED_SLOT_ORDER.find((position) => !occupied.has(position))!;
      occupied.add(slot);
      return { ...person, slot };
    }),
  };
}

export function ledScene(state?: LedState, now = Date.now()): LedScene {
  if (state?.scene) return fixedSlots(state.scene);
  // Read existing single-avatar sessions without resurrecting an expired display.
  if (
    state?.invitationId &&
    ((state.duration !== undefined && state.startedAt === undefined) ||
      state.expiresAt > now)
  ) {
    return {
      visible: [
        {
          invitationId: state.invitationId,
          requestId: state.id,
          queuedAt: state.createdAt,
          slot: 2,
        },
      ],
      queue: [],
    };
  }
  return { visible: [], queue: [] };
}
export function enqueueLedState(
  current: LedState | undefined,
  invitationId: string,
  settings: PublicSettings,
  now = Date.now(),
): LedState {
  const scene = ledScene(current, now);
  const duplicate = [...scene.visible, ...scene.queue].some(
    (p) => p.invitationId === invitationId,
  );
  const person: LedPerson = {
    invitationId,
    requestId: uuid(),
    queuedAt: now,
    ...(scene.visible.length < LED_CAPACITY
      ? {
          slot: LED_SLOT_ORDER.find(
            (slot) => !scene.visible.some((p) => p.slot === slot),
          ),
        }
      : {}),
  };
  const visible =
    !duplicate && scene.visible.length < LED_CAPACITY
      ? [...scene.visible, person]
      : scene.visible;
  const queue =
    !duplicate && scene.visible.length >= LED_CAPACITY
      ? [...scene.queue, person]
      : scene.queue;
  return {
    id: uuid(),
    invitationId,
    createdAt: now,
    expiresAt: 0,
    width: settings.ledWidth,
    height: settings.ledHeight,
    scene: {
      visible,
      queue,
      ...(scene.nextAt !== undefined ? { nextAt: scene.nextAt } : {}),
    },
  };
}
export function advanceLedState(current: LedState, now = Date.now()): LedState {
  const scene = current.scene ? fixedSlots(current.scene) : undefined;
  if (!scene?.queue.length || scene.nextAt === undefined || scene.nextAt > now)
    return current;
  const next = scene.queue[0];
  return {
    ...current,
    id: uuid(),
    createdAt: now,
    startedAt: undefined,
    expiresAt: 0,
    scene: {
      visible: [
        ...scene.visible.slice(1),
        { ...next, slot: scene.visible[0].slot },
      ],
      queue: scene.queue.slice(1),
    },
  };
}
