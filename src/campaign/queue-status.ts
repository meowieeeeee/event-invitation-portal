import { z } from "zod";

/** Live load of one processing stage (portrait relay or cutout pool). */
export const QueueStageSchema = z.object({
  running: z.number().int().nonnegative(),
  queued: z.number().int().nonnegative(),
  /** Jobs that can run at the same time. */
  capacity: z.number().int().positive(),
  /** Waiting jobs above this are rejected with QUEUE_FULL. */
  maxQueue: z.number().int().nonnegative(),
});
export type QueueStage = z.infer<typeof QueueStageSchema>;

/** Payload of GET /api/admin/queue. A stage is null when it is not running in this process. */
export const QueueStatusSchema = z.object({
  portrait: QueueStageSchema.nullable(),
  cutout: QueueStageSchema.nullable(),
  /** Reserved generation attempts not yet completed/failed (SQLite, survives restarts). */
  pendingAttempts: z.number().int().nonnegative(),
  at: z.number().int(),
});
export type QueueStatus = z.infer<typeof QueueStatusSchema>;

export type QueueLevel = "idle" | "busy" | "high" | "full";
/** Severity from how full the waiting line is. */
export function queueLevel(stage: QueueStage): QueueLevel {
  if (!stage.running && !stage.queued) return "idle";
  if (!stage.maxQueue) return stage.running >= stage.capacity ? "full" : "busy";
  const ratio = stage.queued / stage.maxQueue;
  return ratio >= 0.9 ? "full" : ratio >= 0.6 ? "high" : "busy";
}
