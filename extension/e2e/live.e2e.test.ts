// Runs the fill logic on a real public page (LIVE_URL=...). Uses a FAKE profile, never submits, never logs in.
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { By, type WebDriver } from "selenium-webdriver";
import { bundle, startFirefox } from "./helpers.js";

import { appendFileSync } from "node:fs";
const url = process.env.LIVE_URL;
const log = (...a: unknown[]) => appendFileSync(process.env.LIVE_LOG ?? "live.log", a.join(" ") + "\n");
let driver: WebDriver;
beforeAll(async () => { if (url) driver = await startFirefox(); }, 60_000);
afterAll(async () => { await driver?.quit(); });

describe.skipIf(!url)("fill on a real site", () => {
  it("test_live_fill_report", async () => {
    await driver.get(url!);
    await new Promise((r) => setTimeout(r, Number(process.env.LIVE_WAIT ?? 4000)));
    if (process.env.LIVE_LINK) { // follow the first link matching a CSS selector (e.g. an offer card)
      const href = await driver.findElement(By.css(process.env.LIVE_LINK)).getAttribute("href");
      log("following", href);
      await driver.get(href!);
      await new Promise((r) => setTimeout(r, 4000));
    }
    log("page:", await driver.getCurrentUrl(), "|", await driver.getTitle());
    log("forms:", await driver.executeScript("return document.forms.length"), "inputs:", await driver.executeScript("return document.querySelectorAll('input,textarea,select').length"));
    await driver.executeScript(await bundle("src/fill.ts", "AF"));
    const fake = { profile: { firstName: "Test", lastName: "Applyfox", email: "test@applyfox.invalid", phone: "0600000000", city: "Lyon", linkedinUrl: "https://linkedin.com/in/test", websiteUrl: "https://github.com/test", jobTitle: "Développeur", availability: "Immédiate" }, answers: [], mappings: [] };
    const report = await driver.executeScript<any>(`return AF.runFill(document, ${JSON.stringify(fake)});`);
    log("FILLED:", JSON.stringify(report.filled.map((f: any) => [f.key, f.label.slice(0, 40)])));
    log("UNRECOGNIZED:", JSON.stringify(report.unrecognized.map((f: any) => f.label.slice(0, 50))));
    writeFileSync(process.env.LIVE_SHOT ?? "live.png", await driver.takeScreenshot(), "base64");
    expect(report).toBeTruthy();
  }, 120_000);
});
