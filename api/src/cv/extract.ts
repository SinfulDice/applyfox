// R18: rule-based extraction from the plain text of a CV. Pure functions: no I/O, no AI.
// The result is only a *proposal*: the user reviews it before anything is saved.

export interface Suggestion {
  profile: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    city?: string;
    linkedinUrl?: string;
    websiteUrl?: string;
    summary?: string;
  };
  experiences: EntrySuggestion[];
  educations: EntrySuggestion[];
  projects: EntrySuggestion[];
  skills: EntrySuggestion[];
  languages: EntrySuggestion[];
  interests: EntrySuggestion[];
}
export interface EntrySuggestion {
  title: string;
  organization: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
}

export const MAX_ENTRIES = 30;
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

function findPhone(rawText: string): string | undefined {
  const text = rawText.replace(/\(\s*(\+\d{1,3}|00\d{2})\s*\)/g, "$1"); // "(+33) 6 12 ..." -> "+33 6 12 ..."
  for (const re of [PHONE_FR, PHONE_INTL]) {
    const m = re.exec(text);
    if (m && digits(m[0]) >= 9 && digits(m[0]) <= 15) return m[0].replace(/\s+/g, " ").trim();
  }
  return undefined;
}

// ---------- city ----------

const CITY_LABEL = /^(ville|city|localisation|location|adresse|address|domicile)\s*[:：]\s*(.+)$/i;
const POSTCODE_CITY = /(?<!\d)\d{5}\s+(\p{Lu}[\p{L}'’.-]*(?:[ -]\p{L}[\p{L}'’.-]*){0,3})/u;

