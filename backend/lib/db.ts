import { Pool, QueryResult, QueryResultRow } from "pg";

const globalForPg = globalThis as unknown as {
  kaminoPool?: Pool;
};

const connectionString =
  process.env.DATABASE_URL ??
  "postgres://kamino:kamino@127.0.0.1:5432/kamino";

export const pool =
  globalForPg.kaminoPool ??
  new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

if (process.env.NODE_ENV !== "production") {
  globalForPg.kaminoPool = pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return pool.query<T>(text, params);
}
