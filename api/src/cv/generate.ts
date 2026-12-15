// R19: fixed CV template drawn with pdfkit. No AI, no HTML engine.
import PDFDocument from "pdfkit";

const PARTICLES = new Set(["de", "du", "des", "la", "le", "van", "von", "der", "di", "da", "el", "al", "ben"]);
/** "pierre-antoine" / "PIERRE-ANTOINE" / "SUT" -> "Pierre-Antoine" / "Sut". Mixed case such as "McDonald" is kept. */
export function displayName(...parts: (string | null)[]): string {
  const fix = (word: string, i: number) => {
    if (/\p{Ll}\p{Lu}/u.test(word)) return word; // CamelCase: the user typed it on purpose
    if (i > 0 && PARTICLES.has(word.toLowerCase())) return word.toLowerCase();
    return word.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
  };
  return parts.filter(Boolean).join(" ").split(/\s+/).map(fix).join(" ");
}

export interface CvProfile {
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  city: string | null;
  jobTitle: string | null;
  linkedinUrl: string | null;
  websiteUrl: string | null;
  summary: string | null;
}
export interface CvEntry {
  kind: string;
  title: string;
  organization: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
}

const INK = "#1f2933";
const MUTED = "#616e7c";
const ACCENT = "#c2410c";
const RULE = "#d9d9d9";
const TINT = "#f7f3ef";
const MARGIN = 42;
const SIDEBAR_W = 170;
const GAP = 22;
const BULLET = /^[-•·*]\s+/;

