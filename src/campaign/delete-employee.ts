import { z } from "zod";

/** Body of POST /api/data/employees/delete, next to the second-level `password`. */
export const DeleteEmployeeSchema = z.object({ employeeId: z.string().min(1).max(250) });
export type DeleteEmployeeRequest = z.infer<typeof DeleteEmployeeSchema> & { password: string };
export type DeletedEmployee = { id: string; code: string; name: string; images: number };