/** "Lyon 3e", "Bordeaux (33)", "Paris, France" -> "Lyon", "Bordeaux", "Paris". */
function cleanCity(raw: string): string | undefined {
  const city = raw.split(/[,|·•(]/)[0].replace(/\b\d+(?:e|er|ème|eme)?\b/gi, "").replace(/\s+/g, " ").trim().replace(/[-\s]+$/, "");
  if (!city || city.length > 60 || /[@\d]/.test(city)) return undefined;
  return city === city.toUpperCase() ? titleCase(city) : city;
}

/** R18: "Ville : Bordeaux", "Adresse : 12 rue X, 69003 Lyon" or "33000 Bordeaux" in the first lines (the contact block). */
function findCity(lines: string[]): string | undefined {
  const head = lines.slice(0, 20);
  for (const line of head) {
    const m = CITY_LABEL.exec(line);
    if (!m) continue;
    const value = m[2].trim();
    const postcode = POSTCODE_CITY.exec(value);
    const isAddress = /adresse|address|domicile/i.test(m[1]);
    const city = cleanCity(postcode ? postcode[1] : isAddress ? (value.split(",").at(-1) ?? "") : value);
    if (city) return city;
  }
  for (const line of head.slice(0, 15)) {
    const postcode = POSTCODE_CITY.exec(line);
    const city = postcode && cleanCity(postcode[1]);
    if (city) return city;
  }
  return undefined;
}

// ---------- name ----------

const JOB_WORDS =
  /d[eé]veloppeu|developer|ing[eé]nieur|engineer|[eé]tudiant|student|stagiaire|alternan|data|manager|designer|consultant|chef|analyste|analyst|full ?stack|front|back|curriculum|\bcv\b|resume|cherche|recherche|poste|profil/i;
const NAME_WORD = /^(?:\p{Lu}[\p{L}'’.-]*|(?:de|du|des|la|le|van|von|der|di|da|el|al|ben)$)/u;
const NAME_LINE = /^[\p{L}][\p{L}'’.-]*(?: [\p{L}][\p{L}'’.-]*){1,4}$/u;
const titleCase = (w: string) => w.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (_, p: string, c: string) => p + c.toUpperCase());

const flatLetters = (w: string) => w.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");

/** Name in the first lines; failing that (two-column CV: the sidebar comes first), a line further down whose words are all in the e-mail address. */
function findName(lines: string[], email?: string): { firstName: string; lastName: string } | undefined {
  const near = nameIn(lines.slice(0, 8), email, false) ?? nameOnTwoLines(lines, email);
  if (near || !email) return near;
  return nameIn(lines.slice(8, 40), email, true);
}

// R53: common places that look like a first/last name when they sit alone on a line.
const PLACE_WORDS = new Set(
  ["france", "paris", "lyon", "marseille", "toulouse", "bordeaux", "nantes", "lille", "nice", "rennes", "strasbourg", "montpellier", "grenoble", "pau", "tours", "dijon", "rouen",
    "belgique", "suisse", "canada", "maroc", "tunisie", "espagne", "italie", "allemagne", "europe", "monde", "contact", "profil", "stage", "alternance", "etudiant", "etudiante", "curriculum", "vitae"],
);
const SINGLE_NAME = /^[\p{L}][\p{L}'’-]+$/u;

/** R53: "Camille" then "DURAND" on two lines. On the first two lines of the CV; further down only if both words are in the e-mail address. */
function nameOnTwoLines(lines: string[], email?: string): { firstName: string; lastName: string } | undefined {
  const local = email ? flatLetters(email.split("@")[0]) : "";
  for (let i = 0; i + 1 < Math.min(lines.length, 8); i++) {
    const pair = [lines[i], lines[i + 1]];
    if (!pair.every((w) => SINGLE_NAME.test(w) && NAME_WORD.test(w) && !JOB_WORDS.test(w) && !sectionOf(w) && !PLACE_WORDS.has(flatLetters(w)))) continue;
    const inEmail = !!local && pair.every((w) => local.includes(flatLetters(w)));
    if (i > 0 && !inEmail) continue;
    const found = nameIn([pair.join(" ")], email, false);
    if (found) return found;
  }
  return undefined;
}

function nameIn(lines: string[], email: string | undefined, mustMatchEmail: boolean): { firstName: string; lastName: string } | undefined {
  for (const line of lines) {
    if (!NAME_LINE.test(line) || JOB_WORDS.test(line) || sectionOf(line)) continue;
    const words = line.split(" ");
    if (!words.every((w) => NAME_WORD.test(w))) continue;
    if (mustMatchEmail && !words.every((w) => flatLetters(email!.split("@")[0]).includes(flatLetters(w)))) continue;
    const isCaps = (w: string) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase();
    // "DUPONT Jean" / "Jean DUPONT": the capitalised words are the last name.
    const caps = words.filter(isCaps);
    if (caps.length > 0 && caps.length < words.length) {
      return { firstName: words.filter((w) => !isCaps(w)).join(" "), lastName: caps.map(titleCase).join(" ") };
    }
    // "PIERRE-ANTOINE SUT" (all capitals): first word = first name; capitals are shown as "Pierre-Antoine", "Sut".
    const fix = (w: string) => (isCaps(w) ? titleCase(w) : w);
    // "WOERTHER ANTONIN": which one is the first name? The address "antonin.woerther@..." tells.
    if (words.length === 2 && email) {
      const flat = (w: string) => w.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
      const local = flat(email.split("@")[0]);
      if (local.startsWith(flat(words[1])) && !local.startsWith(flat(words[0]))) return { firstName: fix(words[1]), lastName: fix(words[0]) };
    }
    return { firstName: fix(words[0]), lastName: words.slice(1).map(fix).join(" ") };
  }
  return undefined;
}

/** A web address broken by the PDF at a hyphen or a dot ("…/in/antonin-" / "woerther/") is put back together. */
function joinUrlLines(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    while (/^\S+$/.test(line) && /(?:https?:\/\/|www\.|linkedin\.com|github\.com)/i.test(line) && /[-.]$/.test(line) && i + 1 < lines.length && /^\S+$/.test(lines[i + 1])) {
      line += lines[++i];
    }
    out.push(line);
  }
  return out;
}

// ---------- sections ----------

type SectionKind = "experience" | "education" | "project" | "skill" | "language" | "interest" | "summary" | "other";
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
  project: ["projets", "projects", "projets personnels", "personal projects", "projets academiques", "realisations", "projets et realisations"],
  skill: ["competences", "competences techniques", "skills", "technical skills", "competences cles", "key skills", "technologies"],
  language: ["langues", "languages", "langues parlees", "competences linguistiques"],
  interest: ["centres d'interet", "centres d'interets", "centres d interet", "centres d interets", "centre d'interet", "interets", "interests", "loisirs", "hobbies", "passions"],
  summary: ["profil", "profile", "summary", "professional summary", "a propos", "about", "about me", "a propos de moi", "presentation", "objectif", "objective"],
  other: [
    "resume", "certifications", "contact", "contacts", "coordonnees", "references", "informations", "informations personnelles",
    "honors awards", "honors and awards", "awards", "awards and honors", "honors", "writing", "presentations", "talks", "open source", "extracurricular activities",
    "extracurricular", "activities", "publications", "volunteer", "volunteering", "distinctions", "prix", "conferences",
    "benevolat", "vie associative", "atouts", "outils", "logiciels", "qualites", "savoir etre", "soft skills", "permis",
  ],
};
const HEADING_SUFFIX = /^(professionnelles?|techniques?|personnelles?|cl[eé]s|principales?)$/i;
const SKILL_CATEGORIES = new Set(["outils", "logiciels", "atouts", "qualites"]);
const SECTION_KINDS = Object.keys(HEADINGS) as SectionKind[];

