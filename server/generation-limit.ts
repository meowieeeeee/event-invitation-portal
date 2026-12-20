import type { SqliteStore } from "./sqlite-store.ts";
import { GENERATION_LIMIT, type Employee } from "../src/activate/employees/types.ts";

/** settings key holding the admin-chosen default number of images per employee. */
export const LIMIT_SETTING = "generation-limit";

export function defaultLimit(db: SqliteStore): number {
  const value = db.get<number>("settings", LIMIT_SETTING);
  return Number.isInteger(value) ? value! : GENERATION_LIMIT;
}
/** Per-employee override wins over the event default. */
export function limitOf(db: SqliteStore, person: Pick<Employee, "generationLimit">): number {
  return Number.isInteger(person.generationLimit) ? person.generationLimit! : defaultLimit(db);
}
/** Response shape: adds the effective `limit`. Never write the result back to the store. */
export function withLimit<T extends Employee | undefined>(db: SqliteStore, person: T): T {
  return (person ? { ...person, limit: limitOf(db, person) } : person) as T;
}
