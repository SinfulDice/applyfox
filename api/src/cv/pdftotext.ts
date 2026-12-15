import { spawn } from "node:child_process";

export class InvalidPdfError extends Error {}

const TIMEOUT_MS = 10_000;
const MAX_OUTPUT = 2 * 1024 * 1024;

/**
 * R18: plain text of a PDF through `pdftotext` (poppler). The PDF goes in on stdin and the text
 * comes out on stdout, so no temporary file is written and no user-controlled value reaches the
 * command line. A PDF that poppler cannot read gives InvalidPdfError (R18b); a scan with no text
 * layer gives an empty string.
 */
export type TextOrder = "content" | "reading";

/**
 * `content` (-raw) keeps the order in which the PDF draws its text: on two-column CVs the columns stay apart.
 * `reading` is poppler's own layout guess: better on odd PDFs, but it interleaves the columns of a sidebar CV.
 */
export function pdfToText(pdf: Buffer, order: TextOrder = "content"): Promise<string> {
  return new Promise((resolve, reject) => {
    const args = ["-enc", "UTF-8", "-q", ...(order === "content" ? ["-raw"] : []), "-", "-"];
    const child = spawn("pdftotext", args, { stdio: ["pipe", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const done = (fn: () => void) => { if (!settled) { settled = true; clearTimeout(timer); fn(); } };
    const timer = setTimeout(() => { child.kill("SIGKILL"); done(() => reject(new InvalidPdfError("timeout"))); }, TIMEOUT_MS);

    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_OUTPUT) { child.kill("SIGKILL"); done(() => reject(new InvalidPdfError("output too large"))); return; }
      chunks.push(c);
    });
    child.on("error", (e) => done(() => reject(e))); // e.g. ENOENT: poppler missing -> real server error
    child.on("close", (code) => done(() => (code === 0 ? resolve(Buffer.concat(chunks).toString("utf8")) : reject(new InvalidPdfError(`pdftotext exit ${code}`)))));
    child.stdin.on("error", () => {}); // EPIPE when pdftotext exits early: the exit code tells the story
    child.stdin.end(pdf);
  });
}
