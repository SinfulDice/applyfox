import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { By, until, type WebDriver } from "selenium-webdriver";
import { API, EXT_UUID, bundle, deleteUsers, openExtensionPage, servePage, startFirefox } from "./helpers.js";

let driver: WebDriver;
const suffix = `@e2e-${Date.now()}.test`;

beforeAll(async () => {
  const health = await fetch(`${API}/health`).catch(() => null);
  if (!health?.ok) throw new Error("API not running: docker compose up -d");
  driver = await startFirefox();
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
});
