import { z } from "zod";
import { JOB_STAGES, type JobStage } from "./invitation-job.ts";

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

export const STAGE_TITLES: Readonly<Record<JobStage, string>> = { identity: "Kiểm tra ảnh", queued: "Chờ lượt AI", portrait: "AI vẽ chân dung", cutout: "Tách nền", compose: "Ghép và lưu thư mời" };

/** How many guests are at one step of making an invitation. */
export const QueueStepSchema = z.object({
  stage: z.enum(JOB_STAGES),
  people: z.number().int().nonnegative(),
  /** Guests this step serves at the same time; for `queued`, the AI places they wait for. */
  capacity: z.number().int().positive(),
  /** Longest time a guest has been at this step. */
  longestMs: z.number().nonnegative(),
});
export type QueueStep = z.infer<typeof QueueStepSchema>;

/** Payload of GET /api/admin/queue. A stage is null when it is not running in this process. */
export const QueueStatusSchema = z.object({
  portrait: QueueStageSchema.nullable(),
  cutout: QueueStageSchema.nullable(),
  /** Every step in order of work. */
  steps: z.array(QueueStepSchema),
  /** Guests served at once; more are asked to try again later. */
  maxPeople: z.number().int().positive(),
  /** Reserved generation attempts not yet completed/failed (SQLite, survives restarts). */
  pendingAttempts: z.number().int().nonnegative(),
  at: z.number().int(),
});
export type QueueStatus = z.infer<typeof QueueStatusSchema>;

export type QueueLevel = "idle" | "busy" | "high" | "full";
/** A step is backed up when guests wait for more than two full rounds ahead of them. */
export const stepLevel = ({ people, capacity }: QueueStep): Exclude<QueueLevel, "full"> => !people ? "idle" : people > capacity * 3 ? "high" : "busy";
