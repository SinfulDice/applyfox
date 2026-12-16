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

export async function startFirefox(downloadDir?: string): Promise<WebDriver> {
  const options = new firefox.Options().addArguments("-headless");
  if (downloadDir) { // downloads land here instead of the real Downloads folder
    options.setPreference("browser.download.folderList", 2);
    options.setPreference("browser.download.dir", downloadDir);
    options.setPreference("browser.download.useDownloadDir", true);
  }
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

/** Minimal one-page PDF with the given lines as text (valid xref table), so pdftotext can read it. */
export function makePdf(lines: string[]): Buffer {
  const esc = (t: string) => Buffer.from(t, "latin1").toString("latin1").replace(/[\\()]/g, "\\$&");
  const stream = `BT /F1 12 Tf 14 TL 50 780 Td ${lines.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const at = Buffer.byteLength(out, "latin1"); out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
