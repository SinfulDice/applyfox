// R18: rule-based extraction from the plain text of a CV. Pure functions: no I/O, no AI.
// The result is only a *proposal*: the user reviews it before anything is saved.

export interface Suggestion {
  profile: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    linkedinUrl?: string;
    websiteUrl?: string;
  };
  experiences: EntrySuggestion[];
  educations: EntrySuggestion[];
}
export interface EntrySuggestion {
  title: string;
  organization: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
}

const MAX_ENTRIES = 30;
const MAX_TEXT = 200_000;

/** Lowercase, no accents, no decoration: used to compare headings. */
const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();

// ---------- contact details ----------

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
// French numbers (06 12 34 56 78, +33 6 12 34 56 78, 06.12.34.56.78) or international (+<country> ...).
const PHONE_FR = /(?<![\d])(?:\+33|0033|0)[\s.-]?\(?0?\)?[1-9](?:[\s.-]?\d{2}){4}(?![\d])/;
const PHONE_INTL = /(?<![\w])\+\d{1,3}(?:[\s.-]?\(?\d{1,4}\)?){2,5}(?![\d])/;
const LINKEDIN = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(?:in|pub)\/[\w%.\-]+/i;
const GITHUB = /(?:https?:\/\/)?(?:www\.)?github\.com\/[\w-]+/i;

