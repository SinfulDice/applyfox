// Field detection and filling. Pure DOM logic, no extension API: testable with jsdom.
// This file never submits anything (R26): no submit(), requestSubmit() or click().
import type { ProfileKey } from "./api.js";

export interface FillData {
  profile: Partial<Record<ProfileKey, string | null>>;
  answers: { key: string; text: string }[];
  mappings: { selector: string; profileKey: string }[];
}
export interface FieldInfo { selector: string; label: string; multiline?: boolean } // multiline: a text area, where an open question is answered (R55)
export interface FillReport { filled: (FieldInfo & { key: string })[]; unrecognized: FieldInfo[] }

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const AUTOCOMPLETE: Record<string, ProfileKey> = {
  "given-name": "firstName", "family-name": "lastName", email: "email", tel: "phone", "tel-national": "phone",
  "address-level2": "city", url: "websiteUrl", "organization-title": "jobTitle",
};
// Order matters: the first matching key wins (firstName before lastName because of "nom").
type Key = ProfileKey | "fullName"; // fullName = firstName + lastName, for a single "Full name" field
const KEYWORDS: [Key, RegExp][] = [
  ["fullName", /full.?name|legal.?name|nom complet|nom et prenom|prenom et nom|nom prenom|prenom nom|^(?:your )?name[\s*✱:]*(?:\(.*\))?$/],
  ["firstName", /prenom|first.?name|given.?name|fname/],
  ["lastName", /nom de famille|last.?name|family.?name|surname|lname|\bnom\b/],
  ["email", /e-?mail|courriel/],
  ["phone", /phone|telephone|\btel\b|mobile|portable/],
  ["city", /\bville\b|\bcity\b|localite|\blocation\b|localisation/],
  ["linkedinUrl", /linkedin/],
  ["websiteUrl", /github|site.?web|website|portfolio/],
  ["jobTitle", /intitule du poste|job.?title|poste recherche|titre recherche/],
  ["availability", /disponib|availability|date de debut|start.?date/],
];
const SKIPPED_TYPES = new Set(["hidden", "submit", "button", "reset", "image", "checkbox", "radio", "file", "password"]);

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function labelOf(el: Control): string {
  const doc = el.ownerDocument;
  const byFor = el.id ? doc.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
  const ids = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
  const labelledBy = ids.map((i) => doc.getElementById(i)?.textContent ?? "").join(" ");
  return (byFor?.textContent || el.closest("label")?.textContent || labelledBy || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
}

export function selectorOf(el: Element): string {
  if (el.id) return `#${CSS.escape(el.id)}`;
  const name = el.getAttribute("name");
  if (name) return `${el.tagName.toLowerCase()}[name="${CSS.escape(name)}"]`;
  const parts: string[] = [];
  for (let n: Element | null = el; n && n.parentElement; n = n.parentElement) {
    const same = Array.from(n.parentElement.children).filter((c) => c.tagName === n!.tagName);
    parts.unshift(`${n.tagName.toLowerCase()}:nth-of-type(${same.indexOf(n) + 1})`);
  }
  return parts.join(" > ");
}

/** R21: autocomplete, then label, name, id, placeholder. Returns the profile key or null. */
export function detectKey(el: Control): Key | null {
  const auto = (el.getAttribute("autocomplete") ?? "").split(/\s+/).pop() ?? "";
  if (AUTOCOMPLETE[auto]) return AUTOCOMPLETE[auto];
  for (const hint of [labelOf(el), el.getAttribute("name"), el.id, el.getAttribute("placeholder")]) {
    const text = norm(hint ?? "");
    if (!text) continue;
    for (const [key, re] of KEYWORDS) if (re.test(text)) return key;
  }
  if (el instanceof HTMLInputElement && el.type === "email") return "email";
  if (el instanceof HTMLInputElement && el.type === "tel") return "phone";
  return null;
}

function matchAnswer(el: Control, answers: FillData["answers"]) {
  const text = norm([labelOf(el), el.getAttribute("name"), el.id, el.getAttribute("placeholder")].join(" "));
  return answers.find((a) => norm(a.key).length > 2 && text.includes(norm(a.key)));
}

/** R23: native setter + input/change events, so React/Vue keep the value on re-render. */
export function setValue(el: Control, value: string) {
  if (el instanceof HTMLSelectElement) {
    const opt = Array.from(el.options).find((o) => norm(o.text) === norm(value) || norm(o.value) === norm(value));
    if (!opt) return false;
    value = opt.value;
  }
  const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

const mark = (el: Control, color: string) => { el.style.outline = `2px solid ${color}`; el.style.outlineOffset = "1px"; };
export const GREEN = "#2e7d32";
export const ORANGE = "#ef6c00";

const isUsable = (el: Control) => {
  if (el instanceof HTMLInputElement && SKIPPED_TYPES.has(el.type)) return false;
  if (el.disabled || ("readOnly" in el && el.readOnly)) return false;
  const style = el.ownerDocument.defaultView!.getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden";
};

/** Fills empty, recognised fields. Never touches a submit button or a form. */
export function runFill(doc: Document, data: FillData, filledNodes: Map<string, Control> = new Map()): FillReport {
  const report: FillReport = { filled: [], unrecognized: [] };
  const controls = Array.from(doc.querySelectorAll<Control>("input, textarea, select")).filter(isUsable);
  for (const el of controls) {
    if (el.value !== "") continue; // never overwrite what the user typed
    const selector = selectorOf(el);
    const label = labelOf(el) || el.getAttribute("placeholder") || el.getAttribute("name") || el.id || "(champ sans nom)";
    const saved = data.mappings.find((m) => m.selector === selector); // saved mapping wins (R21)
    const key = saved?.profileKey ?? detectKey(el);
    let value = key === "fullName" ? [data.profile.firstName, data.profile.lastName].filter(Boolean).join(" ") : key ? data.profile[key as ProfileKey] : undefined;
    let usedKey: string | null = key;
    if (key === "phone" && value) value = value.replace(/[^\d+]/g, ""); // R49: HelloWork and others refuse spaces, dots and dashes
    if (!value) {
      const answer = matchAnswer(el, data.answers);
      if (answer) { value = answer.text; usedKey = answer.key; }
    }
    if (value && usedKey && setValue(el, value)) {
      mark(el, GREEN);
      filledNodes.set(selector, el);
      report.filled.push({ selector, label, key: usedKey });
    } else {
      mark(el, ORANGE);
      report.unrecognized.push({ selector, label, multiline: el instanceof (doc.defaultView ?? window).HTMLTextAreaElement });
    }
  }
  return report;
}

// ---- R24: attach the current CV to the page's file field ----

/** File fields that received a CV from us: a later (tailored) CV may replace it, a file the user chose never. */
const attachedByUs = new WeakSet<HTMLInputElement>();

const CV_HINT = /\bcv\b|curriculum|resume/;
const OTHER_DOCUMENT = /lettre|cover|motivation|portfolio|photo|diplome|attestation/;

const acceptsPdf = (el: HTMLInputElement) => {
  const tokens = (el.getAttribute("accept") ?? "").toLowerCase().split(",").map((t) => t.trim()).filter(Boolean);
  return tokens.length === 0 || tokens.some((t) => ["application/pdf", ".pdf", "application/*", "*/*"].includes(t));
};

/** Short text of a wrapper that holds this file field only (custom drop zones: "Déposez votre CV ici"). */
const wrapperText = (el: HTMLInputElement) => {
  const parent = el.parentElement;
  const text = parent?.textContent?.replace(/\s+/g, " ").trim() ?? "";
  return parent && parent.querySelectorAll('input[type="file"]').length === 1 && text.length <= 150 ? text : "";
};
/** Text that says what a file field is for: label, attributes, wrapper. */
const hintOf = (el: HTMLInputElement) => norm([labelOf(el), el.name, el.id, el.getAttribute("aria-label"), wrapperText(el)].filter(Boolean).join(" "));

/**
 * The file field meant for the CV: a PDF-compatible, empty field whose label/name/id/surroundings talk about a CV,
 * or the only such field if nothing says it is for another document (cover letter, photo...).
 * File fields are often hidden behind a styled button, so visibility is not required.
 */
export function findCvField(doc: Document): { input: HTMLInputElement; label: string } | null {
  const candidates = Array.from(doc.querySelectorAll<HTMLInputElement>('input[type="file"]')).filter(
    (el) => !el.disabled && acceptsPdf(el) && ((el.files?.length ?? 0) === 0 || attachedByUs.has(el)),
  );
  const withHint = candidates.map((input) => ({ input, hint: hintOf(input) }));
  const pick =
    withHint.find((c) => CV_HINT.test(c.hint) && !OTHER_DOCUMENT.test(c.hint)) ??
    (withHint.length === 1 && !OTHER_DOCUMENT.test(withHint[0].hint) ? withHint[0] : undefined);
  if (!pick) return null;
  return { input: pick.input, label: labelOf(pick.input) || pick.input.name || pick.input.id || "CV" };
}

/** Puts `file` in the page's CV field with DataTransfer and fires input/change. Never submits anything (R26). */
export function attachCv(doc: Document, file: File): { attached: boolean; label?: string } {
  const field = findCvField(doc);
  if (!field) return { attached: false };
  const transfer = new (doc.defaultView as Window & typeof globalThis).DataTransfer();
  transfer.items.add(file);
  field.input.files = transfer.files;
  attachedByUs.add(field.input);
  field.input.dispatchEvent(new Event("input", { bubbles: true }));
  field.input.dispatchEvent(new Event("change", { bubbles: true }));
  if (field.input.offsetParent !== null) mark(field.input, GREEN);
  return { attached: true, label: field.label };
}

// ---- R35: read the job offer from the page ----

export const MAX_OFFER_TEXT = 20_000;
const BLOCKS = "p, div, li, ul, ol, h1, h2, h3, h4, h5, h6, br, tr, td, th, section, article, header, main, dt, dd, blockquote, pre, label, button, option";

const oneLine = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 300);

/**
 * Title candidates and visible text of an offer page, without scripts, menus and footers. The API picks the job title among
 * the candidates: on many sites the first h1 is the company name ("Scaleway") and the job is in an h2 or the page title.
 */
export function readOffer(doc: Document): { title: string; titles: string[]; text: string } {
  const h1s = Array.from(doc.querySelectorAll("h1")).map((n) => oneLine(n.textContent));
  const titles = [
    ...new Set([...h1s.slice(0, 3), oneLine(doc.querySelector("h2")?.textContent), oneLine(doc.querySelector('meta[property="og:title"]')?.getAttribute("content")), oneLine(doc.title)].filter(Boolean)),
  ];
  const title = h1s.find(Boolean) || oneLine(doc.title);
  const body = doc.body.cloneNode(true) as HTMLElement;
  body.querySelectorAll("script, style, noscript, svg, template, nav, footer").forEach((n) => n.remove());
  // textContent glues neighbouring blocks ("Dev" + "Vous" = "DevVous"): put a space around each block.
  body.querySelectorAll(BLOCKS).forEach((n) => { n.before(" "); n.after(" "); });
  const text = (body.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_OFFER_TEXT);
  return { title, titles, text };
}
