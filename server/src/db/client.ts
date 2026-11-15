import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://localhost/maybe_production",
});

// An idle client being dropped (DB restart, failover) must not take the process down; the pool reconnects on next use.
pool.on("error", (err) => console.error("idle postgres client error:", err.message));

export const db = drizzle({ client: pool });

/** The database, or a transaction on it: helpers that must run inside a caller's transaction take this. */
export type Db = Pick<typeof db, "select" | "insert" | "update" | "delete">;

/** created_at / updated_at for a row written now. */
export const stamps = () => {
  const now = new Date();
  return { created_at: now, updated_at: now };
};
