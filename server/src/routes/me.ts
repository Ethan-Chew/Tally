import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/client.js";
import { families, users } from "../db/schema.js";
import { parse } from "../lib/util.js";
import { syncRatesSoon } from "../services/rates.js";

export async function meRoutes(app: FastifyInstance) {
  app.get("/api/me", async (req) => {
    const [user] = await db
      .select({ id: users.id, email: users.email, first_name: users.first_name, last_name: users.last_name, default_period: users.default_period, currency: families.currency, family_name: families.name, country: families.country })
      .from(users).innerJoin(families, eq(families.id, users.family_id)).where(eq(users.id, req.user.id));
    return { user };
  });

  app.patch("/api/me", async (req) => {
    const b = parse(
      z.object({
        first_name: z.string().nullish(),
        last_name: z.string().nullish(),
        default_period: z.string().optional(),
        currency: z.string().length(3).optional(),
        family_name: z.string().nullish(),
      }),
      req.body,
    );
    await db
      .update(users)
      .set({ default_period: b.default_period, ...("first_name" in b ? { first_name: b.first_name ?? null } : {}), ...("last_name" in b ? { last_name: b.last_name ?? null } : {}), updated_at: new Date() })
      .where(eq(users.id, req.user.id));
    if (b.currency || "family_name" in b) {
      await db
        .update(families)
        .set({ currency: b.currency?.toUpperCase(), ...("family_name" in b ? { name: b.family_name ?? null } : {}), updated_at: new Date() })
        .where(eq(families.id, req.user.familyId));
      if (b.currency && b.currency.toUpperCase() !== req.user.currency) syncRatesSoon(req.user.familyId, b.currency.toUpperCase());
    }
    return { ok: true };
  });
}
