// Dependency-free so client code (e.g. lib/report-schema.ts) can import it.

/** Largest value of a Postgres `integer` column (every id and count in this schema). */
export const MAX_DB_INT = 2_147_483_647
