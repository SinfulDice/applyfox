import { and, eq } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { MAX_SUMMARY, fieldMappings, userAnswers, users } from "../db/schema.js";

const text = z.string().trim().max(500).nullable().optional();
const profileBody = z.object({
  email: z.string().trim().email().max(254).optional(),
  firstName: text,
  lastName: text,
  phone: text,
  city: text,
  jobTitle: text,
  linkedinUrl: text,
  websiteUrl: text,
  availability: text,
  summary: z.string().trim().max(MAX_SUMMARY).nullable().optional().transform((v) => (v === undefined ? undefined : v || null)), // absent = unchanged
  aiEnabled: z.boolean().optional(), // R43: the user switches the AI on or off
}).strict();

const idParam = z.object({ id: z.string().uuid() });
const answerBody = z.object({ key: z.string().trim().min(1).max(100), text: z.string().trim().min(1).max(5000) }).strict();
const mappingBody = z.object({
  domain: z.string().trim().min(1).max(253),
  selector: z.string().trim().min(1).max(500),
  profileKey: z.string().trim().min(1).max(100),
}).strict();

const profileColumns = {
  id: users.id, email: users.email, firstName: users.firstName, lastName: users.lastName, phone: users.phone,
  city: users.city, jobTitle: users.jobTitle, linkedinUrl: users.linkedinUrl, websiteUrl: users.websiteUrl,
  availability: users.availability, summary: users.summary, aiEnabled: users.aiEnabled,
};

export const profileRoutes = (db: Db): FastifyPluginAsync => async (app) => {
  // R14: profile
  app.get("/profile", async (req) => (await db.select(profileColumns).from(users).where(eq(users.id, req.userId)))[0]);
  app.put("/profile", async (req) => {
    const body = profileBody.parse(req.body);
    const [row] = await db.update(users).set(body).where(eq(users.id, req.userId)).returning(profileColumns);
    return row;
  });

  // R15: reusable answers, scoped to the caller (R8: someone else's id -> 404)
  app.get("/answers", async (req) => db.select().from(userAnswers).where(eq(userAnswers.userId, req.userId)));
  app.post("/answers", async (req, reply) => {
    const body = answerBody.parse(req.body);
    const [row] = await db.insert(userAnswers).values({ ...body, userId: req.userId }).returning();
    return reply.code(201).send(row);
  });
  app.put("/answers/:id", async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = answerBody.parse(req.body);
    const [row] = await db.update(userAnswers).set(body).where(and(eq(userAnswers.id, id), eq(userAnswers.userId, req.userId))).returning();
    return row ?? reply.code(404).send({ error: "not_found" });
  });
  app.delete("/answers/:id", async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const rows = await db.delete(userAnswers).where(and(eq(userAnswers.id, id), eq(userAnswers.userId, req.userId))).returning({ id: userAnswers.id });
    return rows.length ? reply.code(204).send() : reply.code(404).send({ error: "not_found" });
  });

  // R25: field mappings remembered per (domain, selector)
  app.get("/mappings", async (req) => {
    const { domain } = z.object({ domain: z.string().trim().min(1).max(253) }).parse(req.query);
    return db.select().from(fieldMappings).where(and(eq(fieldMappings.userId, req.userId), eq(fieldMappings.domain, domain)));
  });
  app.put("/mappings", async (req) => {
    const body = mappingBody.parse(req.body);
    const [row] = await db
      .insert(fieldMappings)
      .values({ ...body, userId: req.userId })
      .onConflictDoUpdate({ target: [fieldMappings.userId, fieldMappings.domain, fieldMappings.selector], set: { profileKey: body.profileKey } })
      .returning();
    return row;
  });
};