/** One rendering pass. `k` scales every size, so the same CV can be shrunk to fit one page. */
function render(profile: CvProfile, entries: CvEntry[], k: number): Promise<{ pdf: Buffer; pages: number }> {
  return new Promise((resolve, reject) => {
    const name = displayName(profile.firstName, profile.lastName);
    const doc = new PDFDocument({ size: "A4", margin: MARGIN, bufferPages: true, info: { Title: `CV ${name}`, Author: name } });
    const chunks: Buffer[] = [];
    let pages = 1;
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("error", reject);
    doc.on("end", () => resolve({ pdf: Buffer.concat(chunks), pages }));

    const size = (n: number) => n * k;
    const of = (kind: string) => entries.filter((e) => e.kind === kind);
    const left = MARGIN;
    const full = doc.page.width - 2 * MARGIN;

    // ---- header: name and job title on the left, contact details on the right ----
    const rightW = 215;
    const rightX = doc.page.width - MARGIN - rightW;
    doc.font("Helvetica-Bold").fontSize(size(25)).fillColor(INK).text(name, left, MARGIN, { width: full - rightW - 16 });
    if (profile.jobTitle) doc.font("Helvetica").fontSize(size(11.5)).fillColor(ACCENT).text(profile.jobTitle, left, doc.y + size(2), { width: full - rightW - 16 });
    const leftBottom = doc.y;
    const site = (u: string | null) => u?.replace(/^https?:\/\/(www\.)?/, "");
    const contact = [profile.email, profile.phone, profile.city, site(profile.linkedinUrl), site(profile.websiteUrl)].filter(Boolean) as string[];
    doc.font("Helvetica").fontSize(size(9)).fillColor(MUTED).text(contact.join("\n"), rightX, MARGIN + size(3), { width: rightW, align: "right", lineGap: size(1.5) });
    doc.y = Math.max(leftBottom, doc.y) + size(10);
    doc.moveTo(left, doc.y).lineTo(left + full, doc.y).lineWidth(1.4).strokeColor(ACCENT).stroke();
    const startY = doc.y + size(4);

    // ---- column geometry: a sidebar only if it has something to show ----
    const hasSidebar = of("skill").length + of("language").length + of("interest").length > 0;
    const sideX = left + 12;
    const sideW = SIDEBAR_W - 24;
    const mainX = hasSidebar ? left + SIDEBAR_W + GAP : left;
    const mainW = hasSidebar ? full - SIDEBAR_W - GAP : full;

    const title = (text: string, x: number, w: number, tight = false) => {
      doc.y += size(tight ? 10 : 12);
      doc.font("Helvetica-Bold").fontSize(size(9.5)).fillColor(ACCENT).text(text.toUpperCase(), x, doc.y, { width: w, characterSpacing: size(1.1) });
      doc.y += size(2);
      doc.moveTo(x, doc.y).lineTo(x + w, doc.y).lineWidth(0.6).strokeColor(tight ? "#e2cfc3" : RULE).stroke();
      doc.y += size(6);
    };

    // ---- sidebar (drawn first, on a tinted panel) ----
    if (hasSidebar) {
      doc.rect(left, startY, SIDEBAR_W, doc.page.height - MARGIN - startY).fill(TINT);
      doc.y = startY - size(2);
      if (of("skill").length) {
        title("Compétences", sideX, sideW, true);
        for (const e of of("skill")) {
          doc.font("Helvetica-Bold").fontSize(size(9.5)).fillColor(INK).text(e.title, sideX, doc.y, { width: sideW });
          if (e.description) doc.font("Helvetica").fontSize(size(9)).fillColor(MUTED).text(e.description, sideX, doc.y + size(0.5), { width: sideW, lineGap: size(1) });
          doc.y += size(5);
        }
      }
      if (of("language").length) {
        title("Langues", sideX, sideW, true);
        for (const e of of("language")) {
          doc.font("Helvetica-Bold").fontSize(size(9.5)).fillColor(INK).text(e.title, sideX, doc.y, { width: sideW, continued: !!e.description });
          if (e.description) doc.font("Helvetica").fillColor(MUTED).text(`  ${e.description}`);
          doc.y += size(2);
        }
      }
      if (of("interest").length) {
        title("Centres d'intérêt", sideX, sideW, true);
        for (const e of of("interest")) doc.font("Helvetica").fontSize(size(9.5)).fillColor(INK).text(e.title, sideX, doc.y + size(1), { width: sideW });
      }
      doc.y = startY - size(2);
    } else {
      doc.y = startY;
    }

    // ---- main column ----
    const entry = (e: CvEntry) => {
      const dates = [e.startDate, e.endDate].filter(Boolean).join(" - ");
      const y = doc.y;
      doc.font("Helvetica-Oblique").fontSize(size(9)).fillColor(MUTED);
      const datesW = dates ? doc.widthOfString(dates) + 12 : 0;
      if (dates) doc.text(dates, mainX, y + size(1), { width: mainW, align: "right" });
      doc.font("Helvetica-Bold").fontSize(size(10.5)).fillColor(INK).text(e.title, mainX, y, { width: mainW - datesW });
      if (e.organization) doc.font("Helvetica").fontSize(size(9.5)).fillColor(MUTED).text(e.organization, mainX, doc.y + size(0.5), { width: mainW });
      if (e.description) {
        doc.y += size(2.5);
        for (const line of e.description.split("\n").filter((l) => l.trim())) {
          doc.font("Helvetica").fontSize(size(9.5)).fillColor(INK);
          if (BULLET.test(line)) {
            const by = doc.y;
            doc.text("•", mainX + 4, by, { lineBreak: false });
            doc.text(line.replace(BULLET, ""), mainX + 15, by, { width: mainW - 15, lineGap: size(1) });
          } else {
            doc.text(line, mainX, doc.y, { width: mainW, lineGap: size(1) });
          }
        }
      }
      doc.y += size(8);
    };
    const section = (text: string, kind: string) => {
      if (!of(kind).length) return;
      title(text, mainX, mainW);
      for (const e of of(kind)) entry(e);
    };

    if (profile.summary) {
      title("Profil", mainX, mainW);
      doc.font("Helvetica").fontSize(size(9.5)).fillColor(INK).text(profile.summary, mainX, doc.y, { width: mainW, lineGap: size(1.5) });
      doc.y += size(2);
    }
    section("Expériences professionnelles", "experience");
    section("Projets", "project");
    section("Formation", "education");
    pages = doc.bufferedPageRange().count;
    doc.end();
  });
}

/** R19: fixed template. Sizes shrink a little (down to 76 %) so a typical CV stays on one page. */
export async function generateCv(profile: CvProfile, entries: CvEntry[]): Promise<Buffer> {
  let last = await render(profile, entries, 1);
  for (const k of [0.94, 0.88, 0.82, 0.76]) {
    if (last.pages <= 1) break;
    last = await render(profile, entries, k);
  }
  return last.pdf;
}
