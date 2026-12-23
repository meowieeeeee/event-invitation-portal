import { z } from "zod";

/** Second-level password (ADMIN_DELETE_PASSWORD), sent with every import and deletion and checked only on the server. */
export const SecondPasswordSchema = z.string().min(1).max(128);
export const SECOND_PASSWORD_OPERATIONS: ReadonlySet<string> = new Set(["employees/clear", "employees/delete", "employees/import"]);
