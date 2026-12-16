import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import { extractFromText, importWarnings, type Suggestion } from "../cv/extract.js";
import { generateCv } from "../cv/generate.js";
import { buildFullCv, buildTailoredCv, httpError, type RenderCv } from "../cv/service.js";
import { tailor } from "../cv/tailor.js";
import { InvalidPdfError, pdfToText } from "../cv/pdftotext.js";
import type { AiClient } from "../ai/client.js";
import { AiRefusal, useAi, type AiReason } from "../ai/service.js";
import { analyzeCv, scoreEntries, summaryWarnings, writeSummary } from "../ai/tasks.js";
import type { Db } from "../db/client.js";
import { ENTRY_KINDS, MAX_CV_BYTES, cvEntries, cvs, users } from "../db/schema.js";

const optional = (max: number) =>
  z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const entryFields = {
  title: z.string().trim().min(1).max(200),
  organization: optional(200),
  startDate: optional(50),
  endDate: optional(50),
  description: optional(2000),
};
const entryBody = z.object(entryFields).strict();
const createBody = z.object({ kind: z.enum(ENTRY_KINDS), ...entryFields }).strict();
const importBody = z.object({ entries: z.array(createBody).min(1).max(60), replace: z.boolean().default(false) }).strict();
const orderBody = z.object({ kind: z.enum(ENTRY_KINDS), ids: z.array(z.string().uuid()).max(200) }).strict();
const idParam = z.object({ id: z.string().uuid() });
export const selectionBody = z.object({
  entryIds: z.array(z.string().uuid()).max(200),
  jobTitle: z.string().trim().max(80).nullable().optional(),
  summary: z.string().trim().max(600).nullable().optional(), // R42: the summary the user validated for this CV
}).strict();
const summaryBody = z.object({
  title: z.string().trim().max(300).default(""),
  text: z.string().max(20_000),
  entryIds: z.array(z.string().uuid()).max(200),
}).strict();
const tailorBody = z.object({
  title: z.string().trim().max(300).default(""),
  titles: z.array(z.string().trim().max(300)).max(10).optional(), // candidates read from the page (h1, h2, og:title, page title)
  text: z.string().max(20_000),
}).strict();
const uploadQuery = z.object({ filename: z.string().trim().min(1).max(255).default("cv.pdf") });

