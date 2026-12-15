#!/usr/bin/env node
// Real check of the AI features (R41, R42, R45, R46, R47) through the running stack and the real gateway.
// Needs: `docker compose up -d` with AI_API_KEY and AI_MODEL set. Uses a test account with INVENTED CV data and a public
// job offer (Scaleway, Lever API); the account is deleted at the end. Never prints the key. Costs about 5 AI calls.
import { execFileSync } from "node:child_process";

const API = process.env.API_URL ?? "http://127.0.0.1:3000";
const suffix = `@live-ai-${Date.now()}.test`;
const json = (body) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
let auth = {};
const call = async (path, init = {}) => {
  const res = await fetch(API + path, { ...init, headers: { ...(init.headers ?? {}), ...auth } });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* binary */ }
  return { status: res.status, body };
};
const timed = async (label, fn) => { const t = Date.now(); const r = await fn(); console.log(`\n--- ${label} (${Date.now() - t} ms) HTTP ${r.status}`); return r; };

try {
  const postings = await (await fetch("https://api.lever.co/v0/postings/scaleway?mode=json")).json();
  const post = postings.find((p) => /Frontend/i.test(p.text)) ?? postings[0];
  const offer = { title: `Scaleway - ${post.text}`, titles: ["Scaleway", post.text, `Scaleway - ${post.text}`], text: post.descriptionPlain.slice(0, 6000) };

  await fetch(API + "/auth/register", json({ email: `t${suffix}`, password: "motdepasse123" }));
  const { token } = await (await fetch(API + "/auth/login", json({ email: `t${suffix}`, password: "motdepasse123" }))).json();
  auth = { authorization: `Bearer ${token}` };
  const put = (path, body) => call(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  await put("/profile", { firstName: "Camille", lastName: "Durand", city: "Bordeaux", phone: "0611223344", jobTitle: "Développeuse web", linkedinUrl: "https://linkedin.com/in/camille-durand",
    summary: "Étudiante en 3e année de Bachelor Développement Informatique. Je code en Python et JavaScript et je cherche une alternance.", aiEnabled: true });
  await call("/entries/import", { ...json({ entries: [
    { kind: "project", title: "Application web de gestion de stock", description: "React, API Node.js, base PostgreSQL" },
    { kind: "project", title: "Jeu mobile en 2D", description: "Unity, C#, Android" },
    { kind: "project", title: "Analyse de données de ventes", description: "Python, pandas, graphiques" },
    { kind: "project", title: "Site vitrine pour un club de sport", description: "HTML, CSS, WordPress" },
    { kind: "skill", title: "Langages", description: "Python, JavaScript, SQL" },
    { kind: "skill", title: "Outils", description: "Git, Docker, Linux" },
    { kind: "experience", title: "Stage développeur web", organization: "Agence Pixel", startDate: "2025", description: "Composants React, API REST Node.js" },
    { kind: "education", title: "Bachelor Développement Informatique", organization: "Sup de Vinci, Bordeaux", startDate: "2024", endDate: "2027" },
    { kind: "language", title: "Anglais", description: "B2" },
  ] }), headers: { "content-type": "application/json" } });

  console.log("STATUS", JSON.stringify((await call("/ai/status")).body));
  const tailor = await timed("R41 /cv/tailor", () => call("/cv/tailor", json(offer)));
  console.log(`source=${tailor.body.source} aiNote=${tailor.body.aiNote ?? "-"} titre=${tailor.body.jobTitle} lowMatch=${tailor.body.lowMatch}`);
  for (const i of tailor.body.items) console.log(`  ${i.kept ? "✔" : "✘"} [${i.kind}] ${i.title.slice(0, 36).padEnd(36)} note=${i.score} ${i.reason ?? ""}`);
  const kept = tailor.body.items.filter((i) => i.kept).map((i) => i.id);

  const sum = await timed("R42 résumé", () => call("/cv/tailor/summary", json({ title: tailor.body.jobTitle, text: offer.text, entryIds: kept })));
  console.log(" ", sum.body.summary, `\n  longueur ${sum.body.summary?.length} | warnings ${JSON.stringify(sum.body.warnings)}`);

  const info = await timed("R45 offre", () => call("/ai/offer", json(offer)));
  console.log(" ", JSON.stringify(info.body));

  const fields = await timed("R46 champs", () => call("/ai/fields", json({ fields: [
    { id: "0", label: "Adresse e-mail professionnelle" }, { id: "1", label: "Current location" }, { id: "2", label: "Lien vers votre profil LinkedIn" },
    { id: "3", label: "Pourquoi voulez-vous nous rejoindre ?" }, { id: "4", label: "Numéro de portable" }, { id: "5", label: "Nom et prénom" }] })));
  console.log(" ", JSON.stringify(fields.body));

  const pdf = Buffer.from(await (await fetch(API + "/cv/generate", { headers: auth })).arrayBuffer());
  await fetch(API + "/cv?filename=cv.pdf", { method: "PUT", headers: { ...auth, "content-type": "application/pdf" }, body: pdf });
  const an = await timed("R47 analyse du CV", () => call("/cv/analyze-ai", { method: "POST" }));
  const s = an.body?.suggestions;
  if (s) {
    console.log("  profil:", JSON.stringify(s.profile));
    for (const k of ["experiences", "projects", "educations", "skills", "languages", "interests"]) console.log(`  ${k}: ${s[k].map((e) => e.title).join(" | ")}`);
  } else console.log(" ", JSON.stringify(an.body));
  console.log("\nSTATUS fin", JSON.stringify((await call("/ai/status")).body));
} finally {
  execFileSync("docker", ["compose", "exec", "-T", "db", "sh", "-c", `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM users WHERE email LIKE '%${suffix}'"`], { stdio: "ignore" });
}
