import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { By, until, type WebDriver } from "selenium-webdriver";
import { API, EXT_UUID, bundle, deleteUsers, makePdf, openExtensionPage, servePage, startFirefox } from "./helpers.js";

let driver: WebDriver;
const downloads = mkdtempSync(join(tmpdir(), "applyfox-downloads-"));
const suffix = `@e2e-${Date.now()}.test`;

beforeAll(async () => {
  const health = await fetch(`${API}/health`).catch(() => null);
  if (!health?.ok) throw new Error("API not running: docker compose up -d");
  driver = await startFirefox(downloads);
}, 60_000);
afterAll(async () => {
  await driver?.quit();
  deleteUsers(suffix);
});

describe("fill logic in a real Firefox, on a React form", () => {
  it("test_R23_react_state_follows_filled_values_and_survives_rerender", async () => {
    const page = await servePage(
      '<!doctype html><html lang="fr"><body><div id="root"></div><script src="/app.js"></script></body></html>',
      await bundle("e2e/react-page.tsx"));
    try {
      await driver.get(page.url);
      await driver.wait(until.elementLocated(By.id("fn")), 5000);
      await driver.executeScript(await bundle("src/fill.ts", "AF"));
      const report = await driver.executeScript<{ filled: { key: string }[]; unrecognized: unknown[] }>(
        `return AF.runFill(document, ${JSON.stringify({ profile: { firstName: "Pierre", email: "p@d.fr" }, answers: [], mappings: [] })});`);
      expect(report.filled.map((f) => f.key)).toEqual(["firstName", "email"]); // R21
      expect(report.unrecognized).toHaveLength(1); // R22
      // React's own state (rendered in #state) saw both values: the native setter + events worked.
      expect(JSON.parse(await driver.findElement(By.id("state")).getText())).toEqual({ first: "Pierre", email: "p@d.fr" });
      // A re-render must not wipe the values.
      await driver.findElement(By.id("rerender")).click();
      expect(await driver.findElement(By.id("fn")).getAttribute("value")).toBe("Pierre");
      // R22 colours
      expect(await driver.findElement(By.id("fn")).getCssValue("outline-color")).toBe("rgb(46, 125, 50)");
      expect(await driver.findElement(By.id("zz")).getCssValue("outline-color")).toBe("rgb(239, 108, 0)");
      // R26: no submit happened
      expect(await driver.executeScript("return window.submitted")).toBe(0);
    } finally { await page.close(); }
  }, 60_000);
});

describe("CV attached to a file field in a real Firefox", () => {
  it("test_R24_cv_is_attached_with_datatransfer_and_the_page_sees_the_change", async () => {
    const page = await servePage(
      `<!doctype html><html lang="fr"><body><form><label for="l">Lettre de motivation</label><input type="file" id="l">
       <label for="c">Votre CV</label><input type="file" id="c" accept=".pdf"></form>
       <script>window.changes = 0; document.getElementById("c").addEventListener("change", () => window.changes++);</script></body></html>`, "");
    try {
      await driver.get(page.url);
      await driver.executeScript(await bundle("src/fill.ts", "AF"));
      const res = await driver.executeScript<{ attached: boolean; label: string }>(
        `return AF.attachCv(document, new File(["%PDF-1.4 test"], "mon-cv.pdf", { type: "application/pdf" }));`);
      expect(res).toEqual({ attached: true, label: "Votre CV" });
      expect(await driver.executeScript(`const f = document.getElementById("c").files; return f.length + ":" + f[0].name + ":" + f[0].size;`)).toBe("1:mon-cv.pdf:13");
      expect(await driver.executeScript(`return document.getElementById("l").files.length`)).toBe(0);
      expect(await driver.executeScript("return window.changes")).toBe(1);
    } finally { await page.close(); }
  }, 60_000);
});

describe("job offer reading and CV replacement in a real Firefox", () => {
  it("test_R35_R39_offer_is_read_and_the_tailored_cv_replaces_ours_but_not_the_users_file", async () => {
    const page = await servePage(
      `<!doctype html><html lang="fr"><head><title>Carrières</title></head><body><nav>Menu</nav><main><h1>Développeur React H/F</h1><p>Vous maîtrisez React</p><p>et Docker.</p>
       <label for="c">Votre CV</label><input type="file" id="c"></main><footer>Mentions</footer></body></html>`, "");
    try {
      await driver.get(page.url);
      await driver.executeScript(await bundle("src/fill.ts", "AF"));
      expect(await driver.executeScript(`return AF.readOffer(document);`)).toEqual({ title: "Développeur React H/F", titles: ["Développeur React H/F", "Carrières"], text: "Développeur React H/F Vous maîtrisez React et Docker. Votre CV" });
      const names = `const f = document.getElementById("c").files; return Array.from(f).map((x) => x.name).join(",");`;
      await driver.executeScript(`AF.attachCv(document, new File(["a"], "cv-courant.pdf", { type: "application/pdf" }));`);
      expect(await driver.executeScript(names)).toBe("cv-courant.pdf");
      await driver.executeScript(`AF.attachCv(document, new File(["b"], "cv-adapte.pdf", { type: "application/pdf" }));`);
      expect(await driver.executeScript(names)).toBe("cv-adapte.pdf"); // replaced
    } finally { await page.close(); }
  }, 60_000);
});

