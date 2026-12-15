import { and, desc, eq, sql } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { APPLICATION_STATUSES, applicationAnswers, applicationEvents, applications, companies, jobOffers } from "../db/schema.js";

const createBody = z.object({
  company: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(300),
  url: z.string().trim().url().max(2000),
  // Only the type is checked here: a blank value is refused by the database CHECK, so
  // the whole transaction rolls back (R28/R29 demonstration).
  answers: z.array(z.object({ fieldKey: z.string().trim().min(1).max(200), value: z.string().max(5000) })).max(200)
    .refine((a) => new Set(a.map((x) => x.fieldKey)).size === a.length, "duplicate fieldKey"),
}).strict();

const idParam = z.object({ id: z.string().uuid() });
const statusBody = z.object({ status: z.enum(APPLICATION_STATUSES) }).strict();
const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(10) });

export const applicationRoutes = (db: Db): FastifyPluginAsync => async (app) => {
  // R28: company + offer + application + answers + event in ONE transaction.
  // Any thrown error rolls back all of it; duplicates give 409 (R30).
  app.post("/applications", async (req, reply) => {
    const body = createBody.parse(req.body);
    const userId = req.userId;
    const created = await db.transaction(async (tx) => {
      let [company] = await tx.select({ id: companies.id }).from(companies)
        .where(and(eq(companies.userId, userId), sql`lower(${companies.name}) = lower(${body.company})`));
      company ??= (await tx.insert(companies).values({ userId, name: body.company }).returning({ id: companies.id }))[0];

      let [offer] = await tx.select({ id: jobOffers.id }).from(jobOffers)
        .where(and(eq(jobOffers.userId, userId), eq(jobOffers.url, body.url)));
      offer ??= (await tx.insert(jobOffers).values({ userId, companyId: company.id, title: body.title, url: body.url }).returning({ id: jobOffers.id }))[0];

      const [application] = await tx.insert(applications).values({ userId, jobOfferId: offer.id, status: "applied" }).returning();
      if (body.answers.length) {
        await tx.insert(applicationAnswers).values(body.answers.map((a) => ({ ...a, applicationId: application.id })));
      }
      await tx.insert(applicationEvents).values({ applicationId: application.id, type: "applied", status: "applied" });
      return application;
    });
    return reply.code(201).send(created);
  });

  // R31: latest applications with their status
  app.get("/applications", async (req) => {
    const { limit } = listQuery.parse(req.query);
    return db
      .select({
        id: applications.id, status: applications.status, createdAt: applications.createdAt, updatedAt: applications.updatedAt,
        title: jobOffers.title, url: jobOffers.url, company: companies.name,
      })
      .from(applications)
      .innerJoin(jobOffers, eq(jobOffers.id, applications.jobOfferId))
      .innerJoin(companies, eq(companies.id, jobOffers.companyId))
      .where(eq(applications.userId, req.userId))
      .orderBy(desc(applications.createdAt))
      .limit(limit);
  });

  // R31: status change + event in one transaction. Not yours / unknown -> 404 (R8).
  app.patch("/applications/:id/status", async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { status } = statusBody.parse(req.body);
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(applications).set({ status, updatedAt: new Date() })
        .where(and(eq(applications.id, id), eq(applications.userId, req.userId))).returning();
      if (row) await tx.insert(applicationEvents).values({ applicationId: id, type: "status_changed", status });
      return row;
    });
    return updated ?? reply.code(404).send({ error: "not_found" });
  });
};