// Headings written in capitals may carry extra words: "PROJETS TECHNIQUES", "CENTRES D'INTERETS", "ACTIONS DE BENEVOLAT".
const HEADING_PREFIXES: Record<SectionKind, string[]> = {
  experience: ["experience", "experiences", "parcours professionnel", "stages", "emplois"],
  education: ["formation", "formations", "etudes", "diplomes", "parcours scolaire", "parcours academique", "cursus"],
  project: ["projets", "projet", "realisations"],
  skill: ["competences", "skills", "technologies"],
  language: ["langues", "languages"],
  interest: ["centres d'interet", "centres d interet", "centre d'interet", "interets", "loisirs", "hobbies", "passions"],
  summary: ["profil", "objectif", "objectifs", "a propos", "presentation"],
  other: ["vie associative", "engagements", "certifications", "references", "contact", "coordonnees", "savoir etre", "soft skills", "qualites", "permis", "informations"],
};
const isCapitals = (line: string, maxWords = 6) => line === line.toUpperCase() && line !== line.toLowerCase() && !/\d/.test(line) && line.split(/\s+/).length <= maxWords;
/** A title written in capitals (longer than a heading may be): "BTS SNIR – SYSTEME INFORMATIQUE NUMERIQUE ET RESEAUX". */
const isCapsTitle = (line: string) => isCapitals(line, 12) && line.length >= 4 && !/[,;:/]|\.$/.test(line) && !isBullet(line);

// R53: a qualifier in front ("RELATED EXPERIENCE", "ENGINEERING EXPERIENCE", "LANGUAGE SKILLS"). "language" comes before "skill".
const HEADING_SUFFIXES: [SectionKind, string[]][] = [
  ["language", ["language skills", "languages", "langues"]],
  ["experience", ["experience", "experiences"]],
  ["education", ["education", "formation", "formations"]],
  ["project", ["projects", "projets"]],
  ["skill", ["skills", "competences"]],
];

function sectionOf(line: string): SectionKind | null {
  if (line.length > 45) return null;
  const n = norm(line);
  if (!n) return null;
  if (line.length <= 40) for (const kind of SECTION_KINDS) if (HEADINGS[kind].includes(n)) return kind;
  if (isCapitals(line)) {
    for (const kind of SECTION_KINDS) {
      if (HEADING_PREFIXES[kind].some((p) => n === p || n.startsWith(`${p} `) || n.startsWith(`${p}'`))) return kind;
    }
    if (isCapitals(line, 4)) for (const [kind, ends] of HEADING_SUFFIXES) if (ends.some((e) => ` ${n}`.endsWith(` ${e}`))) return kind;
  }
  return null;
}