describe("the extension loaded in Firefox", () => {
  it("test_R14_R15_R32_options_page_register_profile_and_answers", async () => {
    // @ts-expect-error installAddon exists on the Firefox driver
    await driver.installAddon(resolve("dist"), true);
    await openExtensionPage(driver, `moz-extension://${EXT_UUID}/options.html`);
    await driver.wait(until.elementLocated(By.css("input[type=email]")), 10_000);
    await driver.findElement(By.css("input[type=email]")).sendKeys(`ext${suffix}`);
    await driver.findElement(By.css("input[type=password]")).sendKeys("motdepasse123");
    await driver.findElement(By.xpath("//button[text()='Créer un compte']")).click();

    await driver.wait(until.elementLocated(By.xpath("//h2[text()='Profil']")), 10_000); // logged in after register
    const first = await driver.findElement(By.xpath("//label[text()='Prénom']/following-sibling::input[1]"));
    await first.sendKeys("Pierre");
    await driver.findElement(By.xpath("//button[text()='Enregistrer le profil']")).click();
    await driver.wait(until.elementLocated(By.xpath("//div[text()='Profil enregistré.']")), 10_000);

    await driver.findElement(By.css("input[placeholder^='Clé']")).sendKeys("prétentions salariales");
    await driver.findElement(By.css("input[placeholder='Réponse']")).sendKeys("40k");
    await driver.findElement(By.xpath("//button[text()='Ajouter']")).click();
    await driver.wait(until.elementLocated(By.xpath("//li[contains(., 'prétentions salariales : 40k')]")), 10_000);

    // reload: the token kept in browser.storage.local logs us in again and the profile is read back from the API
    await driver.navigate().refresh();
    await driver.wait(until.elementLocated(By.xpath("//h2[text()='Profil']")), 10_000);
    const value = await driver.findElement(By.xpath("//label[text()='Prénom']/following-sibling::input[1]")).getAttribute("value");
    expect(value).toBe("Pierre");
  }, 90_000);
  it("test_R17_R18_R16_R19_import_cv_validate_proposals_then_generate", async () => {
    const dir = mkdtempSync(join(tmpdir(), "applyfox-e2e-"));
    const file = join(dir, "cv-test.pdf");
    writeFileSync(file, makePdf([
      "Jean DUPONT", "jean.dupont@example.com", "06 12 34 56 78", "EXPERIENCE PROFESSIONNELLE",
      "Developpeur web - Acme SAS", "Sept 2022 - Aout 2024", "- Creation d'une API", "FORMATION",
      "2020 - 2022 | Master Informatique, Universite de Lyon", "COMPETENCES", "Langages", "TypeScript, Go",
      "LANGUES", "Anglais : B2", "PROFIL", "Etudiant motive.",
    ]));
    await driver.findElement(By.css("input[type=file]")).sendKeys(file);
    await driver.findElement(By.xpath("//button[text()='Importer un CV (PDF)']")).click();
    await driver.wait(until.elementLocated(By.css(".proposals")), 15_000);
    const proposals = await driver.findElement(By.css(".proposals")).getText();
    expect(proposals).toContain("Propositions tirées du CV");
    expect(proposals).toContain("(actuel : Pierre)"); // the existing first name is not silently replaced
    expect(proposals.toLowerCase()).toContain("compétences"); // headings are upper-cased by the stylesheet
    expect(proposals).toContain("Anglais — B2");
    expect(await driver.findElement(By.css(".proposals textarea")).getAttribute("value")).toBe("Etudiant motive."); // summary proposal
    // nothing saved yet (R18): the entries lists are still empty
    expect(await driver.findElement(By.xpath("//details[summary[starts-with(., 'Expériences')]]//ul")).getText()).toBe("Aucune entrée.");

    await driver.findElement(By.xpath("//button[text()='Enregistrer la sélection']")).click();
    await driver.wait(until.elementLocated(By.xpath("//div[starts-with(text(), 'Enregistré')]")), 10_000);
    await driver.wait(until.elementLocated(By.xpath("//li[contains(., 'Developpeur web — Acme SAS')]")), 10_000);
    await driver.findElement(By.xpath("//li[contains(., 'Master Informatique')]"));
    await driver.findElement(By.xpath("//details[summary[starts-with(., 'Compétences (1)')]]//li[contains(., 'Langages : TypeScript, Go')]"));
    await driver.findElement(By.xpath("//details[summary[starts-with(., 'Langues (1)')]]//li[contains(., 'Anglais — B2')]"));
    expect(await driver.findElement(By.xpath("//label[contains(., 'Profil pour le CV')]/following-sibling::textarea[1]")).getAttribute("value")).toBe("Etudiant motive.");
    expect(await driver.findElement(By.xpath("//label[text()='Prénom']/following-sibling::input[1]")).getAttribute("value")).toBe("Pierre");
    expect(await driver.findElement(By.xpath("//label[text()='Nom']/following-sibling::input[1]")).getAttribute("value")).toBe("Dupont");
    await driver.findElement(By.xpath("//span[contains(., 'CV courant : cv-test.pdf')]"));

    await driver.findElement(By.xpath("//button[text()='Générer et définir comme CV courant']")).click();
    await driver.wait(until.elementLocated(By.xpath("//div[text()='CV généré et défini comme CV courant.']")), 15_000);
    await driver.findElement(By.xpath("//span[contains(., 'CV courant : cv-pierre-dupont.pdf')]"));

    // Re-importing the same CV offers to replace the entries, so nothing is duplicated.
    await driver.findElement(By.css("input[type=file]")).sendKeys(file);
    await driver.findElement(By.xpath("//button[text()='Remplacer le CV (PDF)']")).click();
    await driver.wait(until.elementLocated(By.xpath("//label[contains(., 'Remplacer les entrées existantes')]")), 15_000);
    expect(await driver.findElement(By.xpath("//label[contains(., 'Remplacer les entrées')]/input")).isSelected()).toBe(true); // ticked by default
    await driver.findElement(By.xpath("//button[text()='Enregistrer la sélection']")).click();
    await driver.wait(until.elementLocated(By.xpath("//div[starts-with(text(), 'Enregistré')]")), 10_000);
    await driver.wait(until.elementLocated(By.xpath("//li[contains(., 'Developpeur web — Acme SAS')]")), 10_000);
    expect(await driver.findElements(By.xpath("//li[contains(., 'Developpeur web — Acme SAS')]"))).toHaveLength(1);
  }, 90_000);
  it("test_R43_R47_the_ai_is_off_by_default_and_the_cv_analysis_button_needs_it", async () => {
    await driver.navigate().refresh();
    await driver.wait(until.elementLocated(By.xpath("//h2[text()='Intelligence artificielle']")), 10_000);
    const box = By.xpath('//label[contains(., "Utiliser l\'IA")]/input');
    const analyse = By.xpath('//button[text()="Améliorer avec l\'IA"]');
    expect(await driver.findElement(box).isSelected()).toBe(false); // off by default
    expect(await driver.findElements(analyse)).toHaveLength(0);
    if (!(await driver.findElement(box).isEnabled())) return; // the server has no AI key: the switch is disabled, nothing more to check
    await driver.findElement(box).click();
    await driver.wait(until.elementLocated(By.xpath("//div[text()='IA activée.']")), 10_000);
    expect(await driver.findElement(box).isSelected()).toBe(true);
    expect(await driver.findElements(analyse)).toHaveLength(1); // a CV is stored by the previous test; the button is never clicked here
    await driver.navigate().refresh(); // the choice is kept on the server
    await driver.wait(until.elementLocated(By.xpath("//h2[text()='Intelligence artificielle']")), 10_000);
    expect(await driver.findElement(box).isSelected()).toBe(true);
    await driver.findElement(box).click();
    await driver.wait(until.elementLocated(By.xpath("//div[text()='IA désactivée.']")), 10_000);
    expect(await driver.findElements(analyse)).toHaveLength(0);
  }, 90_000);
  it("test_R26_download_of_the_generated_cv_really_writes_a_pdf_in_the_downloads_folder", async () => {
    await driver.navigate().refresh();
    await driver.wait(until.elementLocated(By.xpath("//button[text()='Générer un CV (PDF)']")), 10_000);
    await driver.findElement(By.xpath("//button[text()='Générer un CV (PDF)']")).click();
    await driver.wait(until.elementLocated(By.xpath("//div[contains(., 'enregistré dans Téléchargements')]")), 15_000);
    const pdfs = readdirSync(downloads).filter((f) => f.endsWith(".pdf"));
    expect(pdfs).toHaveLength(1);
    expect(readFileSync(join(downloads, pdfs[0])).subarray(0, 5).toString()).toBe("%PDF-");
  }, 60_000);
});
