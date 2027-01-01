import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/client.js";
import { parse } from "../lib/util.js";
import { loadReview, SETTLED, settledKeys } from "../services/review.js";
import { setSetting } from "../services/settings.js";

export async function reviewRoutes(app: FastifyInstance) {
  app.get("/api/review", async (req) => loadReview(req.user.familyId));

  /** "Leave it" / "keep both": don't bring this item up again (or do, to undo). */
  app.put("/api/review/settled", async (req) => {
    const b = parse(z.object({ key: z.string().regex(/^(category|duplicate)(:[0-9a-f-]{36}){1,2}$/), settled: z.boolean() }), req.body);
    const keys = await settledKeys();
    if (b.settled) keys.add(b.key); else keys.delete(b.key);
    await setSetting(db, SETTLED, [...keys]);
    return { ok: true };
  });
}
