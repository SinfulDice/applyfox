// Replays what the popup does on REAL public job offers (OFFER_URLS=url1,url2 OFFERS_CV=/path/cv.pdf):
// read the offer with the extension code in Firefox, then ask the API for the tailored selection (R35-R37).
// Never logs in, never submits, never writes the offer anywhere. The test account is deleted at the end.
import { appendFileSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WebDriver } from "selenium-webdriver";
import { API, bundle, deleteUsers, startFirefox } from "./helpers.js";

const urls = (process.env.OFFER_URLS ?? "").split(",").filter(Boolean);
const cvPath = process.env.OFFERS_CV;
const suffix = `@live-offers-${Date.now()}.test`;
const log = (...a: unknown[]) => appendFileSync(process.env.OFFERS_LOG ?? "offers.log", a.join(" ") + "\n"); // vitest hides console output
let driver: WebDriver;
let token = "";

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API + path, { ...init, headers: { ...(init.headers as object), ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return (await res.json()) as T;
}
const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeAll(async () => {
  if (!urls.length) return;
  const email = `live${suffix}`;
  await api("/auth/register", json({ email, password: "motdepasse123" }));
  token = (await api<{ token: string }>("/auth/login", json({ email, password: "motdepasse123" }))).token;
  const up = await api<{ suggestions: any }>("/cv?filename=cv.pdf", { method: "PUT", headers: { "content-type": "application/pdf" }, body: readFileSync(cvPath!) });
  const s = up.suggestions;
  await api("/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ firstName: "Test", lastName: "Live", jobTitle: "Développeur Full Stack" }) });
  const entries = [["experience", s.experiences], ["project", s.projects], ["education", s.educations], ["skill", s.skills], ["language", s.languages], ["interest", s.interests]]
    .flatMap(([kind, list]: any) => list.map((e: any) => ({ kind, ...e })));
  await api("/entries/import", json({ entries }));
  driver = await startFirefox();
}, 90_000);
afterAll(async () => {
  await driver?.quit();
  if (urls.length) deleteUsers(suffix);
});

describe.skipIf(!urls.length)("tailoring on real job offers", () => {
  it("test_live_offers_report", async () => {
    for (const url of urls) {
      await driver.get(url);
      await new Promise((r) => setTimeout(r, 3500));
      await driver.executeScript(await bundle("src/fill.ts", "AF"));
      const offer = await driver.executeScript<{ title: string; text: string }>("return AF.readOffer(document);");
      const cvField = await driver.executeScript<{ label: string } | null>("const f = AF.findCvField(document); return f ? { label: f.label } : null;");
      const p = await api<any>("/cv/tailor", json(offer));
      const by = (k: string) => p.items.filter((i: any) => i.kind === k);
      log(`\n=== ${url}\npage title : ${offer.title}\ntext       : ${offer.text.length} caractères | champ CV : ${cvField ? cvField.label : "non trouvé"}\ntitre CV   : ${p.jobTitle}`);
      log("projets    :", by("project").map((i: any) => `${i.kept ? "✔" : "✘"} ${i.title.slice(0, 32)} [${i.score}: ${i.matched.join(",")}]`).join(" | "));
      log("compétences:", by("skill").map((i: any) => `${i.title} [${i.score}: ${i.matched.join(",")}]`).join(" | "));
      log("expériences:", by("experience").map((i: any) => `${i.title.slice(0, 28)} [${i.score}]`).join(" | "));
      expect(p.items.length).toBeGreaterThan(0);
    }
  }, 300_000);
});
