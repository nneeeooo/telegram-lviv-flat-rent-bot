import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __pgClient?: ReturnType<typeof postgres>;
  __drizzleDb?: Database;
};

export function getDb(): Database | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;

  if (!globalForDb.__drizzleDb) {
    const client =
      globalForDb.__pgClient ??
      postgres(url, {
        max: 10,
        idle_timeout: 20,
        connect_timeout: 10,
      });
    globalForDb.__pgClient = client;
    globalForDb.__drizzleDb = drizzle(client, { schema });
  }

  return globalForDb.__drizzleDb;
}
