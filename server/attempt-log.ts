import { CAMPAIGN } from "../src/activate/types.ts";
import type { Employee, GenerationAttempt } from "../src/activate/employees/types.ts";
import type { AttemptLog, AttemptQuery, AttemptRow } from "../src/campaign/attempt-log.ts";
import { TIMING_KEYS, type JobStage } from "../src/campaign/invitation-job.ts";
import { searchable } from "../src/campaign/searchable.ts";
import type { SqliteStore } from "./sqlite-store.ts";
import { storeService } from "./store-service.ts";

const PAGE_SIZE = 50;
const STATUS = { pending: "running", failed: "failed", succeeded: "succeeded" } as const;

const slowestOf = ({ timings = {} }: GenerationAttempt) => TIMING_KEYS.map(key => ({ key, ms: timings[key] ?? 0 })).reduce<AttemptRow["slowest"]>((top, next) => next.ms > (top?.ms ?? 0) ? next : top, undefined);
/** Every attempt in SQLite, newest first. `stageOf` adds the live step of attempts this server is working on. */
export function readAttemptLog(db: SqliteStore, { status, q, page }: AttemptQuery, stageOf: (attemptId: string) => JobStage | undefined): AttemptLog {
  storeService(db, "employees/refund-expired");
  const now = Date.now(), needle = searchable(q);
  const people = new Map(db.all<Employee>("employees", "AND event_id=?", [CAMPAIGN.id]).filter(person => !needle || searchable(`${person.name} ${person.code}`).includes(needle)).map(person => [person.id, person]));
  const attempts = db.all<GenerationAttempt>("attempts", "ORDER BY created_at DESC").filter(attempt => people.has(attempt.employeeId));
  const counts = { all: attempts.length, running: 0, failed: 0, succeeded: 0 };
  for (const attempt of attempts) counts[STATUS[attempt.status]]++;
  const matching = status === "all" ? attempts : attempts.filter(attempt => STATUS[attempt.status] === status);
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE)), current = Math.min(page, pages - 1);
  const rows = matching.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map((attempt): AttemptRow => {
    const person = people.get(attempt.employeeId)!, running = attempt.status === "pending";
    return { id: attempt.id, name: person.registeredName ?? person.name, code: person.code, status: STATUS[attempt.status], createdAt: attempt.createdAt,
      durationMs: Math.max(0, (attempt.finishedAt ?? now) - attempt.createdAt), stage: running ? stageOf(attempt.id) : attempt.failedStage, error: attempt.error, detail: attempt.detail, slowest: slowestOf(attempt) };
  });
  return { rows, page: current, pages, counts, at: now };
}
