import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { db } from "./db/client.js";
import { families, users } from "./db/schema.js";
import { HttpError } from "./lib/util.js";

/**
 * There are no user accounts: this is a single-person app. Every request acts as the
 * first user (and their family) found in the database, so existing data just works.
 * The server binds to localhost by default; don't expose it to a network you don't trust.
 */
export interface Owner {
  id: string;
  familyId: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  currency: string;
}

declare module "fastify" {
  interface FastifyRequest {
    user: Owner;
  }
}

export function registerOwner(app: FastifyInstance) {
  app.addHook("preHandler", async (req) => {
    if (!req.url.startsWith("/api/") || req.url === "/api/health") return;
    const [u] = await db
      .select({ id: users.id, familyId: users.family_id, email: users.email, firstName: users.first_name, lastName: users.last_name, currency: families.currency })
      .from(users)
      .innerJoin(families, eq(families.id, users.family_id))
      .orderBy(asc(users.created_at))
      .limit(1);
    if (!u) throw new HttpError(500, "No user/family found in the database. Restore your Maybe dump first.");
    req.user = { ...u, currency: u.currency ?? "USD" };
  });
}