const flatKey = (s: string) => norm(s).replace(/[ ']/g, "");
/** R53: "C O N TA C T" (letters spaced out, fully or partly) gives "CONTACT"; anything else gives null. */
function spacedHeading(line: string): string | null {
  const t = line.split(" ");
  if (t.length < 4 || line.length > 70 || !t.every((w) => /^[A-ZÀ-Ý]{1,2}$/.test(w))) return null;
  return t.filter((w) => w.length === 1).length * 2 >= t.length ? t.join("") : null;
}
/** The section a letter-spaced heading opens. An unknown one still opens "other": it ends the previous section. */
function spacedSection(letters: string): SectionKind {
  const flat = flatKey(letters);
  for (const kind of SECTION_KINDS) if (HEADINGS[kind].some((h) => flatKey(h) === flat)) return kind;
  for (const kind of SECTION_KINDS) if (HEADING_PREFIXES[kind].some((p) => flat.startsWith(flatKey(p)))) return kind;
  return "other";
}

// ---------- dates ----------

const MONTH =
  "janvier|janv|f[eé]vrier|f[eé]vr|f[eé]v|mars|avril|avr|mai|juin|juillet|juil|ao[uû]t|septembre|sept|sep|octobre|oct|novembre|nov|d[eé]cembre|d[eé]c|" +
  "[eé]t[eé]|automne|hiver|printemps|summer|autumn|fall|winter|spring|january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|october|november|december|dec";
const YEAR = "(?<!\\d)(?:19|20)\\d{2}(?!\\d)";
const DATE = `(?:(?<!\\p{L})(?:l['’]?\\s*)?(?:${MONTH})\\.?\\s+)?${YEAR}|(?<![\\w])['’]\\d{2}(?!\\d)|(?<!\\d)(?:0?[1-9]|1[0-2])\\s*[/.]\\s*(?:19|20)\\d{2}(?!\\d)`;
const PRESENT = "pr[eé]sent|present|actuel(?:le)?|aujourd[’']hui|ce jour|en cours|current|now|ongoing";
const SEP = "(?:\\s*(?:-|‑|–|—|−|→|/)\\s*|\\s+(?:à|au|to|until)\\s+)";
const UNITS = "mois|semaines?|sem|ans?|jours?|months?|weeks?|years?";
// "Depuis septembre 2026 (en cours)" and "2026, 3 mois" are common ways to write a period.
const RANGE = new RegExp(`(${DATE})${SEP}(${DATE}|${PRESENT})|(?:depuis|since|from)\\s+(${DATE})(?:\\s*\\((${PRESENT})\\))?`, "iu");
const SINGLE = new RegExp(`((?:${DATE})(?:\\s*,\\s*\\d+\\s*(?:${UNITS})\\b)?)`, "iu");

interface DateLine { start: string | null; end: string | null; rest: string; note: string | null }

/**
 * A "date line" carries a date at its start or end and little else (a title, a company).
 * Sentences that merely mention a year ("Migration en 2021 vers ...") are not date lines.
 */
function parseDateLine(line: string): DateLine | null {
  const strip = (s: string) => {
    const t = s.replace(/^[\s|()·•,:;–—-]+|[\s|()·•,:;–—-]+$/g, "");
    // "Acme Bourran (47320)": stripping the end must not leave the bracket open.
    const open = (t.match(/\(/g) ?? []).length - (t.match(/\)/g) ?? []).length;
    return open > 0 ? t + ")".repeat(open) : t;
  };
  const range = RANGE.exec(line);
  const m = range ?? SINGLE.exec(line);
  if (!m) return null;
  const before = line.slice(0, m.index);
  const after = line.slice(m.index + m[0].length);
  const atStart = strip(before) === "" || /^(?:promo(?:tion)?|class of|obtenue? en|dipl[oô]m[eé]e? en)$/i.test(strip(before));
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

/** A bullet wrapped over several lines by the PDF ("... entraîné en" / "Python ...") is one bullet. */
function mergeWrapped(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const last = out[out.length - 1];
    if (last !== undefined && last.startsWith("- ") && !line.startsWith("- ")) {
      out[out.length - 1] = /[a-zà-ÿ]-$/i.test(last) ? last + line : `${last} ${line}`; // "contre-" + "mesures" = "contre-mesures"
    } else out.push(line);
  }
  return out;
}

const BULLET = /^[-•·▪*–—►➢▶◦○●]\s*/u;
const isBullet = (l: string) => BULLET.test(l);

/**
 * A date line, or a "Type | Company | detail" line without a date (project lines: "Projet d'école | 1 semaine").
 * Both complete the title written on the line before.
 */
function parseMeta(line: string): DateLine | null {
  const date = parseDateLine(line);
  if (date) return date;
  if (BULLET.test(line) || line.length > 160 || !line.includes(" | ")) return null;
  let start: string | null = null;
  let end: string | null = null;
  const kept: string[] = [];
  const notes: string[] = [];
  for (const part of line.split("|").map((p) => p.trim()).filter(Boolean)) {
    const d: DateLine | null = start === null ? parseDateLine(part) : null;
    if (d && d.rest === "") { start = d.start; end = d.end; continue; }
    if (/^(d[eé]mo|lien|url|site|code)\b/i.test(part)) { notes.push(part); continue; }
    kept.push(part);
  }
  return { start, end, rest: kept.join(" | "), note: notes.length ? notes.join(" ") : null };
}

interface Draft { capsTitle: boolean; header: string[]; start: string | null; end: string | null; desc: string[]; notes: string[]; dateFirst: boolean }

function split(header: string[]): { title: string; organization: string | null } {
  if (header.length >= 2) return { title: header[0], organization: header.slice(1).join(" — ") || null };
  const line = header[0] ?? "";
  for (const sep of [" | ", " — ", " – ", " - ", " @ ", " chez ", " at ", ", "]) {
    const i = line.indexOf(sep);
    if (i > 0 && i < line.length - sep.length) return { title: line.slice(0, i).trim(), organization: line.slice(i + sep.length).trim() };
  }
  return { title: line, organization: null };
}

const TRAILING_CONNECTOR = /\s(?:et|de|du|des|d'|l'|en|la|le|les|and|or|of|the|à|au|aux|pour|par|sur)$/i;
/** "SYSTEME INFORMATIQUE NUMERIQUE ET" / "RESEAUX": a line ending with a connector continues on the next one. */
function joinWrapped(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    while (line && TRAILING_CONNECTOR.test(line) && i + 1 < lines.length && lines[i + 1].trim() && !isBullet(lines[i + 1].trim()) && !parseMeta(lines[i + 1].trim())) {
      line = `${line} ${lines[i + 1].trim()}`;
      i++;
    }
    out.push(line);
  }
  return out;
}

function parseEntries(rawLines: string[], kind: "experience" | "education" | "project"): EntrySuggestion[] {
  const lines = joinWrapped(rawLines);
  const drafts: Draft[] = [];
  let cur = null as Draft | null;
  let closed = true; // true after a blank line: the next text line starts a new entry
  // pdftotext often drops blank lines, so entries are also separated by their date line. The CV is either
  // "title then date" (before) or "date then title" (after); the first entry tells which one it is.
  let layout: "before" | "after" | null = null;
  let beforeHeaderSize = 1;
  let companyFirstLayout = false; // R53: "Company, City" then "Position  dates" (the company line follows the previous entry's bullets)
  const start = (): Draft => {
    cur = { capsTitle: false, header: [], start: null, end: null, desc: [], notes: [], dateFirst: false };
    drafts.push(cur);
    return cur;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { closed = cur !== null; continue; }
    const date = parseMeta(line);
    if (date) {
      // "Title / Company" then the date line: the date belongs to that entry.
      // "Title" on one line, "Type — Company | date" on the next: the date line completes the title line.
      const attach =
        cur && !closed && cur.start === null && cur.desc.length === 0 && cur.header.length > 0 &&
        (date.rest === "" || (cur.header.length === 1 && split(cur.header).organization === null));
      // R53: "Company City, Country" on one line, "Position  Sep. 2023 - Mar. 2024" on the next (Awesome-CV and many English CVs).
      const companyFirst =
        !attach && kind !== "education" && !!date.rest && !!cur && !closed && cur.start === null && cur.desc.length === 0 && cur.header.length === 1 &&
        !isBullet(cur.header[0]) && cur.header[0].length <= 80;
      if (companyFirst) {
        cur!.header.unshift(date.rest);
        layout ??= "after";
        companyFirstLayout = true;
      } else if (attach) {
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
        if (companyFirstLayout && date.rest && prev && prev.desc.length) {
          const last = prev.desc[prev.desc.length - 1];
          if (!isBullet(last) && last.length <= 80 && !/[.;:!?]$/.test(last)) {
            cur!.header.push(date.rest, prev.desc.pop()!);
            cur!.start = date.start; cur!.end = date.end;
            if (date.note) cur!.notes.push(date.note);
            closed = false;
            continue;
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
    // A title written in capitals ("MALBENIA", "DEVELOPEUR JEUX VIDEO") opens a new entry once the previous one has content.
    const capsTitle =
      isCapsTitle(line) &&
      !!cur && (cur.desc.length > 0 || cur.header.length >= 2 || (cur.header.length === 1 && cur.start !== null));
    // Education without dates is usually one self-contained line each ("Master X, Université Y").
    const selfContained =
      kind === "education" && cur && cur.start === null && cur.desc.length === 0 && !isBullet(line) &&
      ((cur.header.length === 1 && split(cur.header).organization !== null) || cur.header.length === 2);
    const startsNew = !cur || closed || (selfContained && !cur.capsTitle) || capsTitle;
    if (startsNew) { start(); closed = false; cur!.capsTitle = isCapsTitle(line); }
    const entry = cur!;
    // Under a capitals title the next line is the structure only for an education ("Lycée X / Ville"); elsewhere it is the description.
    const secondLineOk = entry.capsTitle
      ? kind === "education" || /\(.*\b(?:19|20)\d{2}\b.*\)\s*$/.test(line) // "AuBoulot, Mission d'intérim (Octobre 2025)"
      : split(entry.header).organization === null;
    const headerOpen =
      entry.desc.length === 0 && !isBullet(line) && line.length <= 120 &&
      (entry.start === null || entry.dateFirst) &&
      (entry.header.length === 0 || (entry.header.length === 1 && secondLineOk));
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
      organization: organization && organization.length <= 200 ? organization.replace(/ \| /g, " · ") : null,
      startDate: d.start,
      endDate: d.end,
      description: d.notes.length || d.desc.length ? [...d.notes, ...mergeWrapped(d.desc)].join("\n").slice(0, 2000) : null,
    });
    if (out.length >= MAX_ENTRIES) break;
  }
  return out;
}

// ---------- skills, languages, interests ----------

const CONNECTOR = /(?:^|\s)(?:en|de|du|des|et|ou|avec|à|la|le|les|d'|l'|and|or|with|of|the)$/i;
const stripBullet = (l: string) => l.replace(BULLET, "").trim();

/** "Langages" / "Python, Go" pairs (or "Langages : Python, Go"). Wrapped item lines are joined to their category. */
function parseSkills(lines: string[]): EntrySuggestion[] {
  const clean = lines.map((l) => l.trim()).filter(Boolean);
  if (clean.length >= 2 && clean.every(isBullet)) {
    return [{ title: "Compétences", organization: null, startDate: null, endDate: null, description: clean.map(stripBullet).join(", ").slice(0, 2000) }];
  }
  const groups: { title: string; items: string[] }[] = [];
  let cur: { title: string; items: string[] } | null = null;
  for (const line of clean.map(stripBullet)) {
    const prev = cur?.items.at(-1);
    const continuation = !!cur && !!prev && (/[,;]$/.test(prev) || CONNECTOR.test(prev) || /^\p{Ll}/u.test(line));
    if (continuation) { cur!.items.push(line); continue; }
    const inline = /^([^:,;]{2,30})\s*:\s*(.+)$/.exec(line);
    if (inline) { cur = { title: inline[1].trim(), items: [inline[2].trim()] }; groups.push(cur); continue; }
    const looksCategory = line.length <= 40 && !/[,;:]/.test(line) && !/^\p{Ll}/u.test(line);
    if (cur && cur.items.length === 0) { cur.items.push(line); continue; } // first line under a category
    if (looksCategory) { cur = { title: line, items: [] }; groups.push(cur); continue; }
    if (!cur) { cur = { title: "Compétences", items: [line] }; groups.push(cur); continue; }
    cur.items.push(line);
  }
  return groups
    .filter((g) => g.items.length)
    .slice(0, 20)
    .map((g) => ({ title: g.title.slice(0, 200), organization: null, startDate: null, endDate: null, description: g.items.join(" ").replace(/\s+/g, " ").slice(0, 2000) }));
}

/** "Anglais : B2", "Allemand - A1", "Espagnol (courant)", "Anglais B2". The level goes in the description. */
function parseLanguages(lines: string[]): EntrySuggestion[] {
  const out: EntrySuggestion[] = [];
  for (const raw of lines) {
    const line = stripBullet(raw);
    if (!line || line.length > 80) continue;
    const m =
      /^(.+?)\s*(?:[:–—]|\s-\s)\s*(.+)$/.exec(line) ??
      /^(.+?)\s*\(([^)]+)\)$/.exec(line) ??
      /^(.+?)\s+([ABC][12]|courant|natif|native|bilingue|maternelle|d[eé]butant|interm[eé]diaire|avanc[eé]|scolaire|fluent|beginner|intermediate|advanced)$/i.exec(line);
    out.push({ title: (m ? m[1] : line).trim(), organization: null, startDate: null, endDate: null, description: m ? m[2].trim() : null });
  }
  return out.slice(0, 15);
}

/** One interest per bullet or per comma-separated item. */
function parseInterests(lines: string[]): EntrySuggestion[] {
  const items = lines.flatMap((l) => stripBullet(l).split(/\s*[,;·|]\s*/)).map((t) => t.trim()).filter((t) => t && t.length <= 60);
  return [...new Set(items)].slice(0, 15).map((title) => ({ title, organization: null, startDate: null, endDate: null, description: null }));
}

// ---------- entry point ----------

/** R48: what the user should know about a weak import. Codes, shown in plain French by the extension. */
export type ImportWarning = "no_text" | "nothing_found" | "entries_truncated" | "no_name" | "no_experience";
export function importWarnings(rawText: string, s: Suggestion): ImportWarning[] {
  if (!rawText.trim()) return ["no_text"];
  const out: ImportWarning[] = [];
  if (!s.experiences.length && !s.educations.length && !s.projects.length && !s.skills.length) out.push("nothing_found");
  if ([s.experiences, s.educations, s.projects].some((l) => l.length >= MAX_ENTRIES)) out.push("entries_truncated");
  if (!out.includes("nothing_found")) {
    if (!s.profile.firstName && !s.profile.lastName) out.push("no_name");
    // A short line about "expérience" or "stage" that no section picked up: a heading was probably not recognised.
    const talksAboutIt = rawText.split("\n").some((l) => l.trim().length > 0 && l.trim().length <= 45 && /exp[eé]rience|stage/i.test(l));
    if (!s.experiences.length && talksAboutIt) out.push("no_experience");
  }
  return out;
}

/** R53: how much was understood. Used to choose between the two text orders of the same PDF. */
function importScore(s: Suggestion): number {
  const dated = [...s.experiences, ...s.educations, ...s.projects].filter((e) => e.startDate || e.endDate).length;
  return (s.profile.firstName && s.profile.lastName ? 3 : 0) + Math.min(dated, 12) + (s.experiences.length ? 2 : 0) + (s.educations.length ? 2 : 0) + (s.skills.length ? 1 : 0) + (s.languages.length ? 1 : 0);
}
/** The reading order replaces the content order only when it understood strictly more. */
export const betterReading = (content: Suggestion, reading: Suggestion): Suggestion => (importScore(reading) > importScore(content) ? reading : content);

export function extractFromText(rawText: string): Suggestion {
  // R53: a soft hyphen (U+00AD) between two spaces is the dash of a date range ("Sep. 2023 ­ Mar. 2024"); inside a word it is only a hyphenation hint.
  const text = rawText.slice(0, MAX_TEXT).replace(/\f/g, "\n").replace(/\r/g, "").replace(/(\s)\u00AD(\s)/g, "$1-$2").replace(/\u00AD/g, "");
  const lines = text.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim());
  const nonEmpty = lines.filter(Boolean);

  const profile: Suggestion["profile"] = {};
  const urlText = joinUrlLines(lines).join("\n");
  const email = EMAIL.exec(text)?.[0];
  const name = findName(nonEmpty, email);
  if (name) Object.assign(profile, name);
  if (email) profile.email = email.toLowerCase();
  const phone = findPhone(text);
  if (phone) profile.phone = phone;
  const city = findCity(nonEmpty);
  if (city) profile.city = city;
  const linkedin = LINKEDIN.exec(urlText)?.[0];
  if (linkedin) profile.linkedinUrl = withScheme(linkedin);
  const github = GITHUB.exec(urlText)?.[0];
  // "GitHub / site": GitHub first, else the first other web address (portfolio).
  const site = github ?? /https?:\/\/(?!(?:www\.)?linkedin\.com)[^\s]+/i.exec(urlText)?.[0];
  if (site) profile.websiteUrl = withScheme(site);

  const sections = Object.fromEntries(SECTION_KINDS.map((k) => [k, [] as string[]])) as Record<SectionKind, string[]>;
  let current: SectionKind | null = null;
  for (const line of lines) {
    if (HEADING_SUFFIX.test(line) && isCapitals(line)) continue; // second half of a heading wrapped by Word ("COMPETENCES" ... "PROFESSIONNELLES")
    const spaced = spacedHeading(line);
    const kind = spaced ? spacedSection(spaced) : sectionOf(line);
    // "Outils" is a category of the skills list, not a new section, when it appears inside "Compétences".
    const category = current === "skill" && kind === "other" && SKILL_CATEGORIES.has(norm(line));
    if (kind && !category) { current = kind; continue; }
    if (current && current !== "other") sections[current].push(line);
  }
  const summary = sections.summary.map((l) => l.trim()).filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 1500);
  if (summary) profile.summary = summary;
  // Two-column CVs: the name, read after the sidebar, lands at the end of the last sidebar list. It is not a language.
  const fullName = name ? norm(`${name.firstName} ${name.lastName}`) : null;
  const notName = (e: EntrySuggestion) => norm(e.title) !== fullName && norm(e.title) !== (name ? norm(`${name.lastName} ${name.firstName}`) : null);
  return {
    profile,
    experiences: parseEntries(sections.experience, "experience"),
    educations: parseEntries(sections.education, "education"),
    projects: parseEntries(sections.project, "project"),
    skills: parseSkills(sections.skill).filter(notName),
    languages: parseLanguages(sections.language).filter(notName),
    interests: parseInterests(sections.interest).filter(notName),
  };
}
