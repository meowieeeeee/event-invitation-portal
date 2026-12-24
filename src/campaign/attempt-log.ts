import { z } from "zod";
import { JOB_STAGES, TIMING_KEYS } from "./invitation-job.ts";

export const ATTEMPT_FILTERS = ["all", "running", "failed", "succeeded"] as const;
export type AttemptFilter = (typeof ATTEMPT_FILTERS)[number];
/** Query of GET /api/admin/attempts. */
export const AttemptQuerySchema = z.object({
  status: z.enum(ATTEMPT_FILTERS).catch("all"),
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(0).max(100_000).catch(0),
});
export type AttemptQuery = z.infer<typeof AttemptQuerySchema>;

/** One guest making one invitation, from the button press to the card or the error. */
export const AttemptRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string(),
  status: z.enum(["running", "failed", "succeeded"]),
  createdAt: z.number(),
  /** So far while running, otherwise the whole attempt. */
  durationMs: z.number().nonnegative(),
  /** Current step while running, or the step that failed. Unknown for attempts made before steps were recorded. */
  stage: z.enum(JOB_STAGES).optional(),
  error: z.string().optional(),
  /** Step that took the longest. */
  slowest: z.object({ key: z.enum(TIMING_KEYS), ms: z.number() }).optional(),
  /** Short technical reason, e.g. ECONNREFUSED or HTTP 500. */
  detail: z.string().optional(),
});
export type AttemptRow = z.infer<typeof AttemptRowSchema>;
export const AttemptLogSchema = z.object({
  rows: z.array(AttemptRowSchema),
  page: z.number().int().nonnegative(),
  pages: z.number().int().positive(),
  /** Matches of the search text, by status. */
  counts: z.object({ all: z.number(), running: z.number(), failed: z.number(), succeeded: z.number() }),
  at: z.number(),
});
export type AttemptLog = z.infer<typeof AttemptLogSchema>;
