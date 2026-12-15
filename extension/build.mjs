import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });
cpSync("static", "dist", { recursive: true });
await build({
  entryPoints: { popup: "src/popup.ts", options: "src/options.ts", content: "src/content.ts" },
  outdir: "dist",
  bundle: true,
  format: "iife", // content script must not be an ES module
  target: "firefox128",
  logLevel: "warning",
});
