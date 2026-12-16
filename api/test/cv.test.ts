import PDFDocument from "pdfkit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { betterReading, extractFromText, importWarnings } from "../src/cv/extract.js";
import { displayName } from "../src/cv/generate.js";
import { pdfToText } from "../src/cv/pdftotext.js";
import { createDb } from "../src/db/client.js";
import { apiUrl } from "./db/helpers.js";

const { db, pool } = createDb(apiUrl());
const app = buildApp(db);
const suffix = `@cv-${Date.now()}.test`;
let n = 0;

/** A PDF whose text layer is exactly `lines` (a CV fixture). With no lines it has no text: a "scan". */
function makePdf(lines: string[]): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.font("Helvetica").fontSize(11);
    if (!lines.length) doc.rect(50, 50, 200, 100).fill("#cccccc");
    for (const l of lines) l === "" ? doc.moveDown() : doc.text(l);
    doc.end();
  });
}
const CV_LINES = [
  "Jean DUPONT", "Développeur web full stack", "jean.dupont@example.com | 06 12 34 56 78 | Lyon",
  "linkedin.com/in/jean-dupont  github.com/jdupont", "", "EXPÉRIENCE PROFESSIONNELLE", "",
  "Développeur web — Acme SAS", "Sept 2022 – Août 2024", "- Création d'une API REST", "",
  "Stagiaire développeur | Foo Corp", "06/2021 - 08/2021", "Outil interne.", "", "FORMATION", "",
  "2020 - 2022 | Master Informatique, Université de Lyon", "COMPÉTENCES", "TypeScript, Rust",
];

type Res = { status: number; body: any; raw: Buffer; headers: Record<string, unknown> };
async function call(method: string, url: string, token?: string, payload?: unknown, headers: Record<string, string> = {}): Promise<Res> {
  const r = await app.inject({ method: method as "GET", url, payload: payload as object, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } });
  const isJson = String(r.headers["content-type"] ?? "").includes("json");
  return { status: r.statusCode, body: isJson && r.body ? JSON.parse(r.body) : null, raw: r.rawPayload, headers: r.headers };
}
const upload = (token: string, pdf: Buffer | string, filename = "cv.pdf") =>
  call("PUT", `/cv?filename=${encodeURIComponent(filename)}`, token, pdf, { "content-type": "application/pdf" });
async function signup() {
  const email = `u${n++}${suffix}`;
  const reg = await call("POST", "/auth/register", undefined, { email, password: "password123" });
  const login = await call("POST", "/auth/login", undefined, { email, password: "password123" });
  return { id: reg.body.id as string, token: login.body.token as string };
}
const cvRows = async (userId: string) => (await pool.query("SELECT filename, octet_length(data)::int AS size FROM cvs WHERE user_id = $1", [userId])).rows;
const entryRows = async (userId: string) => (await pool.query("SELECT kind, title, position FROM cv_entries WHERE user_id = $1 ORDER BY kind, position", [userId])).rows;
const profileRow = async (userId: string) => (await pool.query("SELECT first_name, phone FROM users WHERE id = $1", [userId])).rows[0];

beforeAll(() => app.ready());
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE $1", [`%${suffix}`]);
  await app.close();
  await pool.end();
});

describe("R17 CV import", () => {
  it("test_R17_pdf_is_stored_with_name_and_type_and_replaced_by_a_new_import", async () => {
    const u = await signup();
    const first = await upload(u.token, await makePdf(CV_LINES), "mon-cv.pdf");
    expect(first.status).toBe(200);
    expect(first.body.cv).toMatchObject({ filename: "mon-cv.pdf" });
    const rows = await pool.query("SELECT filename, mime_type FROM cvs WHERE user_id = $1", [u.id]);
    expect(rows.rows).toEqual([{ filename: "mon-cv.pdf", mime_type: "application/pdf" }]);
    expect((await upload(u.token, await makePdf(["Autre"]), "second.pdf")).status).toBe(200);
    expect((await cvRows(u.id)).map((r) => r.filename)).toEqual(["second.pdf"]); // one row, the old CV is gone
  });
  it("test_R17_stored_bytes_are_returned_unchanged_on_download", async () => {
    const u = await signup();
    const pdf = await makePdf(CV_LINES);
    await upload(u.token, pdf, "é cv.pdf");
    const r = await call("GET", "/cv/file", u.token);
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toBe("application/pdf");
    expect(r.raw.equals(pdf)).toBe(true);
    expect(String(r.headers["content-disposition"])).toContain("filename*=UTF-8''%C3%A9%20cv.pdf");
  });
  it("test_R17_pdf_over_5_MB_is_refused_with_413_and_the_old_cv_is_kept", async () => {
    const u = await signup();
    await upload(u.token, await makePdf(["ancien"]), "old.pdf");
    const big = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(5 * 1024 * 1024)]);
    expect((await upload(u.token, big, "big.pdf")).status).toBe(413);
    expect((await cvRows(u.id)).map((r) => r.filename)).toEqual(["old.pdf"]);
  });
  it("test_R17_a_cv_of_exactly_5_MB_is_accepted_by_the_size_rule", async () => {
    const u = await signup();
    const pdf = await makePdf(["petit"]);
    const padded = Buffer.concat([pdf, Buffer.alloc(5 * 1024 * 1024 - pdf.length, 0x0a)]); // trailing newlines: still a valid PDF
    expect(padded.length).toBe(5 * 1024 * 1024);
    expect((await upload(u.token, padded)).status).toBe(200);
  });
  it("test_R17_only_the_owner_can_read_the_cv_and_no_token_gives_401", async () => {
    const a = await signup();
    const b = await signup();
    await upload(a.token, await makePdf(CV_LINES));
    expect((await call("GET", "/cv", b.token)).status).toBe(404);
    expect((await call("GET", "/cv/file", b.token)).status).toBe(404);
    for (const [m, url] of [["GET", "/cv"], ["GET", "/cv/file"], ["PUT", "/cv"], ["GET", "/cv/generate"], ["POST", "/cv/generate"], ["GET", "/entries"], ["POST", "/entries/import"]]) {
      expect((await call(m, url)).status, `${m} ${url}`).toBe(401);
    }
  });
});

