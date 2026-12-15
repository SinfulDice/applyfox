// R19: fixed CV template drawn with pdfkit. No AI, no HTML engine.
import PDFDocument from "pdfkit";

export interface CvProfile {
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  city: string | null;
  jobTitle: string | null;
  linkedinUrl: string | null;
  websiteUrl: string | null;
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
const MARGIN = 42;
const BULLET = /^[-•·*]\s+/;

/** One rendering pass. `k` scales every size, so the same CV can be shrunk to fit one page. */
function render(profile: CvProfile, entries: CvEntry[], k: number): Promise<{ pdf: Buffer; pages: number }> {
  return new Promise((resolve, reject) => {
    const name = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
    const doc = new PDFDocument({ size: "A4", margin: MARGIN, bufferPages: true, info: { Title: `CV ${name}`, Author: name } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("error", reject);
    doc.on("end", () => resolve({ pdf: Buffer.concat(chunks), pages: pages }));
    let pages = 1;

    const left = MARGIN;
    const width = doc.page.width - 2 * MARGIN;
    const size = (n: number) => n * k;
    const gap = (n: number) => doc.y + n * k;

    // ---- header: name and job title on the left, contact details on the right ----
    const top = MARGIN;
    const rightW = 215;
    const rightX = doc.page.width - MARGIN - rightW;
    doc.font("Helvetica-Bold").fontSize(size(25)).fillColor(INK).text(name, left, top, { width: width - rightW - 16 });
    const nameBottom = doc.y;
    if (profile.jobTitle) doc.font("Helvetica").fontSize(size(11.5)).fillColor(ACCENT).text(profile.jobTitle, left, nameBottom + size(2), { width: width - rightW - 16 });
    const leftBottom = doc.y;
    const contact = [profile.email, profile.phone, profile.city, profile.linkedinUrl?.replace(/^https?:\/\/(www\.)?/, ""), profile.websiteUrl?.replace(/^https?:\/\/(www\.)?/, "")].filter(Boolean) as string[];
    doc.font("Helvetica").fontSize(size(9)).fillColor(MUTED);
    doc.text(contact.join("\n"), rightX, top + size(3), { width: rightW, align: "right", lineGap: size(1.5) });
    doc.y = Math.max(leftBottom, doc.y) + size(10);
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(1.4).strokeColor(ACCENT).stroke();
    doc.y += size(4);

    // ---- sections ----
    const section = (title: string, kind: string) => {
      const list = entries.filter((e) => e.kind === kind);
      if (!list.length) return;
      doc.y += size(12);
      doc.font("Helvetica-Bold").fontSize(size(10)).fillColor(ACCENT).text(title.toUpperCase(), left, doc.y, { characterSpacing: size(1.2) });
      doc.y += size(2);
      doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.6).strokeColor(RULE).stroke();
      doc.y += size(6);
      for (const e of list) entry(e);
    };

    const entry = (e: CvEntry) => {
      const dates = [e.startDate, e.endDate].filter(Boolean).join(" - ");
      const y = doc.y;
      doc.font("Helvetica-Oblique").fontSize(size(9)).fillColor(MUTED);
      const datesW = dates ? doc.widthOfString(dates) + 12 : 0;
      if (dates) doc.text(dates, left, y + size(1), { width, align: "right" });
      doc.font("Helvetica-Bold").fontSize(size(10.5)).fillColor(INK).text(e.title, left, y, { width: width - datesW });
      if (e.organization) doc.font("Helvetica").fontSize(size(9.5)).fillColor(MUTED).text(e.organization, left, doc.y + size(0.5), { width });
      if (e.description) {
        doc.y += size(2.5);
        for (const line of e.description.split("\n").filter((l) => l.trim())) {
          doc.font("Helvetica").fontSize(size(9.5)).fillColor(INK);
          if (BULLET.test(line)) {
            const by = doc.y;
            doc.text("•", left + 4, by, { lineBreak: false });
            doc.text(line.replace(BULLET, ""), left + 15, by, { width: width - 15, lineGap: size(1) });
          } else {
            doc.text(line, left, doc.y, { width, lineGap: size(1) });
          }
        }
      }
      doc.y += size(8);
    };

    section("Expériences professionnelles", "experience");
    section("Formation", "education");
    pages = doc.bufferedPageRange().count;
    doc.end();
  });
}

/** R19: fixed template. Sizes shrink a little (down to 80 %) so a typical CV stays on one page. */
export async function generateCv(profile: CvProfile, entries: CvEntry[]): Promise<Buffer> {
  let last = await render(profile, entries, 1);
  for (const k of [0.94, 0.88, 0.82, 0.76]) {
    if (last.pages <= 1) break;
    last = await render(profile, entries, k);
  }
  return last.pdf;
}