const attachment = (reply: FastifyReply, filename: string, pdf: Buffer) => {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return reply
    .header("content-type", "application/pdf")
    .header("content-disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`)
    .send(pdf);
};

export const cvRoutes = (db: Db, render: RenderCv = generateCv, ai: AiClient, aiLimit: number | null): FastifyPluginAsync => async (app) => {
  // The raw PDF is the request body. The limit is enforced by Fastify before the body is kept (413).
  app.addContentTypeParser("application/pdf", { parseAs: "buffer", bodyLimit: MAX_CV_BYTES }, (_req, body, done) => done(null, body));

  const cvMeta = { filename: cvs.filename, size: sql<number>`octet_length(${cvs.data})`.mapWith(Number), updatedAt: cvs.createdAt };

  // R17 + R18: store the PDF (replacing the previous one), return proposals extracted from it.
  // Nothing is written to the profile here: the user validates first.
  app.put("/cv", { bodyLimit: MAX_CV_BYTES }, async (req, reply) => {
    const { filename } = uploadQuery.parse(req.query);
    const pdf = req.body;
    if (!Buffer.isBuffer(pdf) || pdf.subarray(0, 5).toString("latin1") !== "%PDF-") {
      return reply.code(400).send({ error: "invalid_pdf" });
    }
    let suggestions: Suggestion;
    let text: string;
    try {
      text = await pdfToText(pdf, "content");
      suggestions = extractFromText(text);
      // Content order is the best guess; if it finds no experience or education, poppler's own reading order may.
      if (!suggestions.experiences.length && !suggestions.educations.length) {
        const readingText = await pdfToText(pdf, "reading");
        const alt = extractFromText(readingText);
        if (alt.experiences.length || alt.educations.length) { suggestions = alt; text = readingText; }
      }
    } catch (e) {
      if (e instanceof InvalidPdfError) return reply.code(400).send({ error: "invalid_pdf" });
      throw e;
    }
    await db
      .insert(cvs)
      .values({ userId: req.userId, filename, mimeType: "application/pdf", data: pdf })
      .onConflictDoUpdate({ target: cvs.userId, set: { filename, mimeType: "application/pdf", data: pdf, createdAt: new Date() } });
    const [cv] = await db.select(cvMeta).from(cvs).where(eq(cvs.userId, req.userId));
    return { cv, suggestions, warnings: importWarnings(text, suggestions) };
  });

  app.get("/cv", async (req, reply) => {
    const [cv] = await db.select(cvMeta).from(cvs).where(eq(cvs.userId, req.userId));
    return cv ?? reply.code(404).send({ error: "not_found" });
  });

  app.get("/cv/file", async (req, reply) => {
    const [cv] = await db.select({ filename: cvs.filename, data: cvs.data }).from(cvs).where(eq(cvs.userId, req.userId));
    return cv ? attachment(reply, cv.filename, cv.data) : reply.code(404).send({ error: "not_found" });
  });

  // R19: build a CV from profile + entries. GET downloads it; POST makes it the current CV.
  app.get("/cv/generate", async (req, reply) => {
    const cv = await buildFullCv(db, req.userId, render);
    return cv ? attachment(reply, cv.filename, cv.pdf) : reply.code(400).send({ error: "profile_incomplete" });
  });
  app.post("/cv/generate", async (req, reply) => {
    const cv = await buildFullCv(db, req.userId, render);
    if (!cv) return reply.code(400).send({ error: "profile_incomplete" });
    await db
      .insert(cvs)
      .values({ userId: req.userId, filename: cv.filename, mimeType: "application/pdf", data: cv.pdf })
      .onConflictDoUpdate({ target: cvs.userId, set: { filename: cv.filename, mimeType: "application/pdf", data: cv.pdf, createdAt: new Date() } });
    const [row] = await db.select(cvMeta).from(cvs).where(eq(cvs.userId, req.userId));
    return reply.code(201).send(row);
  });

  // R36 + R37: what to keep, and in which order, for one job offer. Reads only: nothing is written, the offer text is not kept.
  app.post("/cv/tailor", async (req) => {
    const offer = tailorBody.parse(req.body);
    const entries = await db.select().from(cvEntries).where(eq(cvEntries.userId, req.userId)).orderBy(asc(cvEntries.position));
    const [profile] = await db.select({ jobTitle: users.jobTitle }).from(users).where(eq(users.id, req.userId));
    const offerForAi = { title: [...(offer.titles ?? []), offer.title].filter(Boolean).join(" | "), text: offer.text };
    // R41: the AI scores each entry when it can; whatever goes wrong, the keyword proposal is the answer (R44).
    let aiScores: Awaited<ReturnType<typeof scoreEntries>> | undefined;
    let aiNote: AiReason | undefined;
    if (entries.length) {
      try {
        aiScores = await useAi(db, ai, req.userId, aiLimit, (c) => scoreEntries(c.complete, entries, offerForAi));
      } catch (e) {
        if (!(e instanceof AiRefusal)) throw e;
        aiNote = e.reason;
      }
    }
    return { ...tailor(entries, offer, aiScores), profileJobTitle: profile.jobTitle, source: aiScores ? "ai" : "keywords", ...(aiNote ? { aiNote } : {}) };
  });

  // R42: a "Profil" text written by the AI from the CV facts only; the user edits it before it is used.
  app.post("/cv/tailor/summary", async (req) => {
    const { title, text, entryIds } = summaryBody.parse(req.body);
    if (new Set(entryIds).size !== entryIds.length) throw httpError(400, "duplicate ids");
    const rows = entryIds.length ? await db.select().from(cvEntries).where(and(eq(cvEntries.userId, req.userId), inArray(cvEntries.id, entryIds))) : [];
    if (rows.length !== entryIds.length) throw httpError(404, "unknown entry");
    const [profile] = await db.select({ summary: users.summary }).from(users).where(eq(users.id, req.userId));
    const facts = { summary: profile.summary, entries: rows };
    const summary = await useAi(db, ai, req.userId, aiLimit, (c) => writeSummary(c.complete, { title, text }, facts));
    const allowed = [profile.summary, ...rows.flatMap((r) => [r.title, r.organization, r.description]), title, text].filter(Boolean).join(" ");
    return { summary, warnings: summaryWarnings(summary, allowed) };
  });

  // R47: proposals from the whole text of the stored CV, read by the AI. Never automatic: the user asks for it.
  app.post("/cv/analyze-ai", async (req, reply) => {
    const [cv] = await db.select({ data: cvs.data }).from(cvs).where(eq(cvs.userId, req.userId));
    if (!cv) return reply.code(404).send({ error: "not_found" });
    const text = await pdfToText(cv.data, "content").catch((e) => { if (e instanceof InvalidPdfError) throw httpError(400, "invalid pdf"); throw e; });
    // A CV with no readable text (a scan): nothing to analyse, so no call is made and none is counted (R47).
    if (text.trim().length < 50) return { suggestions: { profile: {}, experiences: [], educations: [], projects: [], skills: [], languages: [], interests: [] }, source: "none" };
    const suggestions = await useAi(db, ai, req.userId, aiLimit, (c) => analyzeCv(c.complete, text));
    return { suggestions, source: "ai" };
  });

  // R38: the PDF of the selection the user validated.
  app.post("/cv/tailored", async (req, reply) => {
    const selection = selectionBody.parse(req.body);
    const cv = await buildTailoredCv(db, req.userId, selection, render);
    return cv ? attachment(reply, cv.filename, cv.pdf) : reply.code(400).send({ error: "profile_incomplete" });
  });

  // R16: ordered experiences and educations
  const nextPosition = async (tx: Pick<Db, "select">, userId: string, kind: string) => {
    const [r] = await tx
      .select({ next: sql<number>`coalesce(max(${cvEntries.position}), -1) + 1`.mapWith(Number) })
      .from(cvEntries)
      .where(and(eq(cvEntries.userId, userId), eq(cvEntries.kind, kind)));
    return r.next;
  };

  app.get("/entries", async (req) =>
    db.select().from(cvEntries).where(eq(cvEntries.userId, req.userId)).orderBy(asc(cvEntries.kind), asc(cvEntries.position)));

  app.post("/entries", async (req, reply) => {
    const body = createBody.parse(req.body);
    const [row] = await db.insert(cvEntries).values({ ...body, userId: req.userId, position: await nextPosition(db, req.userId, body.kind) }).returning();
    return reply.code(201).send(row);
  });

  // Validated proposals from an imported CV (R18): all saved together or none.
  // With `replace`, the user's existing entries of the kinds being imported are removed first (no duplicates).
  app.post("/entries/import", async (req, reply) => {
    const { entries, replace } = importBody.parse(req.body);
    const created = await db.transaction(async (tx) => {
      if (replace) {
        await tx.delete(cvEntries).where(and(eq(cvEntries.userId, req.userId), inArray(cvEntries.kind, [...new Set(entries.map((e) => e.kind))])));
      }
      const next = new Map<string, number>();
      const rows = [];
      for (const e of entries) {
        if (!next.has(e.kind)) next.set(e.kind, await nextPosition(tx, req.userId, e.kind));
        const position = next.get(e.kind)!;
        next.set(e.kind, position + 1);
        rows.push({ ...e, userId: req.userId, position });
      }
      return tx.insert(cvEntries).values(rows).returning();
    });
    return reply.code(201).send(created);
  });

  app.put("/entries/order", async (req, reply) => {
    const { kind, ids } = orderBody.parse(req.body);
    await db.transaction(async (tx) => {
      const mine = await tx.select({ id: cvEntries.id }).from(cvEntries).where(and(eq(cvEntries.userId, req.userId), eq(cvEntries.kind, kind)));
      const same = new Set(ids).size === ids.length && ids.length === mine.length && mine.every((m) => ids.includes(m.id));
      if (!same) throw Object.assign(new Error("invalid order"), { statusCode: 400 });
      for (const [position, id] of ids.entries()) {
        await tx.update(cvEntries).set({ position }).where(and(eq(cvEntries.id, id), eq(cvEntries.userId, req.userId)));
      }
    });
    return reply.code(204).send();
  });

  app.put("/entries/:id", async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = entryBody.parse(req.body);
    const [row] = await db.update(cvEntries).set(body).where(and(eq(cvEntries.id, id), eq(cvEntries.userId, req.userId))).returning();
    return row ?? reply.code(404).send({ error: "not_found" });
  });

  app.delete("/entries/:id", async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const rows = await db.delete(cvEntries).where(and(eq(cvEntries.id, id), eq(cvEntries.userId, req.userId))).returning({ id: cvEntries.id });
    return rows.length ? reply.code(204).send() : reply.code(404).send({ error: "not_found" });
  });
};
