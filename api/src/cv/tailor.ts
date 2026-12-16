// R35-R37: choose and order what goes in a CV for one job offer. Pure functions, keyword counting, no AI.
type EntryKind = string; // the kind column is plain text, closed by a CHECK in the database

export interface TailorEntry {
  id: string;
  kind: EntryKind;
  title: string;
  organization: string | null;
  description: string | null;
}
export interface TailorItem { id: string; kind: EntryKind; title: string; score: number; matched: string[]; reason?: string; kept: boolean }
/** R41: a score from the AI for an entry id; it replaces the keyword score. */
export type AiScores = Map<string, { score: number; reason: string }>;
export interface TailorProposal { jobTitle: string; lowMatch: boolean; items: TailorItem[] }

export const MAX_PROJECTS = 3;
const MAX_TITLE = 80;
const SHORT_WORDS = new Set(["ia", "ai", "ui", "ux", "go"]);

// Words that say nothing about a candidate: French and English function words, and words found in every job offer.
const STOP = new Set((
  "le la les un une des du de d l et ou en au aux ce ces cet cette son sa ses leur leurs nos notre votre vos vous nous je tu il elle ils elles on qui que quoi dont " +
  "pour par sur sous dans avec sans chez entre vers plus moins tres aussi comme mais donc car si ne pas est sont etre avoir fait faire peut peuvent sera seront afin ainsi alors " +
  "tout tous toute toutes autre autres meme bien cela celui celle ceux votre " +
  "the an and or of to in on at for with by from as is are be this that these those you your we our they their it its will can have has had not but if then than also more most such into over about " +
  "poste mission equipe projet entreprise societe offre profil candidat recherche recherchons rejoindre rejoignez travail travailler experience competence connaissance maitrise capacite " +
  "capable autonomie salaire avantage contrat cdi cdd alternance stage stagiaire annee an mois jour france " +
  // generic in offers, or accidental matches between a French CV and an English offer ("main" = hand, "page" = pages of a report)
  "page main code test team role company join looking opportunity skills strong ability knowledge years year work working end"
).split(" "));

const flat = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** "front-end" / "front end" / "Frontend" are one word; so are back-end and full stack. */
const joinCompounds = (text: string) => text.replace(/\bfront[\s-]?end\b/g, "frontend").replace(/\bback[\s-]?end\b/g, "backend").replace(/\bfull[\s-]?stack\b/g, "fullstack");

/** Distinct meaningful words of a text: lower case, no accents, final "s" ignored, "c#" and "c++" kept, "node.js" -> "node". */
export function wordsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const [token] of joinCompounds(flat(text)).matchAll(/[a-z0-9]+[+#]*/g)) {
    if (/^\d+$/.test(token)) continue;
    const special = /[+#]/.test(token);
    if (!special && token.length < 3 && !SHORT_WORDS.has(token)) continue;
    const stem = !special && token.length > 4 && token.endsWith("s") ? token.slice(0, -1) : token;
    if (STOP.has(token) || STOP.has(stem)) continue;
    out.add(stem);
  }
  return out;
}

const GENDER = /\(?\s*\b[HFX]\s*\/\s*[HFX](?:\s*\/\s*[HFX])?\b\s*\)?/gi;
const SEPARATORS = /\s+[-–—|·•]\s+|\s*\|\s*/;
const STRONG_JOB_WORDS = /\b(?:developer|developpeu[rs]e?|engineer|ingenieu[rs]e?|manager|analyst|analyste|designer|technician|technicien(?:ne)?|consultant(?:e)?|architect(?:e)?|administrat(?:or|eur|rice)|devops|sre|scientist|officer|specialist|specialiste|expert(?:e)?|assistant(?:e)?|responsable|chef|lead|head|director|directeur|directrice|owner|charge(?:e)?|programmeu[rs]e?|programmer|tester|recruiter|accountant|comptable|commercial(?:e)?|researcher|chercheu[rs]e?)\b/g;
const WEAK_JOB_WORDS = /\b(?:stage|stagiaire|intern|internship|alternance|alternant(?:e)?|apprenti(?:e)?|apprenticeship|cdi|cdd|freelance)\b/g;
const jobScore = (text: string) => {
  const t = flat(text);
  return new Set(t.match(STRONG_JOB_WORDS) ?? []).size + 0.5 * new Set(t.match(WEAK_JOB_WORDS) ?? []).size;
};

/**
 * R37: the job title among the candidates of a page (h1, h2, og:title, page title). Each candidate is cut at " - ", " | "...
 * ("Scaleway - Senior Frontend Developer" gives "Scaleway" and "Senior Frontend Developer"); the piece with the most job
 * words wins, the earliest on a tie. With no job word at all, the first candidate cleaned as before.
 */
export function pickTitle(candidates: string[]): string {
  const pieces = candidates.flatMap((c) => c.replace(GENDER, " ").split(SEPARATORS).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean));
  let best = { piece: "", score: 0 };
  for (const piece of pieces) {
    const score = jobScore(piece);
    if (score > best.score) best = { piece, score };
  }
  return best.score > 0 ? best.piece.replace(/[\s,;:–—|-]+$/, "").slice(0, MAX_TITLE).trim() : cleanTitle(candidates[0] ?? "");
}

/** "Alternance Développeur Full Stack H/F - Paris" -> "Alternance Développeur Full Stack" (80 characters at most). */
export function cleanTitle(title: string): string {
  const first = title
    .replace(/\(?\s*\b[HFX]\s*\/\s*[HFX](?:\s*\/\s*[HFX])?\b\s*\)?/gi, " ")
    .split(/\s+[-–—|]\s+/)[0];
  return first.replace(/\s+/g, " ").trim().replace(/[\s,;:–—|-]+$/, "").slice(0, MAX_TITLE).trim();
}

const ORDER: string[] = ["experience", "project", "education", "skill", "language", "interest"];

export function tailor(entries: TailorEntry[], offer: { title: string; text: string; titles?: string[] }, ai?: AiScores): TailorProposal {
  const offerWords = wordsOf(`${offer.title} ${offer.text}`);
  const scored = entries.map((e, index) => {
    const matched = [...wordsOf([e.title, e.organization, e.description].filter(Boolean).join(" "))].filter((w) => offerWords.has(w)).sort();
    const fromAi = ai?.get(e.id);
    return { index, e, matched: fromAi ? [] : matched, score: fromAi ? fromAi.score : matched.length, reason: fromAi?.reason };
  });
  const items: TailorItem[] = [];
  for (const kind of ORDER) {
    let list = scored.filter((x) => x.e.kind === kind);
    // Projects and skills: best score first, ties keep the user's order. Everything else keeps the user's order.
    if (kind === "project" || kind === "skill") list = [...list].sort((a, b) => b.score - a.score || a.index - b.index);
    list.forEach((x, rank) =>
      items.push({ id: x.e.id, kind, title: x.e.title, score: x.score, matched: x.matched, ...(x.reason !== undefined ? { reason: x.reason } : {}), kept: kind !== "project" || rank < MAX_PROJECTS }));
  }
  return { jobTitle: pickTitle([...(offer.titles ?? []), offer.title]), lowMatch: !items.some((i) => i.score >= 2 && i.kind !== "language" && i.kind !== "interest"), items };
}
