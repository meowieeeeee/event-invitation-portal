/** Result of POST /api/data/employees/clear. Its body holds only the second-level `password`. */
export type ClearedData = { employees: number; images: number };
