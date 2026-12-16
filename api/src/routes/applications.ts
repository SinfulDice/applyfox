import { and, desc, eq, sql } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { generateCv } from "../cv/generate.js";
import { buildTailoredCv, type RenderCv } from "../cv/service.js";
import { APPLICATION_STATUSES, applicationAnswers, applicationCvs, applicationEvents, applications, companies, jobOffers } from "../db/schema.js";
import { httpError } from "../cv/service.js";
import { selectionBody } from "./cv.js";

const createBody = z.object({
  company: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(300),
  url: z.string().trim().url().max(2000),
  // Only the type is checked here: a blank value is refused by the database CHECK, so
  // the whole transaction rolls back (R28/R29 demonstration).
  answers: z.array(z.object({ fieldKey: z.string().trim().min(1).max(200), value: z.string().max(5000) })).max(200)
    .refine((a) => new Set(a.map((x) => x.fieldKey)).size === a.length, "duplicate fieldKey"),
  // R40: the selection behind the tailored CV that was sent; the server regenerates the PDF from it.
  cv: selectionBody.optional(),
}).strict();

// R50: the same offer data as a post, without the CV. Blank values are refused by the database CHECK (whole request undone).
const draftBody = createBody.omit({ cv: true });

const idParam = z.object({ id: z.string().uuid() });
const statusBody = z.object({ status: z.enum(APPLICATION_STATUSES) }).strict();
const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(10) });

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type AnswerInput = { fieldKey: string; value: string };

/** The company of this user (matched without case) and the offer with this URL; either is created when missing. */
async function companyAndOffer(tx: Tx, userId: string, body: { company: string; title: string; url: string }) {
  let [company] = await tx.select({ id: companies.id }).from(companies)
    .where(and(eq(companies.userId, userId), sql`lower(${companies.name}) = lower(${body.company})`));
  company ??= (await tx.insert(companies).values({ userId, name: body.company }).returning({ id: companies.id }))[0];
  let [offer] = await tx.select({ id: jobOffers.id }).from(jobOffers).where(and(eq(jobOffers.userId, userId), eq(jobOffers.url, body.url)));
  offer ??= (await tx.insert(jobOffers).values({ userId, companyId: company.id, title: body.title, url: body.url }).returning({ id: jobOffers.id }))[0];
  return { company, offer };
}

/** One row per (application, field): a new value replaces the old one, a new field is added (R50, R52). */
async function saveAnswers(tx: Tx, applicationId: string, answers: AnswerInput[]) {
  if (!answers.length) return;
  await tx.insert(applicationAnswers).values(answers.map((a) => ({ ...a, applicationId })))
    .onConflictDoUpdate({ target: [applicationAnswers.applicationId, applicationAnswers.fieldKey], set: { value: sql`excluded.value` } });
}

export const applicationRoutes = (db: Db, render: RenderCv = generateCv): FastifyPluginAsync => async (app) => {
  // R50: "Remplir" keeps a draft. Replaying it (other pages of the form) never duplicates anything: one company,
  // one offer, one application per offer, one answer per field. One transaction; a blank answer undoes it all.
  app.put("/applications/draft", async (req, reply) => {
    const body = draftBody.parse(req.body);
    const userId = req.userId;
    const result = await db.transaction(async (tx) => {
      const { offer } = await companyAndOffer(tx, userId, body);
      const [existing] = await tx.select({ id: applications.id, status: applications.status }).from(applications)
        .where(and(eq(applications.userId, userId), eq(applications.jobOfferId, offer.id)));
      if (existing && existing.status !== "draft") return { id: existing.id, status: existing.status, created: false }; // already posted: untouched
      const application = existing ?? (await tx.insert(applications).values({ userId, jobOfferId: offer.id, status: "draft" }).returning())[0];
      await saveAnswers(tx, application.id, body.answers);
      return { id: application.id, status: application.status, created: !existing };
    });
    return reply.code(result.created ? 201 : 200).send({ id: result.id, status: result.status });
  });

  // R28: company + offer + application + answers + event in ONE transaction.
  // Any thrown error rolls back all of it; duplicates give 409 (R30).
  app.post("/applications", async (req, reply) => {
    const body = createBody.parse(req.body);
    const userId = req.userId;
    // Unknown entry ids give 404 here, before anything is written.
    const cv = body.cv ? await buildTailoredCv(db, userId, body.cv, render) : null;
    if (body.cv && !cv) return reply.code(400).send({ error: "profile_incomplete" });
    const created = await db.transaction(async (tx) => {
      const { company, offer } = await companyAndOffer(tx, userId, body);
      const [existing] = await tx.select({ id: applications.id, status: applications.status }).from(applications)
        .where(and(eq(applications.userId, userId), eq(applications.jobOfferId, offer.id)));
      if (existing && existing.status !== "draft") throw httpError(409, "already applied"); // R30: undoes what this request wrote
      let application;
      if (existing) {
        // R52: the draft of this offer becomes the posted application; the user's corrections are kept.
        await tx.update(jobOffers).set({ companyId: company.id, title: body.title }).where(eq(jobOffers.id, offer.id));
        [application] = await tx.update(applications).set({ status: "applied", updatedAt: new Date() }).where(eq(applications.id, existing.id)).returning();
      } else {
        [application] = await tx.insert(applications).values({ userId, jobOfferId: offer.id, status: "applied" }).returning();
      }
      await saveAnswers(tx, application.id, body.answers);
      await tx.insert(applicationEvents).values({ applicationId: application.id, type: "applied", status: "applied" });
      if (cv) {
        await tx.insert(applicationCvs).values({ applicationId: application.id, filename: cv.filename, mimeType: "application/pdf", data: cv.pdf })
          .onConflictDoUpdate({ target: applicationCvs.applicationId, set: { filename: cv.filename, data: cv.pdf, createdAt: new Date() } });
      }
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
        hasCv: sql<boolean>`exists (select 1 from ${applicationCvs} where ${applicationCvs.applicationId} = ${applications.id})`,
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

  // R40: the CV that was sent with this application. 404 if it is not the caller's application or has no CV (R8).
  app.get("/applications/:id/cv", async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const [cv] = await db
      .select({ filename: applicationCvs.filename, data: applicationCvs.data })
      .from(applicationCvs)
      .innerJoin(applications, eq(applications.id, applicationCvs.applicationId))
      .where(and(eq(applications.id, id), eq(applications.userId, req.userId)));
    if (!cv) return reply.code(404).send({ error: "not_found" });
    return reply
      .header("content-type", "application/pdf")
      .header("content-disposition", `attachment; filename="${cv.filename.replace(/[^\x20-\x7e]|["\\]/g, "_")}"`)
      .send(cv.data);
  });
};
