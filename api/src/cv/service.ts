// Builds CV PDFs for a user: the full CV (R19) or one made from a validated selection (R38, R40).
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { cvEntries, users } from "../db/schema.js";
import { generateCv, type CvEntry, type CvProfile } from "./generate.js";

export type RenderCv = (profile: CvProfile, entries: CvEntry[]) => Promise<Buffer>;
export interface Selection { entryIds: string[]; jobTitle?: string | null; summary?: string | null }
export interface BuiltCv { pdf: Buffer; filename: string }

export const httpError = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });

async function loadProfile(db: Db, userId: string): Promise<CvProfile> {
  const [profile] = await db
    .select({
      firstName: users.firstName, lastName: users.lastName, email: users.email, phone: users.phone, city: users.city,
      jobTitle: users.jobTitle, linkedinUrl: users.linkedinUrl, websiteUrl: users.websiteUrl, summary: users.summary,
    })
    .from(users)
    .where(eq(users.id, userId));
  return profile;
}

function filenameFor(profile: CvProfile, suffix = "") {
  const slug = [profile.firstName, profile.lastName].filter(Boolean).join("-").toLowerCase().normalize("NFD").replace(/[^a-z0-9-]+/g, "");
  return `cv-${slug || "applyfox"}${suffix}.pdf`;
}

/** R19: the whole CV. Null when the profile has no first or last name. */
export async function buildFullCv(db: Db, userId: string, render: RenderCv = generateCv): Promise<BuiltCv | null> {
  const profile = await loadProfile(db, userId);
  if (!profile.firstName && !profile.lastName) return null;
  const entries = await db.select().from(cvEntries).where(eq(cvEntries.userId, userId)).orderBy(asc(cvEntries.position));
  return { pdf: await render(profile, entries), filename: filenameFor(profile) };
}

/**
 * R38/R40: a CV made of exactly the chosen entries, in the chosen order, with the chosen title.
 * An id that is repeated gives 400; an id that is not the user's gives 404 and nothing is generated (R8).
 */
export async function buildTailoredCv(db: Db, userId: string, selection: Selection, render: RenderCv = generateCv): Promise<BuiltCv | null> {
  const ids = selection.entryIds;
  if (new Set(ids).size !== ids.length) throw httpError(400, "duplicate ids");
  const rows = ids.length ? await db.select().from(cvEntries).where(and(eq(cvEntries.userId, userId), inArray(cvEntries.id, ids))) : [];
  if (rows.length !== ids.length) throw httpError(404, "unknown entry");
  const profile = await loadProfile(db, userId);
  if (!profile.firstName && !profile.lastName) return null;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const title = selection.jobTitle?.trim();
  return {
    // The title and the summary chosen for this offer replace the profile ones on this CV only (R37, R42).
    pdf: await render({ ...profile, jobTitle: title || profile.jobTitle, summary: selection.summary?.trim() || profile.summary }, ids.map((id) => byId.get(id)!)),
    filename: filenameFor(profile, "-adapte"),
  };
}
