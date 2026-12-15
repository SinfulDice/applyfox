import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { Builder, type WebDriver } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";
import { download } from "geckodriver";

export const API = "http://127.0.0.1:3000";
export const EXT_ID = "applyfox@local.dev";
export const EXT_UUID = "6d1c2b4e-0a52-4d57-9a0b-4c1f2e3d4a5b"; // fixed so the moz-extension:// URL is known

export async function bundle(entry: string, globalName?: string) {
  const r = await build({ entryPoints: [entry], bundle: true, write: false, format: "iife", globalName,
    jsx: "automatic", define: { "process.env.NODE_ENV": '"development"' }, logLevel: "silent" });
  return r.outputFiles[0].text + (globalName ? `;window.${globalName} = ${globalName};` : "");
}

export async function servePage(html: string, script: string) {
  const server: Server = createServer((req, res) => {
    res.setHeader("content-type", req.url === "/app.js" ? "text/javascript" : "text/html; charset=utf-8");
    res.end(req.url === "/app.js" ? script : html);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}/`, close: () => new Promise((ok) => server.close(ok)) };
}

export async function startFirefox(): Promise<WebDriver> {
  const options = new firefox.Options().addArguments("-headless");
  options.setPreference("extensions.webextensions.uuids", JSON.stringify({ [EXT_ID]: EXT_UUID }));
  // chrome context is needed to open moz-extension:// pages (WebDriver navigation to them is blocked)
  const service = new firefox.ServiceBuilder(await download()).setEnvironment({ ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" });
  return new Builder().forBrowser("firefox").setFirefoxOptions(options).setFirefoxService(service).build();
}

/** Removes test users through the owner role (docker compose), so the dev database stays clean. */
export function deleteUsers(emailSuffix: string) {
  execFileSync("docker", ["compose", "exec", "-T", "db", "sh", "-c",
    `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM users WHERE email LIKE '%${emailSuffix}'"`], { cwd: "..", stdio: "ignore" });
}

/** Opens a moz-extension:// page in a new tab using the browser (chrome) context, then switches to it. */
export async function openExtensionPage(driver: WebDriver, url: string) {
  const before = await driver.getAllWindowHandles();
  // @ts-expect-error setContext exists on the Firefox driver
  await driver.setContext("chrome");
  await driver.executeScript(`const t = gBrowser.addTab(arguments[0], { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); gBrowser.selectedTab = t;`, url);
  // @ts-expect-error setContext exists on the Firefox driver
  await driver.setContext("content");
  const after = await driver.getAllWindowHandles();
  const handle = after.find((h) => !before.includes(h))!;
  await driver.switchTo().window(handle);
}
