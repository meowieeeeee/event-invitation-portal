import { z } from "zod";

/** What the server is doing for one guest. The order is the order of work. */
export const JOB_STAGES = ["identity", "queued", "portrait", "cutout", "compose"] as const;
export type JobStage = (typeof JOB_STAGES)[number];
/** Where the time of one attempt went, in milliseconds. `upload` is the guest's photo reaching the server,
 * `queued` waiting for a place at the AI, `draw` the AI itself and `download` fetching its image. */
export const TIMING_KEYS = ["upload", "identity", "queued", "draw", "download", "cutout", "compose"] as const;
export type TimingKey = (typeof TIMING_KEYS)[number];
export const TimingsSchema = z.partialRecord(z.enum(TIMING_KEYS), z.number().int().nonnegative().max(86_400_000));
export type Timings = z.infer<typeof TimingsSchema>;
export const JobStatusSchema = z.discriminatedUnion("state", [
  /** The server knows no job for this guest: none was sent, or the server has restarted since. */
  z.object({ state: z.literal("none") }),
  z.object({ state: z.literal("running"), id: z.string(), stage: z.enum(JOB_STAGES), /** When this stage began, by the server's clock. */ stageMs: z.number() }),
  z.object({ state: z.literal("done"), id: z.string(), invitationId: z.string() }),
  z.object({ state: z.literal("failed"), id: z.string(), error: z.string() }),
]);
export type JobStatus = z.infer<typeof JobStatusSchema>;
export type RunningJob = Extract<JobStatus, { state: "running" }>;
/** Text fields sent beside the photo. Name and agency code always come from the employee list. */
export const JobRequestSchema = z.object({
  requestId: z.string().uuid(),
  pose: z.enum(["stronger", "faster", "better"]),
  agencyName: z.string().max(120),
  location: z.enum(["dalat", "halong"]),
});
export type JobRequest = z.infer<typeof JobRequestSchema>;
export const MAX_JOB_PHOTO = 15 * 1024 * 1024;
