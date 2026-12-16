import { z } from "zod";
import type { FastifyPluginAsync } from "fastify";
import type { AiClient } from "../ai/client.js";
import { aiStatus, useAi } from "../ai/service.js";
import { extractOffer, matchFields } from "../ai/tasks.js";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { userAnswers } from "../db/schema.js";

const offerBody = z.object({
  title: z.string().trim().max(300).default(""),
  titles: z.array(z.string().trim().max(300)).max(10).optional(),
  text: z.string().max(20_000),
}).strict();
const fieldsBody = z.object({
  fields: z.array(z.object({ id: z.string().min(1).max(200), label: z.string().trim().min(1).max(200) }).strict()).min(1).max(40),
}).strict();

export const aiRoutes = (db: Db, ai: AiClient, limit: number | null): FastifyPluginAsync => async (app) => {
  // R43: is the AI configured on the server, switched on by this user, and how many calls are left today.
  app.get("/ai/status", async (req) => aiStatus(db, ai, req.userId, limit));

  // R45: company, job title, place and contract read from the offer. Nothing is stored.
  app.post("/ai/offer", async (req) => {
    const offer = offerBody.parse(req.body);
    return useAi(db, ai, req.userId, limit, (c) => extractOffer(c.complete, offer));
  });

  // R46: which profile data goes in which unknown field. Only the labels of the fields are sent.
  app.post("/ai/fields", async (req) => {
    const { fields } = fieldsBody.parse(req.body);
    // R54: the keys (never the texts) of this user's saved answers are offered as targets too.
    const keys = (await db.select({ key: userAnswers.key }).from(userAnswers).where(eq(userAnswers.userId, req.userId))).map((r) => r.key).slice(0, 30);
    const matches = await useAi(db, ai, req.userId, limit, (c) => matchFields(c.complete, fields, keys));
    return { matches };
  });
};
