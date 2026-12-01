/**
 * The one thing the Postgres store needs from a driver: run a statement with
 * positional parameters (`$1`, `$2`, …) and hand the rows back.
 *
 * `pg` is `(text, params) => pool.query(text, params).then((r) => r.rows)`,
 * Prisma is `(text, params) => prisma.$queryRawUnsafe(text, ...params)`,
 * postgres.js is `(text, params) => sql.unsafe(text, params)`.
 */
export interface SqlClient {
  query<T>(text: string, params: unknown[]): Promise<T[]>;
}

/** The slice of a logger the stores write to; pino and console both fit. */
export interface StoreLogger {
  debug(obj: object, msg?: string): void;
}