describe("R18 / R18b extraction", () => {
  it("test_R18_proposals_come_back_from_a_real_pdf_and_nothing_is_saved", async () => {
    const u = await signup();
    const r = await upload(u.token, await makePdf(CV_LINES));
    const s = r.body.suggestions;
    expect(s.profile).toMatchObject({
      firstName: "Jean", lastName: "Dupont", email: "jean.dupont@example.com", phone: "06 12 34 56 78",
      linkedinUrl: "https://linkedin.com/in/jean-dupont", websiteUrl: "https://github.com/jdupont",
    });
    expect(s.experiences).toHaveLength(2);
    expect(s.experiences[0]).toMatchObject({ title: "Développeur web", organization: "Acme SAS", startDate: "Sept 2022", endDate: "Août 2024" });
    expect(s.experiences[1]).toMatchObject({ title: "Stagiaire développeur", organization: "Foo Corp", startDate: "06/2021", endDate: "08/2021" });
    expect(s.educations[0]).toMatchObject({ title: "Master Informatique", organization: "Université de Lyon", startDate: "2020", endDate: "2022" });
    expect(await entryRows(u.id)).toEqual([]); // no entry saved
    expect((await profileRow(u.id)).first_name).toBeNull(); // profile untouched
  });
  it("test_R18_text_is_read_by_pdftotext_in_utf8", async () => {
    expect(await pdfToText(await makePdf(["Développeur à Évry — €"]))).toContain("Développeur à Évry");
  });
  it("test_R18_name_phone_and_links_variants", () => {
    const s = extractFromText("DUPONT Jean\nContact\n+33 (0)6 12 34 56 78\nhttps://www.linkedin.com/in/jean-dupont/\nhttps://github.com/jdupont/repo\nmarie@x.fr");
    expect(s.profile).toMatchObject({ firstName: "Jean", lastName: "Dupont", phone: "+33 (0)6 12 34 56 78", email: "marie@x.fr" });
    expect(s.profile.linkedinUrl).toBe("https://www.linkedin.com/in/jean-dupont");
    expect(s.profile.websiteUrl).toBe("https://github.com/jdupont");
    expect(extractFromText("JEAN DUPONT\n").profile).toMatchObject({ firstName: "Jean", lastName: "Dupont" });
    expect(extractFromText("MARIE-CLAIRE LE GALL\n").profile).toMatchObject({ firstName: "Marie-Claire", lastName: "Le Gall" });
    expect(extractFromText("Développeur web\nJean Dupont\n").profile.lastName).toBe("Dupont"); // job title line is skipped
  });
  it("test_R18_date_first_layout_and_year_inside_a_sentence", () => {
    const s = extractFromText(
      "Expériences professionnelles\n2022 - Présent\nIngénieur logiciel\nGlobex\nLancement du produit en 2021.\nMentorat.\n2019 - 2022\nDéveloppeur\nInitech\nRefonte.\n",
    );
    expect(s.experiences).toHaveLength(2); // "en 2021" is prose, not a new entry
    expect(s.experiences[0]).toMatchObject({ title: "Ingénieur logiciel", organization: "Globex", startDate: "2022", endDate: "Présent" });
    expect(s.experiences[0].description).toBe("Lancement du produit en 2021.\nMentorat.");
    expect(s.experiences[1]).toMatchObject({ title: "Développeur", organization: "Initech" });
  });
  it("test_R18_entries_are_split_even_when_pdftotext_drops_blank_lines", () => {
    const before = extractFromText("Expérience\nDev A — Acme\n2020 - 2022\n- Tâche 1\nDev B | Foo\n2018 - 2020\n- Tâche 2\n");
    expect(before.experiences.map((e) => [e.title, e.organization, e.startDate])).toEqual([["Dev A", "Acme", "2020"], ["Dev B", "Foo", "2018"]]);
    expect(before.experiences[0].description).toBe("- Tâche 1");
    const after = extractFromText("Expérience\n2020 - 2022\nDev A — Acme\nCréation d'une API\n2018 - 2020\nDev B\nFoo\nRefonte\n");
    expect(after.experiences.map((e) => [e.title, e.organization, e.description])).toEqual([["Dev A", "Acme", "Création d'une API"], ["Dev B", "Foo", "Refonte"]]);
  });
  it("test_R18_title_line_then_type_company_and_date_line_with_periods_and_remarks", () => {
    // Layout seen on a real two-column CV: "Title" / "Type — Company | period" / bullets.
    const s = extractFromText([
      "Expériences professionnelles",
      "Employé polyvalent", "Job étudiant — Magasin A, Ville | Depuis septembre 2026 (en cours)",
      "Employé de rayon", "CDD — Magasin B, Ville | 2026, 3 mois",
      "Support informatique", "Stage de découverte — Ministère X, Paris | 2025, 2 semaines",
      "• Installation de postes", "• Assistance aux utilisateurs",
      "Projets", "Un projet", "Projet personnel | 2026",
      "Formation", "Bachelor Informatique", "École Y, Bordeaux | 2024 – 2027 (entrée en 3e année)",
      "Bac général — Mathématiques", "Lycée Z, Ville | 2021 – 2024",
    ].join("\n"));
    expect(s.experiences.map((e) => [e.title, e.organization, e.startDate, e.endDate])).toEqual([
      ["Employé polyvalent", "Job étudiant — Magasin A, Ville", "septembre 2026", "en cours"],
      ["Employé de rayon", "CDD — Magasin B, Ville", "2026, 3 mois", null],
      ["Support informatique", "Stage de découverte — Ministère X, Paris", "2025, 2 semaines", null],
    ]);
    expect(s.experiences[2].description).toBe("- Installation de postes\n- Assistance aux utilisateurs");
    expect(s.educations.map((e) => [e.title, e.organization, e.startDate, e.endDate, e.description])).toEqual([
      ["Bachelor Informatique", "École Y, Bordeaux", "2024", "2027", "entrée en 3e année"],
      ["Bac général — Mathématiques", "Lycée Z, Ville", "2021", "2024", null],
    ]);
  });
  it("test_R18_two_column_cv_keeps_the_sidebar_out_of_the_experiences", async () => {
    // Sidebar (skills) is drawn first, then the main column: content order keeps them apart, reading order mixes them.
    const pdf = await new Promise<Buffer>((resolve) => {
      const doc = new PDFDocument({ size: "A4", margin: 40 });
      const chunks: Buffer[] = [];
      doc.on("data", (c: Buffer) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      const col = (x: number, lines: string[]) => lines.forEach((l, i) => doc.text(l, x, 100 + i * 22, { lineBreak: false }));
      doc.fontSize(11).text("Jean DUPONT", 40, 40);
      col(40, ["COMPÉTENCES", "Langages", "Python, Go", "Front-end", "React", "Bases de données", "MySQL"]);
      col(230, ["EXPÉRIENCES PROFESSIONNELLES", "Développeur", "Stage — Acme, Lyon | 2025, 3 mois", "Technicien", "CDD — Foo, Paris | 2024, 2 mois", "FORMATION", "Licence Info", "Univ X, Lyon | 2021 – 2024"]);
      doc.end();
    });
    const u = await signup();
    const s = (await upload(u.token, pdf)).body.suggestions;
    expect(s.experiences.map((e: any) => e.title)).toEqual(["Développeur", "Technicien"]);
    expect(s.educations.map((e: any) => e.title)).toEqual(["Licence Info"]);
    expect(s.experiences[0]).toMatchObject({ organization: "Stage — Acme, Lyon", startDate: "2025, 3 mois" });
  });
  it("test_R18_summary_projects_skills_languages_and_interests_from_a_real_layout", () => {
    // Text order of a two-column CV read with pdftotext -raw (invented content).
    const s = extractFromText([
      "MARIE MARTIN", "COORDONNÉES", "Tél. : 06 11 22 33 44", "COMPÉTENCES",
      "Langages", "Python, Go, SQL,", "Rust", "Front-end", "React, Vue",
      "Intelligence artificielle", "Réseau de neurones avec PyTorch,", "ONNX ; LLM en", "local (Ollama)",
      "Outils", "Git, Docker",
      "SAVOIR-ÊTRE", "• Autonomie", "LANGUES", "• Anglais : B2", "• Allemand - A1", "• Espagnol (courant)",
      "CENTRES D'INTÉRÊT", "• Lecture", "• Escalade, Cinéma",
      "PROFIL", "Étudiante en informatique,", "à la recherche d'une alternance.",
      "PROJETS", "Application de météo", "Projet personnel | 2025 | démo : exemple.fr/meteo", "• API en Go", "• Interface React",
      "Jeu de plateforme", "Projet d'école | 2 semaines", "• Chef de projet",
      "EXPÉRIENCES PROFESSIONNELLES", "Vendeuse", "CDD — Boutique X, Lyon | 2024, 2 mois",
    ].join("\n"));
    expect(s.profile.summary).toBe("Étudiante en informatique, à la recherche d'une alternance.");
    expect(s.skills.map((e) => [e.title, e.description])).toEqual([
      ["Langages", "Python, Go, SQL, Rust"], ["Front-end", "React, Vue"],
      ["Intelligence artificielle", "Réseau de neurones avec PyTorch, ONNX ; LLM en local (Ollama)"], ["Outils", "Git, Docker"],
    ]);
    expect(s.languages.map((e) => [e.title, e.description])).toEqual([["Anglais", "B2"], ["Allemand", "A1"], ["Espagnol", "courant"]]);
    expect(s.interests.map((e) => e.title)).toEqual(["Lecture", "Escalade", "Cinéma"]);
    expect(s.projects.map((e) => [e.title, e.organization, e.startDate])).toEqual([["Application de météo", "Projet personnel", "2025"], ["Jeu de plateforme", "Projet d'école · 2 semaines", null]]);
    expect(s.projects[0].description).toBe("démo : exemple.fr/meteo\n- API en Go\n- Interface React");
    expect(s.experiences.map((e) => e.title)).toEqual(["Vendeuse"]); // the soft-skills section is ignored, nothing leaks into it
  });
  it("test_R18_bullets_wrapped_by_the_pdf_are_joined_back_into_one_bullet", () => {
    const s = extractFromText([
      "Projets", "Mon projet", "Projet personnel | 2026",
      "• Données enregistrées moi-même et petit réseau de neurones entraîné en", "Python (PyTorch) : 99,2 % de réussite",
      "• Rapport sur les menaces IoT et contre-", "mesures (segmentation réseau)", "• Une puce courte",
    ].join("\n"));
    expect(s.projects[0].description).toBe([
      "- Données enregistrées moi-même et petit réseau de neurones entraîné en Python (PyTorch) : 99,2 % de réussite",
      "- Rapport sur les menaces IoT et contre-mesures (segmentation réseau)", "- Une puce courte",
    ].join("\n"));
  });
  it("test_R18_word_style_cv_capitals_titles_wrapped_headings_urls_and_name_order", () => {
    // Shape of a CV exported from Word (invented content): names in capitals, URLs and headings broken over two lines.
    const s = extractFromText([
      "DURAND CAMILLE", "CAMILLE.DURAND@EXEMPLE.FR", "0611223344", "https://www.linkedin.com/in/camille-", "durand/", "https://camilledurand.monsite.", "fr/",
      "COMPETENCES", "• Python", "• SQL", "PROFESSIONNELLES", "• TRAVAIL D’EQUIPE", "• CREATIF",
      "LANGUES", "Anglais B2", "CENTRES D’INTERETS", "Sport", "Jeux de Rôles",
      "OBJECTIFS", "Etudiante en Bachelor 3, je cherche une alternance", "pour l’année.",
      "PROJETS TECHNIQUES (ECOLE)", "ALPHA", "Création d’un jeu en 3d en 6 mois", "Equipe de dev : 5 Programmeurs", "BETA", "Création d’une application mobile en 2 mois",
      "EXPERIENCE", "ACTIONS DE BENEVOLAT", "Association X, Ville (2023)", "Accompagnement d'enfants.", "MISE EN PLACE DE POSTE INFORMATIQUE", "Société Y, Mission d'intérim (Octobre 2025)", "Mise en place de postes.",
      "FORMATION", "DEVELOPPEUR FULLSTACK", "Ecole A / Bordeaux", "BTS SYSTEME INFORMATIQUE NUMERIQUE ET", "RESEAUX", "Lycée B / Limoges", "BACCALAUREAT SCIENTIFIQUE", "Lycée C / Périgueux",
    ].join("\n"));
    expect(s.profile).toMatchObject({
      firstName: "Camille", lastName: "Durand", email: "camille.durand@exemple.fr", phone: "0611223344",
      linkedinUrl: "https://www.linkedin.com/in/camille-durand", websiteUrl: "https://camilledurand.monsite.fr/",
    });
    expect(s.profile.summary).toBe("Etudiante en Bachelor 3, je cherche une alternance pour l’année.");
    expect(s.skills.map((e) => [e.title, e.description])).toEqual([["Compétences", "Python, SQL, TRAVAIL D’EQUIPE, CREATIF"]]);
    expect(s.languages.map((e) => [e.title, e.description])).toEqual([["Anglais", "B2"]]);
    expect(s.interests.map((e) => e.title)).toEqual(["Sport", "Jeux de Rôles"]);
    expect(s.projects.map((e) => e.title)).toEqual(["ALPHA", "BETA"]);
    expect(s.projects[0].description).toBe("Création d’un jeu en 3d en 6 mois\nEquipe de dev : 5 Programmeurs");
    expect(s.experiences.map((e) => [e.title, e.organization, e.startDate])).toEqual([
      ["ACTIONS DE BENEVOLAT", "Association X, Ville", "2023"], ["MISE EN PLACE DE POSTE INFORMATIQUE", "Société Y, Mission d'intérim", "Octobre 2025"]]);
    expect(s.educations.map((e) => [e.title, e.organization])).toEqual([
      ["DEVELOPPEUR FULLSTACK", "Ecole A / Bordeaux"], ["BTS SYSTEME INFORMATIQUE NUMERIQUE ET RESEAUX", "Lycée B / Limoges"], ["BACCALAUREAT SCIENTIFIQUE", "Lycée C / Périgueux"]]);
  });
  it("test_R18_capitals_headings_with_extra_words_are_headings_but_a_capitals_job_title_is_not", () => {
    const s = extractFromText("EXPERIENCES PROFESSIONNELLES\nDEVELOPPEUR WEB\nAcme | 2022 - 2024\nPROJETS ACADEMIQUES\nUn projet\nProjet d'école | 2023\nCENTRES D'INTERETS\nLecture");
    expect(s.experiences.map((e) => e.title)).toEqual(["DEVELOPPEUR WEB"]);
    expect(s.projects.map((e) => e.title)).toEqual(["Un projet"]);
    expect(s.interests.map((e) => e.title)).toEqual(["Lecture"]);
  });
  it("test_R18_city_from_a_labelled_line_a_postal_code_or_an_address", () => {
    const city = (...lines: string[]) => extractFromText(["MARIE MARTIN", ...lines].join("\n")).profile.city;
    expect(city("COORDONNÉES", "Tél. : 06 11 22 33 44", "Ville : Bordeaux")).toBe("Bordeaux");
    expect(city("Localisation : Paris, France")).toBe("Paris");
    expect(city("Ville : Lyon 3e")).toBe("Lyon");
    expect(city("Ville : BORDEAUX (33)")).toBe("Bordeaux");
    expect(city("Adresse : 12 rue de la Paix, 69003 Lyon")).toBe("Lyon");
    expect(city("Adresse : 12 rue de la Paix, Nantes")).toBe("Nantes");
    expect(city("marie@x.fr", "33000 BORDEAUX")).toBe("Bordeaux");
    expect(city("12 avenue Foch 75116 Paris")).toBe("Paris");
    expect(city("Ville : Saint-Jean-de-Luz")).toBe("Saint-Jean-de-Luz");
  });
  it("test_R18_city_is_not_invented_a_postal_code_far_down_the_cv_or_a_phone_number_is_not_a_city", () => {
    const city = (...lines: string[]) => extractFromText(lines.join("\n")).profile.city;
    expect(city("MARIE MARTIN", "0611223344", "marie@x.fr")).toBeUndefined();
    expect(city("MARIE MARTIN", "Ville : 75008")).toBeUndefined();
    const filler = Array.from({ length: 30 }, (_, i) => `Ligne ${i}`);
    expect(city("MARIE MARTIN", ...filler, "Stage chez Acme, 75008 Paris")).toBeUndefined();
  });
  it("test_R18_skills_given_as_a_bullet_list_or_inline_pairs", () => {
    expect(extractFromText("Compétences\n• Python\n• Go\n• SQL").skills).toEqual([{ title: "Compétences", organization: null, startDate: null, endDate: null, description: "Python, Go, SQL" }]);
    expect(extractFromText("Skills\nLanguages : Python, Go\nTools : Git").skills.map((e) => [e.title, e.description])).toEqual([["Languages", "Python, Go"], ["Tools", "Git"]]);
  });
  it("test_R18_education_without_dates_gives_one_entry_per_line", () => {
    const s = extractFromText("Études\nMaster Informatique, Université Paris\nBaccalauréat scientifique, Lycée Hugo\n");
    expect(s.educations.map((e) => e.title)).toEqual(["Master Informatique", "Baccalauréat scientifique"]);
  });
  it("test_R18_content_after_another_section_is_not_taken_for_an_experience", () => {
    const s = extractFromText("Expérience\nDev — Acme\n2020 - 2021\nCompétences\nPython 2019 - 2020\nLangues\nAnglais\n");
    expect(s.experiences.map((e) => e.title)).toEqual(["Dev"]);
  });
  it("test_R18_phone_in_brackets_is_complete_and_unusual_dates_are_read", () => {
    expect(extractFromText("Jean Dupont\n(+33) 6.12.34.56.78\n").profile.phone).toBe("+33 6.12.34.56.78");
    expect(extractFromText("Jean Dupont\n(+33) 6 12 34 56 78\n").profile.phone).toBe("+33 6 12 34 56 78");
    const s = extractFromText(
      ["EXPÉRIENCE", "Dev web – Acme", "été 2022 à l'automne 2023", "Stagiaire – Beta", "'19-'21", "Barman – Chez Paulo", "2018 / 2019", "Livreur – Zeta", "03.2017 – 05.2017"].join("\n"),
    );
    expect(s.experiences.map((e) => [e.title, e.startDate, e.endDate])).toEqual([
      ["Dev web", "été 2022", "l'automne 2023"], ["Stagiaire", "'19", "'21"], ["Barman", "2018", "2019"], ["Livreur", "03.2017", "05.2017"],
    ]);
    const edu = extractFromText(["FORMATION", "Bac S – Lycée Montaigne", "promo 2018"].join("\n")).educations;
    expect(edu).toHaveLength(1);
    expect(edu[0]).toMatchObject({ title: "Bac S", endDate: null, startDate: "2018" });
  });
  it("test_R18_closing_bracket_of_a_postcode_next_to_a_date_is_kept", () => {
    const s = extractFromText(
      ["EXPÉRIENCES PROFESSIONNELLES", "STAGE de 2e année (6 semaines)", "2026 Acme Bourran (47320)", "Création d'un site.", "Développeur - Beta", "2025 Campus Saint-Gaudens (31800)"].join("\n"),
    );
    expect(s.experiences.map((e) => e.organization)).toEqual(["Acme Bourran (47320)", "Campus Saint-Gaudens (31800)"]);
    expect(s.experiences[0].title).toBe("STAGE de 2e année (6 semaines)");
  });
  it("test_R53_name_written_on_two_lines_is_found_without_taking_a_city_for_a_name", () => {
    const cv = (...head: string[]) => extractFromText([...head, "EXPÉRIENCE", "Dev web – Acme", "2022 – 2023"].join("\n")).profile;
    expect(cv("Camille", "DURAND", "camille.durand@mail.fr")).toMatchObject({ firstName: "Camille", lastName: "Durand" });
    expect(cv("MARTIN", "Léa", "lea.martin@mail.fr")).toMatchObject({ firstName: "Léa", lastName: "Martin" });
    expect(cv("Hugo", "Berthonneau", "hb@mail.fr")).toMatchObject({ firstName: "Hugo", lastName: "Berthonneau" }); // the address does not hold the name, but the two first lines are one word each
    expect(cv("Bordeaux", "FRANCE", "x@y.fr").firstName).toBeUndefined();
    expect(cv("Paris", "France", "x@y.fr").firstName).toBeUndefined();
  });
  it("test_R53_qualified_capital_headings_open_their_section", () => {
    const s = extractFromText(
      ["RELATED EXPERIENCE", "Développeur web – Acme", "2022 – 2023", "ENGINEERING EXPERIENCE", "Stagiaire – Beta", "2021", "LANGUAGE SKILLS", "Français", "Anglais B2"].join("\n"),
    );
    expect(s.experiences.map((e) => e.title)).toEqual(["Développeur web", "Stagiaire"]);
    expect(s.languages.map((l) => l.title)).toEqual(["Français", "Anglais"]);
  });
  it("test_R53_letter_spaced_headings_are_read_and_an_unknown_one_still_ends_the_previous_section", () => {
    const s = extractFromText(
      ["jean.dupont@mail.fr", "E X P E R I E N C E S", "Dev web – Acme", "2022 – 2023", "C O N TA C T", "07 00 00 00 00", "PA R C O U R S A C A D E M I Q U E", "Licence informatique – Université", "2019 – 2022", "T E R R A I N", "Ville de Pau"].join("\n"),
    );
    expect(s.experiences.map((e) => e.title)).toEqual(["Dev web"]);
    expect(s.educations.map((e) => e.title)).toEqual(["Licence informatique"]);
  });
  it("test_R53_the_reading_that_finds_more_is_kept_and_a_tie_keeps_the_content_order", () => {
    const withName = extractFromText(["Camille Durand", "camille@mail.fr", "EXPÉRIENCE", "Dev – Acme", "2022 – 2023"].join("\n"));
    const noName = extractFromText(["camille@mail.fr", "EXPÉRIENCE", "Dev – Acme", "2022 – 2023", "Testeur – Beta", "2021"].join("\n"));
    expect(betterReading(noName, withName)).toBe(withName); // the name outweighs one more entry
    expect(betterReading(withName, noName)).toBe(withName);
    const same = extractFromText(["Camille Durand", "camille@mail.fr", "EXPÉRIENCE", "Dev – Acme", "2022 – 2023"].join("\n"));
    expect(betterReading(withName, same)).toBe(withName); // tie: content order
    const empty = extractFromText("rien");
    expect(betterReading(empty, withName)).toBe(withName);
    expect(betterReading(withName, empty)).toBe(withName);
  });
  it("test_R53_a_soft_hyphen_between_two_dates_is_a_range_and_inside_a_word_it_disappears", () => {
    const s = extractFromText(
      ["Work Experience", "Acme Inc. Seoul, S.Korea", "DevOps Engineer Sep. 2023 \u00AD Mar. 2024", "• Led a high\u00ADimpact migration.", "Beta Inc. Paris, France", "Site Reliability Engineer Mar. 2021 \u00AD Jun. 2023", "• Built things."].join("\n"),
    );
    expect(s.experiences.map((e) => [e.title, e.startDate, e.endDate])).toEqual([["DevOps Engineer", "Sep. 2023", "Mar. 2024"], ["Site Reliability Engineer", "Mar. 2021", "Jun. 2023"]]);
    expect(s.experiences[0].description).toContain("high-impact".replace("-", ""));
    // "Company, City" above "Position  dates": the company belongs to the entry below it, even after the bullets of the entry above.
    expect(s.experiences.map((e) => e.organization)).toEqual(["Acme Inc. Seoul, S.Korea", "Beta Inc. Paris, France"]);
    expect(s.experiences[0].description).not.toContain("Beta");
  });
  it("test_R53_awards_writing_and_open_source_headings_end_the_experience_section", () => {
    const s = extractFromText(
      ["Work Experience", "Acme Inc. Seoul, Korea", "Engineer Sep. 2023 - Mar. 2024", "• Built things.", "Honors & Awards", "2nd Place | Contest", "2021", "Open Source", "Contributor – Project", "2019", "Writing", "A post", "2018"].join("\n"),
    );
    expect(s.experiences.map((e) => e.title)).toEqual(["Engineer"]);
  });
  it("test_R53_a_phrase_made_of_single_letters_is_not_a_heading", () => {
    const s = extractFromText(["EXPÉRIENCE", "Dev web – Acme", "2022 – 2023", "a b c d e f g"].join("\n"));
    expect(s.experiences).toHaveLength(1);
  });
  it("test_R48_no_name_and_no_experience_warnings_only_when_something_else_was_read", () => {
    const warn = (...l: string[]) => { const raw = l.join("\n"); return importWarnings(raw, extractFromText(raw)); };
    expect(warn("jean@mail.fr", "FORMATION", "Licence – Université", "2019 – 2022")).toEqual(["no_name"]);
    expect(warn("Jean Dupont", "jean@mail.fr", "FORMATION", "Licence – Université", "2019 – 2022", "Mon expérience en entreprise", "Dev – Acme")).toEqual(["no_experience"]);
    expect(warn("Bonjour, je cherche un stage.")).toEqual(["nothing_found"]);
    expect(warn("Jean Dupont", "jean@mail.fr", "FORMATION", "Licence – Université", "2019 – 2022")).toEqual([]);
  });
  it("test_R18_short_description_line_is_not_a_new_entry_and_name_is_found_below_a_sidebar", () => {
    const s = extractFromText(
      ["jean.dupont@mail.fr", "06 12 34 56 78", "COMPÉTENCES", "Python", "SQL", "Docker", "LANGUES", "Français", "Anglais", "Jean DUPONT", "EXPÉRIENCE", "Développeur web – Acme", "Septembre 2022 – Juin 2023", "API REST."].join("\n"),
    );
    expect(s.experiences).toHaveLength(1);
    expect(s.experiences[0].description).toBe("API REST.");
    expect(s.profile).toMatchObject({ firstName: "Jean", lastName: "Dupont" });
    expect(s.languages.map((l) => l.title)).toEqual(["Français", "Anglais"]); // the name is not a language
    // Not invented: a capitalised line far down that has nothing to do with the e-mail address is not a name.
    const lines = ["x@y.fr", ...Array(9).fill("texte"), "Marie Curie"];
    expect(extractFromText(lines.join("\n")).profile.firstName).toBeUndefined();
  });
  it("test_R48_import_tells_the_user_when_the_reading_was_weak", async () => {
    const u = await signup();
    const scan = await upload(u.token, await makePdf([]));
    expect(scan.body.warnings).toEqual(["no_text"]);
    const prose = await upload(u.token, await makePdf(["Bonjour, je cherche un stage.", "Mon mail est jean@mail.fr"]));
    expect(prose.body.warnings).toEqual(["nothing_found"]);
    const good = await upload(u.token, await makePdf(CV_LINES));
    expect(good.body.warnings).toEqual([]);
    const many = ["Jean Dupont", "EXPÉRIENCE", ...Array.from({ length: 40 }, (_, i) => `Poste ${i} – Société ${i}\n${2000 + (i % 20)} – ${2001 + (i % 20)}`)];
    const big = await upload(u.token, await makePdf(many.flatMap((l) => l.split("\n"))));
    expect(big.body.suggestions.experiences).toHaveLength(30);
    expect(big.body.warnings).toEqual(["entries_truncated"]);
  });
  it("test_R18b_scan_without_text_gives_empty_proposals_not_an_error", async () => {
    const u = await signup();
    const r = await upload(u.token, await makePdf([]));
    expect(r.status).toBe(200);
    expect(r.body.suggestions).toEqual({ profile: {}, experiences: [], educations: [], projects: [], skills: [], languages: [], interests: [] });
    expect(await cvRows(u.id)).toHaveLength(1); // the CV itself is still stored
  });
  it("test_R18b_pdf_without_known_section_gives_empty_entries", async () => {
    const u = await signup();
    const r = await upload(u.token, await makePdf(["Lettre à qui de droit.", "Bonjour."]));
    expect(r.status).toBe(200);
    expect(r.body.suggestions.experiences).toEqual([]);
    expect(r.body.suggestions.educations).toEqual([]);
  });
  it("test_R18b_file_that_is_not_a_readable_pdf_gives_400_and_keeps_the_old_cv", async () => {
    const u = await signup();
    await upload(u.token, await makePdf(["ancien"]), "old.pdf");
    expect((await upload(u.token, Buffer.from("just text"), "x.pdf")).status).toBe(400);
    expect((await upload(u.token, Buffer.alloc(0), "x.pdf")).status).toBe(400);
    expect((await upload(u.token, Buffer.from("%PDF-1.4\ngarbage that is not a pdf"), "x.pdf")).status).toBe(400);
    expect((await cvRows(u.id)).map((r) => r.filename)).toEqual(["old.pdf"]);
  });
  it("test_R18b_other_content_types_are_refused", async () => {
    const u = await signup();
    const r = await call("PUT", "/cv", u.token, Buffer.from("%PDF-1.4"), { "content-type": "image/png" });
    expect(r.status).toBe(415);
    expect(await cvRows(u.id)).toEqual([]);
  });
});

describe("R16 experiences and educations", () => {
  const entry = (over: object = {}) => ({ kind: "experience", title: "Dev", organization: "Acme", startDate: "2022", endDate: "2024", description: "API", ...over });

  it("test_R16_create_list_update_delete_in_order", async () => {
    const u = await signup();
    const a = (await call("POST", "/entries", u.token, entry({ title: "A" }))).body;
    const b = (await call("POST", "/entries", u.token, entry({ title: "B" }))).body;
    await call("POST", "/entries", u.token, entry({ kind: "education", title: "E" }));
    expect([a.position, b.position]).toEqual([0, 1]);
    expect((await call("GET", "/entries", u.token)).body.map((e: any) => e.title)).toEqual(["E", "A", "B"]); // by kind, then position
    const upd = await call("PUT", `/entries/${a.id}`, u.token, { title: "A2", organization: "", description: null });
    expect(upd.body).toMatchObject({ title: "A2", organization: null, startDate: null, kind: "experience", position: 0 });
    expect((await call("DELETE", `/entries/${b.id}`, u.token)).status).toBe(204);
    expect((await entryRows(u.id)).map((e) => e.title)).toEqual(["E", "A2"]);
  });
  it("test_R16_reorder_changes_the_order_and_refuses_an_incomplete_or_foreign_list", async () => {
    const u = await signup();
    const other = await signup();
    const ids = [] as string[];
    for (const t of ["A", "B", "C"]) ids.push((await call("POST", "/entries", u.token, entry({ title: t }))).body.id);
    const foreign = (await call("POST", "/entries", other.token, entry({ title: "X" }))).body.id;
    expect((await call("PUT", "/entries/order", u.token, { kind: "experience", ids: [ids[2], ids[0], ids[1]] })).status).toBe(204);
    expect((await call("GET", "/entries", u.token)).body.map((e: any) => e.title)).toEqual(["C", "A", "B"]);
    expect((await call("PUT", "/entries/order", u.token, { kind: "experience", ids: [ids[0], ids[1]] })).status).toBe(400);
    expect((await call("PUT", "/entries/order", u.token, { kind: "experience", ids: [ids[0], ids[1], foreign] })).status).toBe(400);
    expect((await call("PUT", "/entries/order", u.token, { kind: "experience", ids: [ids[0], ids[0], ids[1]] })).status).toBe(400);
    expect((await call("GET", "/entries", u.token)).body.map((e: any) => e.title)).toEqual(["C", "A", "B"]);
  });
  it("test_R16_invalid_input_gives_400_and_nothing_is_written", async () => {
    const u = await signup();
    for (const bad of [entry({ title: "   " }), entry({ kind: "hobby" }), entry({ title: "x".repeat(201) }), { ...entry(), extra: 1 }, entry({ description: "x".repeat(2001) })]) {
      expect((await call("POST", "/entries", u.token, bad)).status).toBe(400);
    }
    expect(await entryRows(u.id)).toEqual([]);
  });
  it("test_R16_another_user_cannot_change_or_delete_an_entry_404", async () => {
    const a = await signup();
    const b = await signup();
    const id = (await call("POST", "/entries", a.token, entry())).body.id;
    expect((await call("PUT", `/entries/${id}`, b.token, { title: "hack" })).status).toBe(404);
    expect((await call("DELETE", `/entries/${id}`, b.token)).status).toBe(404);
    expect((await call("GET", "/entries", b.token)).body).toEqual([]);
    expect((await entryRows(a.id)).map((e) => e.title)).toEqual(["Dev"]);
  });
  it("test_R18_validated_proposals_are_imported_all_together_or_not_at_all", async () => {
    const u = await signup();
    await call("POST", "/entries", u.token, entry({ title: "Existing" }));
    const ok = await call("POST", "/entries/import", u.token, { entries: [entry({ title: "I1" }), entry({ kind: "education", title: "I2" }), entry({ title: "I3" })] });
    expect(ok.status).toBe(201);
    expect((await entryRows(u.id)).map((e) => `${e.kind}:${e.title}:${e.position}`)).toEqual(["education:I2:0", "experience:Existing:0", "experience:I1:1", "experience:I3:2"]);
    const bad = await call("POST", "/entries/import", u.token, { entries: [entry({ title: "J1" }), entry({ title: " " })] });
    expect(bad.status).toBe(400);
    expect((await entryRows(u.id)).map((e) => e.title)).not.toContain("J1");
    expect((await call("POST", "/entries/import", u.token, { entries: [] })).status).toBe(400);
  });
  it("test_R18_replace_removes_existing_entries_of_the_imported_kinds_only_and_restarts_positions", async () => {
    const u = await signup();
    await call("POST", "/entries/import", u.token, { entries: [entry({ title: "Old exp 1" }), entry({ title: "Old exp 2" }), entry({ kind: "education", title: "Old edu" })] });
    const r = await call("POST", "/entries/import", u.token, { replace: true, entries: [entry({ title: "New exp" })] });
    expect(r.status).toBe(201);
    expect((await entryRows(u.id)).map((e) => `${e.kind}:${e.title}:${e.position}`)).toEqual(["education:Old edu:0", "experience:New exp:0"]);
  });
  it("test_R18_replace_is_atomic_a_refused_import_deletes_nothing", async () => {
    const u = await signup();
    await call("POST", "/entries/import", u.token, { entries: [entry({ title: "Keep me" })] });
    const bad = await call("POST", "/entries/import", u.token, { replace: true, entries: [entry({ title: "New" }), entry({ title: " " })] });
    expect(bad.status).toBe(400);
    expect((await entryRows(u.id)).map((e) => e.title)).toEqual(["Keep me"]);
  });
  it("test_R18_replace_never_touches_another_users_entries", async () => {
    const a = await signup();
    const b = await signup();
    await call("POST", "/entries", b.token, entry({ title: "B entry" }));
    await call("POST", "/entries/import", a.token, { replace: true, entries: [entry({ title: "A entry" })] });
    expect((await entryRows(b.id)).map((e) => e.title)).toEqual(["B entry"]);
  });
  it("test_R18_without_replace_validated_entries_are_appended", async () => {
    const u = await signup();
    await call("POST", "/entries/import", u.token, { entries: [entry({ title: "One" })] });
    await call("POST", "/entries/import", u.token, { replace: false, entries: [entry({ title: "Two" })] });
    expect((await entryRows(u.id)).map((e) => `${e.title}:${e.position}`)).toEqual(["One:0", "Two:1"]);
  });
  it("test_R16_projects_skills_languages_and_interests_are_stored_as_ordered_lists", async () => {
    const u = await signup();
    for (const e of [entry({ kind: "project", title: "P1" }), entry({ kind: "skill", title: "Langages", organization: null, description: "Python, Go" }),
      entry({ kind: "language", title: "Anglais", description: "B2" }), entry({ kind: "interest", title: "Lecture" }), entry({ kind: "skill", title: "Outils", description: "Git" })]) {
      expect((await call("POST", "/entries", u.token, e)).status).toBe(201);
    }
    expect((await entryRows(u.id)).map((e) => `${e.kind}:${e.title}:${e.position}`)).toEqual([
      "interest:Lecture:0", "language:Anglais:0", "project:P1:0", "skill:Langages:0", "skill:Outils:1"]);
    const skills = (await call("GET", "/entries", u.token)).body.filter((e: any) => e.kind === "skill");
    expect((await call("PUT", "/entries/order", u.token, { kind: "skill", ids: [skills[1].id, skills[0].id] })).status).toBe(204);
    expect((await call("GET", "/entries", u.token)).body.filter((e: any) => e.kind === "skill").map((e: any) => e.title)).toEqual(["Outils", "Langages"]);
  });
  it("test_R16_profile_summary_is_saved_read_back_and_limited_to_1500_characters", async () => {
    const u = await signup();
    expect((await call("PUT", "/profile", u.token, { summary: "  Étudiant motivé.  " })).body.summary).toBe("Étudiant motivé.");
    expect((await call("GET", "/profile", u.token)).body.summary).toBe("Étudiant motivé.");
    expect((await call("PUT", "/profile", u.token, { summary: "x".repeat(1501) })).status).toBe(400);
    expect((await call("PUT", "/profile", u.token, { summary: "x".repeat(1500) })).status).toBe(200);
    expect((await call("PUT", "/profile", u.token, { summary: "" })).body.summary).toBeNull();
  });
  it("test_R16_deleting_the_user_deletes_the_entries_and_the_cv", async () => {
    const u = await signup();
    await call("POST", "/entries", u.token, entry());
    await upload(u.token, await makePdf(["x"]));
    await pool.query("DELETE FROM users WHERE id = $1", [u.id]);
    expect(await entryRows(u.id)).toEqual([]);
    expect(await cvRows(u.id)).toEqual([]);
  });
});

describe("R19 CV generation", () => {
  async function filledUser() {
    const u = await signup();
    await call("PUT", "/profile", u.token, { firstName: "Jean", lastName: "Dupont", phone: "06 12 34 56 78", city: "Lyon", jobTitle: "Développeur web" });
    await call("POST", "/entries", u.token, { kind: "experience", title: "Développeur", organization: "Acme", startDate: "2022", endDate: "2024", description: "- API REST\n- Émoji 🎉 ignoré" });
    await call("POST", "/entries", u.token, { kind: "education", title: "Master Informatique", organization: "Université de Lyon", startDate: "2020", endDate: "2022" });
    return u;
  }
  it("test_R19_generated_pdf_contains_profile_experiences_and_educations", async () => {
    const u = await filledUser();
    const r = await call("GET", "/cv/generate", u.token);
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toBe("application/pdf");
    expect(r.raw.subarray(0, 5).toString()).toBe("%PDF-");
    const text = await pdfToText(r.raw);
    for (const expected of ["Jean Dupont", "Développeur web", "06 12 34 56 78", "Lyon", "Développeur", "Acme", "2022 - 2024", "API REST", "Master Informatique", "Université de Lyon"]) {
      expect(text, String(expected)).toContain(expected);
    }
    expect(text.indexOf("Développeur")).toBeLessThan(text.indexOf("Master Informatique"));
    expect(await cvRows(u.id)).toEqual([]); // download only: nothing stored
  });
  it("test_R19_generated_pdf_can_be_read_back_by_the_import_extraction", async () => {
    const u = await filledUser();
    const text = await pdfToText((await call("GET", "/cv/generate", u.token)).raw);
    const s = extractFromText(text);
    expect(s.profile).toMatchObject({ firstName: "Jean", lastName: "Dupont" });
    expect(s.experiences[0]).toMatchObject({ title: "Développeur", organization: "Acme", startDate: "2022", endDate: "2024" });
    expect(s.educations[0]).toMatchObject({ title: "Master Informatique", organization: "Université de Lyon" });
  });
  it("test_R19_two_column_cv_has_every_section_and_empty_sections_are_not_drawn", async () => {
    const u = await filledUser();
    await call("PUT", "/profile", u.token, { summary: "Étudiant en alternance." });
    await call("POST", "/entries/import", u.token, { entries: [
      { kind: "project", title: "Jeu web", organization: "Projet personnel", startDate: "2026", description: "- Réseau de neurones" },
      { kind: "skill", title: "Langages", description: "Python, Go" }, { kind: "skill", title: "Outils", description: "Git, Docker" },
      { kind: "language", title: "Anglais", description: "B2" }, { kind: "interest", title: "Lecture" },
    ] });
    const text = await pdfToText((await call("GET", "/cv/generate", u.token)).raw);
    for (const expected of ["PROFIL", "Étudiant en alternance.", "EXPÉRIENCES PROFESSIONNELLES", "PROJETS", "Jeu web", "FORMATION", "COMPÉTENCES", "Langages", "Python, Go", "LANGUES", "Anglais", "B2", "CENTRES D'INTÉRÊT", "Lecture"]) {
      expect(text, expected).toContain(expected);
    }
    const bare = await signup();
    await call("PUT", "/profile", bare.token, { firstName: "Solo" });
    await call("POST", "/entries", bare.token, { kind: "experience", title: "Seul poste" });
    const bareText = await pdfToText((await call("GET", "/cv/generate", bare.token)).raw);
    for (const absent of ["PROFIL", "PROJETS", "COMPÉTENCES", "LANGUES", "CENTRES D'INTÉRÊT", "FORMATION"]) expect(bareText, absent).not.toContain(absent);
    expect(bareText).toContain("Seul poste");
  });
  it("test_R19_generated_two_column_cv_is_read_back_by_the_import_extraction", async () => {
    const u = await filledUser();
    await call("PUT", "/profile", u.token, { summary: "Étudiant en alternance." });
    await call("POST", "/entries/import", u.token, { entries: [
      { kind: "skill", title: "Langages", description: "Python, Go" }, { kind: "skill", title: "Outils", description: "Git, Docker" },
      { kind: "language", title: "Anglais", description: "B2" }, { kind: "interest", title: "Lecture" }, { kind: "interest", title: "Escalade" },
    ] });
    const s = extractFromText(await pdfToText((await call("GET", "/cv/generate", u.token)).raw));
    expect(s.profile.summary).toBe("Étudiant en alternance.");
    expect(s.skills.map((e) => [e.title, e.description])).toEqual([["Langages", "Python, Go"], ["Outils", "Git, Docker"]]);
    expect(s.languages.map((e) => [e.title, e.description])).toEqual([["Anglais", "B2"]]);
    expect(s.interests.map((e) => e.title)).toEqual(["Lecture", "Escalade"]);
    expect(s.experiences[0]).toMatchObject({ title: "Développeur", organization: "Acme" });
  });
  it("test_R19_names_are_shown_with_proper_capitals_whatever_was_typed", async () => {
    expect(displayName("pierre-antoine", "SUT")).toBe("Pierre-Antoine Sut");
    expect(displayName("PIERRE-ANTOINE", "sut")).toBe("Pierre-Antoine Sut");
    expect(displayName("Jean", "de la Fontaine")).toBe("Jean de la Fontaine");
    expect(displayName("Ronald", "McDonald")).toBe("Ronald McDonald"); // mixed case typed on purpose is kept
    expect(displayName("Marie", "O'NEIL")).toBe("Marie O'Neil");
    expect(displayName(null, "dupont")).toBe("Dupont");
    const u = await signup();
    await call("PUT", "/profile", u.token, { firstName: "pierre-antoine", lastName: "SUT" });
    const text = await pdfToText((await call("GET", "/cv/generate", u.token)).raw);
    expect(text).toContain("Pierre-Antoine Sut");
    expect(text).not.toContain("SUT");
  });
  it("test_R19_post_makes_the_generated_pdf_the_current_cv_replacing_the_old_one", async () => {
    const u = await filledUser();
    await upload(u.token, await makePdf(["ancien"]), "old.pdf");
    const r = await call("POST", "/cv/generate", u.token);
    expect(r.status).toBe(201);
    expect(r.body.filename).toBe("cv-jean-dupont.pdf");
    expect((await cvRows(u.id)).map((x) => x.filename)).toEqual(["cv-jean-dupont.pdf"]);
    expect(await pdfToText((await call("GET", "/cv/file", u.token)).raw)).toContain("Jean Dupont");
  });
  it("test_R19_without_first_or_last_name_generation_is_refused_with_400", async () => {
    const u = await signup();
    expect((await call("GET", "/cv/generate", u.token)).status).toBe(400);
    expect((await call("POST", "/cv/generate", u.token)).status).toBe(400);
    expect(await cvRows(u.id)).toEqual([]);
  });
  it("test_R19_a_typical_cv_fits_on_one_page_even_with_a_dozen_entries", async () => {
    const u = await filledUser();
    const entries = Array.from({ length: 10 }, (_, i) => ({ kind: i < 7 ? "experience" : "education", title: `Poste ${i}`, organization: "Structure — Ville", startDate: "2020", endDate: "2021", description: "- tâche une\n- tâche deux" }));
    await call("POST", "/entries/import", u.token, { entries });
    const r = await call("GET", "/cv/generate", u.token);
    expect((r.raw.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
    expect(await pdfToText(r.raw)).toContain("Poste 9");
  });
  it("test_R19_many_entries_flow_over_several_pages", async () => {
    const u = await filledUser();
    const entries = Array.from({ length: 25 }, (_, i) => ({ kind: "experience", title: `Poste ${i}`, organization: "Org", description: "ligne\n".repeat(6) }));
    await call("POST", "/entries/import", u.token, { entries });
    const r = await call("GET", "/cv/generate", u.token);
    expect(r.status).toBe(200);
    const text = await pdfToText(r.raw);
    expect(text).toContain("Poste 24");
    expect((r.raw.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
  });
});
