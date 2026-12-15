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
const MUTED = "#52606d";
const ACCENT = "#d9480f";

export function generateCv(profile: CvProfile, entries: CvEntry[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const name = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
    const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `CV ${name}`, Author: name } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fillColor(INK).font("Helvetica-Bold").fontSize(24).text(name);
    if (profile.jobTitle) doc.font("Helvetica").fontSize(13).fillColor(ACCENT).text(profile.jobTitle);
    const contact = [profile.email, profile.phone, profile.city].filter(Boolean).join("  |  ");
    const links = [profile.linkedinUrl, profile.websiteUrl].filter(Boolean).join("  |  ");
    doc.font("Helvetica").fontSize(10).fillColor(MUTED).moveDown(0.4);
    if (contact) doc.text(contact);
    if (links) doc.text(links);

    const section = (title: string, kind: string) => {
      const list = entries.filter((e) => e.kind === kind);
      if (!list.length) return;
      doc.moveDown(1.2).font("Helvetica-Bold").fontSize(12).fillColor(ACCENT).text(title.toUpperCase());
      const y = doc.y + 2;
      doc.moveTo(doc.x, y).lineTo(doc.page.width - doc.page.margins.right, y).lineWidth(0.7).strokeColor(ACCENT).stroke();
      doc.moveDown(0.5);
      for (const e of list) {
        doc.font("Helvetica-Bold").fontSize(11).fillColor(INK).text(e.organization ? `${e.title} - ${e.organization}` : e.title);
        const dates = [e.startDate, e.endDate].filter(Boolean).join(" - ");
        if (dates) doc.font("Helvetica-Oblique").fontSize(9.5).fillColor(MUTED).text(dates);
        if (e.description) doc.font("Helvetica").fontSize(10).fillColor(INK).moveDown(0.2).text(e.description);
        doc.moveDown(0.7);
      }
    };
    section("Expériences professionnelles", "experience");
    section("Formation", "education");
    doc.end();
  });
}