const withScheme = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`).replace(/[.,;]+$/, "");
const digits = (s: string) => s.replace(/\D/g, "").length;

function findPhone(text: string): string | undefined {
  for (const re of [PHONE_FR, PHONE_INTL]) {
    const m = re.exec(text);
    if (m && digits(m[0]) >= 9 && digits(m[0]) <= 15) return m[0].replace(/\s+/g, " ").trim();
  }
  return undefined;
}

// ---------- name ----------

const JOB_WORDS =
  /d[eé]veloppeu|developer|ing[eé]nieur|engineer|[eé]tudiant|student|stagiaire|alternan|data|manager|designer|consultant|chef|analyste|analyst|full ?stack|front|back|curriculum|\bcv\b|resume|cherche|recherche|poste|profil/i;
const NAME_WORD = /^(?:\p{Lu}[\p{L}'’.-]*|(?:de|du|des|la|le|van|von|der|di|da|el|al|ben)$)/u;
const NAME_LINE = /^[\p{L}][\p{L}'’.-]*(?: [\p{L}][\p{L}'’.-]*){1,4}$/u;
const titleCase = (w: string) => w.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (_, p: string, c: string) => p + c.toUpperCase());

function findName(lines: string[]): { firstName: string; lastName: string } | undefined {
  for (const line of lines.slice(0, 8)) {
    if (!NAME_LINE.test(line) || JOB_WORDS.test(line) || sectionOf(line)) continue;
    const words = line.split(" ");
    if (!words.every((w) => NAME_WORD.test(w))) continue;
    const isCaps = (w: string) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase();
    // "DUPONT Jean" / "Jean DUPONT": the capitalised words are the last name.
    const caps = words.filter(isCaps);
    if (caps.length > 0 && caps.length < words.length) {
      return { firstName: words.filter((w) => !isCaps(w)).join(" "), lastName: caps.map(titleCase).join(" ") };
    }
    // "PIERRE-ANTOINE SUT" (all capitals): first word = first name; capitals are shown as "Pierre-Antoine", "Sut".
    const fix = (w: string) => (isCaps(w) ? titleCase(w) : w);
    return { firstName: fix(words[0]), lastName: words.slice(1).map(fix).join(" ") };
  }
  return undefined;
}

// ---------- sections ----------

type SectionKind = "experience" | "education" | "other";
const HEADINGS: Record<SectionKind, string[]> = {
  experience: [
    "experience", "experiences", "experience professionnelle", "experiences professionnelles", "parcours professionnel",
    "work experience", "professional experience", "employment", "employment history", "work history", "stages",
    "stages et experiences", "experience pratique",
  ],
  education: [
    "formation", "formations", "formation et diplomes", "education", "etudes", "parcours scolaire", "parcours academique",
    "diplomes", "cursus", "scolarite", "education and training", "academic background",
  ],
  other: [
    "competences", "competences techniques", "skills", "technical skills", "langues", "languages", "centres d'interet",
    "centres d interet", "interets", "interests", "loisirs", "hobbies", "projets", "projects", "projets personnels", "profil",
    "profile", "resume", "summary", "certifications", "contact", "contacts", "references", "a propos", "about", "about me",
    "informations", "informations personnelles", "benevolat", "vie associative", "atouts", "outils", "logiciels", "qualites",
  ],
};

function sectionOf(line: string): SectionKind | null {
  if (line.length > 40) return null;
  const n = norm(line);
  if (!n) return null;
  for (const kind of ["experience", "education", "other"] as const) if (HEADINGS[kind].includes(n)) return kind;
  return null;
}

// ---------- dates ----------

const MONTH =
  "janvier|janv|f[eé]vrier|f[eé]vr|f[eé]v|mars|avril|avr|mai|juin|juillet|juil|ao[uû]t|septembre|sept|sep|octobre|oct|novembre|nov|d[eé]cembre|d[eé]c|" +
  "january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|october|november|december|dec";
const YEAR = "(?<!\\d)(?:19|20)\\d{2}(?!\\d)";
const DATE = `(?:(?<!\\p{L})(?:${MONTH})\\.?\\s+)?${YEAR}|(?<!\\d)(?:0?[1-9]|1[0-2])\\s*[/.]\\s*(?:19|20)\\d{2}(?!\\d)`;
const PRESENT = "pr[eé]sent|present|actuel(?:le)?|aujourd[’']hui|ce jour|en cours|current|now|ongoing";
const SEP = "(?:\\s*(?:-|‑|–|—|−|→)\\s*|\\s+(?:à|au|to|until)\\s+)";
const UNITS = "mois|semaines?|sem|ans?|jours?|months?|weeks?|years?";
// "Depuis septembre 2026 (en cours)" and "2026, 3 mois" are common ways to write a period.
const RANGE = new RegExp(`(${DATE})${SEP}(${DATE}|${PRESENT})|(?:depuis|since|from)\\s+(${DATE})(?:\\s*\\((${PRESENT})\\))?`, "iu");
const SINGLE = new RegExp(`((?:${DATE})(?:\\s*,\\s*\\d+\\s*(?:${UNITS})\\b)?)`, "iu");

interface DateLine { start: string; end: string | null; rest: string; note: string | null }

/**
 * A "date line" carries a date at its start or end and little else (a title, a company).
 * Sentences that merely mention a year ("Migration en 2021 vers ...") are not date lines.
 */
function parseDateLine(line: string): DateLine | null {
  const strip = (s: string) => s.replace(/^[\s|()·•,:;–—-]+|[\s|()·•,:;–—-]+$/g, "");
  const range = RANGE.exec(line);
  const m = range ?? SINGLE.exec(line);
  if (!m) return null;
  const before = line.slice(0, m.index);
  const after = line.slice(m.index + m[0].length);
  const atStart = strip(before) === "";
  // A lone year at the end of a sentence ("... en 2021") is prose, not a date line.
  // A remark in brackets may follow the date: "2024 – 2027 (entrée en 3e année)".
  const remark = /^\s*\(([^)]*)\)\s*$/.exec(after)?.[1].trim() || null;
  const atEnd = (strip(after) === "" || remark !== null) && (!!range || /[|(,:–—-]\s*$/.test(before));
  if (!atStart && !atEnd) return null;
  const rest = strip(atStart ? after : before);
  if (rest.length > 100) return null;
  const note = atEnd && !atStart ? remark : null;
  if (range) {
    if (range[3]) return { start: range[3].trim(), end: range[4]?.trim() ?? null, rest, note };
    return { start: range[1].trim(), end: range[2].trim(), rest, note };
  }
  return { start: m[1].trim(), end: null, rest, note };
}

// ---------- entries ----------

const BULLET = /^[-•·▪*–—►➢▶◦○●]\s*/u;
const isBullet = (l: string) => BULLET.test(l);

interface Draft { header: string[]; start: string | null; end: string | null; desc: string[]; notes: string[]; dateFirst: boolean }

function split(header: string[]): { title: string; organization: string | null } {
  if (header.length >= 2) return { title: header[0], organization: header.slice(1).join(" — ") || null };
  const line = header[0] ?? "";
  for (const sep of [" | ", " — ", " – ", " - ", " @ ", " chez ", " at ", ", "]) {
    const i = line.indexOf(sep);
    if (i > 0 && i < line.length - sep.length) return { title: line.slice(0, i).trim(), organization: line.slice(i + sep.length).trim() };
  }
  return { title: line, organization: null };
}

function parseEntries(lines: string[], kind: "experience" | "education"): EntrySuggestion[] {
  const drafts: Draft[] = [];
  let cur = null as Draft | null;
  let closed = true; // true after a blank line: the next text line starts a new entry
  // pdftotext often drops blank lines, so entries are also separated by their date line. The CV is either
  // "title then date" (before) or "date then title" (after); the first entry tells which one it is.
  let layout: "before" | "after" | null = null;
  let beforeHeaderSize = 1;
  const start = (): Draft => {
    cur = { header: [], start: null, end: null, desc: [], notes: [], dateFirst: false };
    drafts.push(cur);
    return cur;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { closed = cur !== null; continue; }
    const date = parseDateLine(line);
    if (date) {
      // "Title / Company" then the date line: the date belongs to that entry.
      // "Title" on one line, "Type — Company | date" on the next: the date line completes the title line.
      const attach =
        cur && !closed && cur.start === null && cur.desc.length === 0 && cur.header.length > 0 &&
        (date.rest === "" || (cur.header.length === 1 && split(cur.header).organization === null));
      if (attach) {
        if (date.rest) cur!.header.push(date.rest);
        if (layout === null) { layout = "before"; beforeHeaderSize = cur!.header.length; }
      } else {
        const prev = cur;
        start();
        const taken: string[] = [];
        if (layout === "before" && prev) {
          // The title of this entry was read as the end of the previous entry's description.
          while (taken.length < beforeHeaderSize - (date.rest ? 1 : 0) && prev.desc.length) {
            const last = prev.desc[prev.desc.length - 1];
            if (isBullet(last) || last.length > 80 || /[.;:!?]$/.test(last)) break;
            taken.unshift(prev.desc.pop()!);
          }
        }
        cur!.header.push(...taken);
        if (date.rest) cur!.header.push(date.rest);
        if (date.rest === "" && layout === null) layout = "after";
        cur!.dateFirst = date.rest === "" && taken.length === 0;
      }
      cur!.start = date.start;
      cur!.end = date.end;
      if (date.note) cur!.notes.push(date.note);
      closed = false;
      continue;
    }
    // Education without dates is usually one self-contained line each ("Master X, Université Y").
    const selfContained =
      kind === "education" && cur && cur.start === null && cur.desc.length === 0 && cur.header.length === 1 &&
      !isBullet(line) && split(cur.header).organization !== null;
    if (!cur || closed || selfContained) { start(); closed = false; }
    const entry = cur!;
    const headerOpen =
      entry.desc.length === 0 && !isBullet(line) && line.length <= 120 &&
      (entry.start === null || entry.dateFirst) &&
      (entry.header.length === 0 || (entry.header.length === 1 && split(entry.header).organization === null));
    if (headerOpen) entry.header.push(line);
    else entry.desc.push(isBullet(line) ? line.replace(BULLET, "- ") : line);
  }

  const out: EntrySuggestion[] = [];
  for (const d of drafts) {
    if (!d.header.length) continue; // a date with no title: nothing to propose
    const { title, organization } = split(d.header.map((h) => h.replace(/\s+/g, " ")));
    if (!title || title.length > 200) continue;
    if (d.start === null && d.desc.length === 0 && drafts.length > 1 && title.length > 100) continue; // stray paragraph
    out.push({
      title,
      organization: organization && organization.length <= 200 ? organization : null,
      startDate: d.start,
      endDate: d.end,
      description: d.notes.length || d.desc.length ? [...d.notes, ...d.desc].join("\n").slice(0, 2000) : null,
    });
    if (out.length >= MAX_ENTRIES) break;
  }
  return out;
}

// ---------- entry point ----------

export function extractFromText(rawText: string): Suggestion {
  const text = rawText.slice(0, MAX_TEXT).replace(/\f/g, "\n").replace(/\r/g, "");
  const lines = text.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim());
  const nonEmpty = lines.filter(Boolean);

  const profile: Suggestion["profile"] = {};
  const name = findName(nonEmpty);
  if (name) Object.assign(profile, name);
  const email = EMAIL.exec(text)?.[0];
  if (email) profile.email = email;
  const phone = findPhone(text);
  if (phone) profile.phone = phone;
  const linkedin = LINKEDIN.exec(text)?.[0];
  if (linkedin) profile.linkedinUrl = withScheme(linkedin);
  const github = GITHUB.exec(text)?.[0];
  if (github) profile.websiteUrl = withScheme(github);

  const sections: Record<"experience" | "education", string[]> = { experience: [], education: [] };
  let current: SectionKind | null = null;
  for (const line of lines) {
    const kind = sectionOf(line);
    if (kind) { current = kind; continue; }
    if (current && current !== "other") sections[current].push(line);
  }
  return {
    profile,
    experiences: parseEntries(sections.experience, "experience"),
    educations: parseEntries(sections.education, "education"),
  };
}
