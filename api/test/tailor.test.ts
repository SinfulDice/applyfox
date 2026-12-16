import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { pdfToText } from "../src/cv/pdftotext.js";
import { cleanTitle, pickTitle, tailor, wordsOf, type TailorEntry } from "../src/cv/tailor.js";
import { createDb } from "../src/db/client.js";
import { apiUrl } from "./db/helpers.js";

const { db, pool } = createDb(apiUrl());
const app = buildApp(db);
// An app whose PDF renderer returns a file over 5 MB: the database refuses it, which must roll everything back (R40).
const brokenApp = buildApp(db, { renderCv: async () => Buffer.alloc(5 * 1024 * 1024 + 1) });
const suffix = `@tailor-${Date.now()}.test`;
let n = 0;

type Res = { status: number; body: any; raw: Buffer; headers: Record<string, unknown> };
async function call(method: string, url: string, token?: string, payload?: unknown, target = app): Promise<Res> {
  const r = await target.inject({ method: method as "GET", url, payload: payload as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const isJson = String(r.headers["content-type"] ?? "").includes("json");
  return { status: r.statusCode, body: isJson && r.body ? JSON.parse(r.body) : null, raw: r.rawPayload, headers: r.headers };
}
async function signup(named = true) {
  const email = `u${n++}${suffix}`;
  const reg = await call("POST", "/auth/register", undefined, { email, password: "password123" });
  const login = await call("POST", "/auth/login", undefined, { email, password: "password123" });
  const token = login.body.token as string;
  if (named) await call("PUT", "/profile", token, { firstName: "Jean", lastName: "Dupont", jobTitle: "Développeur web", city: "Lyon" });
  return { id: reg.body.id as string, token };
}
const e = (kind: string, title: string, description: string | null = null, organization: string | null = null) => ({ kind, title, organization, description });
async function seed(token: string, entries: object[]) {
  const r = await call("POST", "/entries/import", token, { entries });
  expect(r.status).toBe(201);
  return r.body as { id: string; title: string; kind: string }[];
}
const count = async (table: string, userCol = "user_id", userId?: string) =>
  (await pool.query(`SELECT count(*)::int AS n FROM ${table}${userId ? ` WHERE ${userCol} = $1` : ""}`, userId ? [userId] : [])).rows[0].n as number;

beforeAll(() => Promise.all([app.ready(), brokenApp.ready()]));
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE $1", [`%${suffix}`]);
  await app.close();
  await brokenApp.close();
  await pool.end();
});

describe("R36 keywords and score (pure)", () => {
  it("test_R36_words_are_lower_case_without_accents_final_s_ignored_and_stop_words_removed", () => {
    const w = wordsOf("Développeurs React, bases de données & C++ / C# — l'équipe du projet, avec des missions");
    for (const expected of ["developpeur", "react", "base", "donnee", "c++", "c#"]) expect(w.has(expected), expected).toBe(true);
    for (const absent of ["equipe", "projet", "de", "du", "des", "avec", "mission"]) expect(w.has(absent), absent).toBe(false);
  });
  it("test_R36_two_letter_words_only_for_ia_ai_ui_ux_go_and_numbers_are_ignored", () => {
    const w = wordsOf("IA AI UI UX Go R et 2026 100");
    expect([...w].sort()).toEqual(["ai", "go", "ia", "ui", "ux"]);
  });
  it("test_R36_node_js_is_read_as_node_and_python_counts_once", () => {
    expect(wordsOf("Node.js, Python, python, PYTHON").size).toBe(2);
    expect(wordsOf("Node.js").has("node")).toBe(true);
  });
  it("test_R36_score_is_the_number_of_distinct_offer_words_found_in_the_entry", () => {
    const entries: TailorEntry[] = [{ id: "1", kind: "project", title: "API Django", organization: null, description: "Python Python Docker" }];
    const p = tailor(entries, { title: "Dev", text: "Django, python, flask, kubernetes" });
    expect(p.items[0]).toMatchObject({ score: 2, matched: ["django", "python"] });
  });
});

describe("R37 selection, order and title (pure)", () => {
  const entry = (id: string, kind: string, title: string, description: string | null = null): TailorEntry => ({ id, kind, title, organization: null, description });

  it("test_R37_only_the_3_best_projects_are_kept_best_first_ties_in_original_order", () => {
    const p = tailor([
      entry("P1", "project", "Un"), entry("P2", "project", "Deux", "react ia"), entry("P3", "project", "Trois", "react"),
      entry("P4", "project", "Quatre", "react ia"), entry("P5", "project", "Cinq"),
    ], { title: "", text: "react ia" });
    const projects = p.items.filter((i) => i.kind === "project");
    expect(projects.map((i) => [i.id, i.kept])).toEqual([["P2", true], ["P4", true], ["P3", true], ["P1", false], ["P5", false]]);
  });
  it("test_R37_experiences_educations_languages_and_interests_are_all_kept_in_their_order_even_with_score_0", () => {
    const entries = ["experience", "education", "language", "interest"].flatMap((k) => [entry(`${k}1`, k, "Zéro"), entry(`${k}2`, k, "Python")]);
    const p = tailor(entries, { title: "", text: "python" });
    for (const kind of ["experience", "education", "language", "interest"]) {
      expect(p.items.filter((i) => i.kind === kind).map((i) => [i.id, i.kept])).toEqual([[`${kind}1`, true], [`${kind}2`, true]]);
    }
  });
  it("test_R37_skill_categories_are_sorted_by_score_and_none_is_removed", () => {
    const p = tailor([entry("S1", "skill", "Outils", "git"), entry("S2", "skill", "Langages", "python go"), entry("S3", "skill", "Réseau", "linux")], { title: "", text: "python go git" });
    expect(p.items.filter((i) => i.kind === "skill").map((i) => [i.id, i.kept])).toEqual([["S2", true], ["S1", true], ["S3", true]]);
  });
  it("test_R37_nothing_matching_keeps_the_original_order_and_the_first_3_projects", () => {
    const p = tailor(["a", "b", "c", "d"].map((id) => entry(id, "project", id)), { title: "", text: "zzzz" });
    expect(p.items.map((i) => [i.id, i.kept])).toEqual([["a", true], ["b", true], ["c", true], ["d", false]]);
  });
  it("test_R37_title_is_the_cleaned_offer_title", () => {
    expect(cleanTitle("Alternance Développeur Full Stack H/F - Paris")).toBe("Alternance Développeur Full Stack");
    expect(cleanTitle("Développeur React (H/F) | Acme")).toBe("Développeur React");
    expect(cleanTitle("Ingénieur logiciel F/H/X")).toBe("Ingénieur logiciel");
    expect(cleanTitle("Data analyst – Lyon")).toBe("Data analyst");
    expect(cleanTitle("")).toBe("");
    expect(cleanTitle("x".repeat(200))).toHaveLength(80);
  });
});

describe("R36 compounds and generic words (pure)", () => {
  it("test_R36_front_end_back_end_and_full_stack_are_single_words_and_end_alone_never_matches", () => {
    for (const text of ["Front-end", "front end", "Frontend", "FRONT-END developer"]) expect(wordsOf(text).has("frontend"), text).toBe(true);
    expect(wordsOf("Back-end").has("backend")).toBe(true);
    expect(wordsOf("Full-stack / full stack / Fullstack").has("fullstack")).toBe(true);
    expect(wordsOf("Front-end").has("end")).toBe(false);
    const p = tailor([{ id: "S", kind: "skill", title: "Front-end", organization: null, description: "React" }], { title: "", text: "Nous cherchons un développeur frontend React" });
    expect(p.items[0].matched).toEqual(["frontend", "react"]);
  });
  it("test_R36_generic_and_accidental_words_do_not_count", () => {
    for (const word of ["page", "main", "code", "test", "team", "role", "company"]) expect(wordsOf(word).has(word), word).toBe(false);
    expect(wordsOf("python docker kubernetes").size).toBe(3);
  });
  it("test_R38_a_language_or_an_interest_scoring_high_does_not_make_the_match_good", () => {
    const entries: TailorEntry[] = [
      { id: "1", kind: "project", title: "Jeu React", organization: null, description: "python" },
      { id: "2", kind: "language", title: "Anglais", organization: null, description: "B2" },
      { id: "3", kind: "interest", title: "Voyage", organization: null, description: null },
    ];
    const ai = new Map([["1", { score: 0, reason: "hors sujet" }], ["2", { score: 3, reason: "anglais requis" }], ["3", { score: 2, reason: "x" }]]);
    expect(tailor(entries, { title: "", text: "assistant administratif" }, ai).lowMatch).toBe(true);
    ai.set("1", { score: 2, reason: "ok" });
    expect(tailor(entries, { title: "", text: "react" }, ai).lowMatch).toBe(false);
    expect(tailor(entries, { title: "", text: "anglais voyage" }).lowMatch).toBe(true); // keywords: same rule
  });
  it("test_R36_low_match_is_true_unless_some_entry_scores_at_least_2", () => {
    const entries: TailorEntry[] = [{ id: "1", kind: "project", title: "Jeu React", organization: null, description: "python" }];
    expect(tailor(entries, { title: "", text: "comptabilité fournisseurs" }).lowMatch).toBe(true);
    expect(tailor(entries, { title: "", text: "react" }).lowMatch).toBe(true); // score 1
    expect(tailor(entries, { title: "", text: "react python" }).lowMatch).toBe(false);
    expect(tailor([], { title: "", text: "react python" }).lowMatch).toBe(true);
  });
});

describe("R37 job title among the candidates (pure)", () => {
  it("test_R37_real_lever_titles_the_job_is_chosen_not_the_company", () => {
    // Page titles and headings seen on real public offers: "<company> - <job>" with the company name as the first h1.
    expect(pickTitle(["Scaleway", "Scaleway - Senior Frontend Developer"])).toBe("Senior Frontend Developer");
    expect(pickTitle(["Scaleway", "Senior Software Engineer - Kubernetes Specialist", "Scaleway - Senior Software Engineer - Kubernetes Specialist"])).toBe("Senior Software Engineer");
    expect(pickTitle(["Scaleway", "Scaleway - Administrative Customer Care Officer - Internship"])).toBe("Administrative Customer Care Officer");
    expect(pickTitle(["Scaleway - Site Reliability Engineer (SRE) - AI GPU Clusters"])).toBe("Site Reliability Engineer (SRE)");
    expect(pickTitle(["Scaleway - Datacenter IT Technician"])).toBe("Datacenter IT Technician");
  });
  it("test_R37_french_titles_contract_words_count_half_and_gender_marks_are_removed", () => {
    expect(pickTitle(["Alternance Développeur Full Stack H/F"])).toBe("Alternance Développeur Full Stack");
    expect(pickTitle(["Acme", "Stage - Ingénieur logiciel (F/H) | Paris"])).toBe("Ingénieur logiciel");
    expect(pickTitle(["Développeur web | Acme", "Stagiaire"])).toBe("Développeur web");
  });
  it("test_R37_the_earliest_candidate_wins_a_tie_and_with_no_job_word_the_first_one_is_cleaned", () => {
    expect(pickTitle(["Chef de projet", "Responsable projet"])).toBe("Chef de projet");
    expect(pickTitle(["Offre d'emploi - Acme"])).toBe("Offre d'emploi");
    expect(pickTitle([])).toBe("");
    expect(pickTitle(["x".repeat(200) + " developer"]).length).toBeLessThanOrEqual(80);
  });
  it("test_R37_the_route_uses_the_candidates_sent_by_the_page", async () => {
    const u = await signup();
    await seed(u.token, [e("project", "Jeu React", "react typescript")]);
    const r = await call("POST", "/cv/tailor", u.token, { title: "Scaleway", titles: ["Scaleway", "Scaleway - Senior Frontend Developer"], text: "react typescript frontend" });
    expect(r.status).toBe(200);
    expect(r.body.jobTitle).toBe("Senior Frontend Developer");
    expect(r.body.lowMatch).toBe(false);
    expect((await call("POST", "/cv/tailor", u.token, { title: "x", titles: Array(11).fill("a"), text: "y" })).status).toBe(400);
  });
});

describe("R36 / R37 route", () => {
  it("test_R36_tailor_returns_a_proposal_and_writes_nothing", async () => {
    const u = await signup();
    await seed(u.token, [e("project", "Jeu IA", "réseau de neurones python"), e("skill", "Langages", "Python, Go")]);
    const before = [await count("cv_entries", "user_id", u.id), await count("applications"), await count("companies"), await count("job_offers")];
    const r = await call("POST", "/cv/tailor", u.token, { title: "Développeur Python H/F - Paris", text: "Nous cherchons un développeur Python avec des notions d'IA." });
    expect(r.status).toBe(200);
    expect(r.body.jobTitle).toBe("Développeur Python");
    expect(r.body.profileJobTitle).toBe("Développeur web");
    expect(r.body.items.find((i: any) => i.title === "Langages")).toMatchObject({ kept: true, matched: ["python"] });
    expect([await count("cv_entries", "user_id", u.id), await count("applications"), await count("companies"), await count("job_offers")]).toEqual(before);
  });
  it("test_R36_invalid_bodies_give_400_and_no_token_gives_401", async () => {
    const u = await signup();
    expect((await call("POST", "/cv/tailor", u.token, { title: "x", text: "y".repeat(20_001) })).status).toBe(400);
    expect((await call("POST", "/cv/tailor", u.token, { title: "x" })).status).toBe(400);
    expect((await call("POST", "/cv/tailor", u.token, { title: "x", text: "y", extra: 1 })).status).toBe(400);
    expect((await call("POST", "/cv/tailor", u.token, { title: "x", text: "y".repeat(20_000) })).status).toBe(200);
    for (const [m, url] of [["POST", "/cv/tailor"], ["POST", "/cv/tailored"], ["GET", "/applications/00000000-0000-0000-0000-000000000000/cv"]]) {
      expect((await call(m, url)).status, `${m} ${url}`).toBe(401);
    }
  });
  it("test_R36_another_users_entries_never_appear_in_a_proposal", async () => {
    const a = await signup();
    const b = await signup();
    await seed(b.token, [e("project", "Secret de B", "python")]);
    const r = await call("POST", "/cv/tailor", a.token, { title: "", text: "python" });
    expect(r.body.items).toEqual([]);
  });
});

describe("R38 tailored PDF", () => {
  it("test_R38_pdf_has_the_chosen_entries_in_the_chosen_order_and_the_chosen_title", async () => {
    const u = await signup();
    const rows = await seed(u.token, [e("project", "Projet Alpha", "alpha"), e("project", "Projet Beta", "beta"), e("project", "Projet Gamma", "gamma"), e("experience", "Poste Delta")]);
    const id = (t: string) => rows.find((r) => r.title === t)!.id;
    const r = await call("POST", "/cv/tailored", u.token, { entryIds: [id("Projet Gamma"), id("Poste Delta"), id("Projet Alpha")], jobTitle: "Développeur Python" });
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toBe("application/pdf");
    expect(String(r.headers["content-disposition"])).toContain("cv-jean-dupont-adapte.pdf");
    const text = await pdfToText(r.raw);
    expect(text).toContain("Développeur Python");
    expect(text).not.toContain("Développeur web"); // the profile title is replaced
    expect(text).not.toContain("Projet Beta"); // not selected
    expect(text.indexOf("Projet Gamma")).toBeLessThan(text.indexOf("Projet Alpha"));
  });
  it("test_R38_an_empty_title_keeps_the_profile_title_and_the_current_cv_is_not_changed", async () => {
    const u = await signup();
    await app.inject({ method: "PUT", url: "/cv?filename=mon.pdf", payload: (await call("GET", "/cv/generate", u.token)).raw, headers: { authorization: `Bearer ${u.token}`, "content-type": "application/pdf" } });
    const before = (await pool.query("SELECT filename, md5(data) AS h FROM cvs WHERE user_id = $1", [u.id])).rows;
    const r = await call("POST", "/cv/tailored", u.token, { entryIds: [], jobTitle: "  " });
    expect(r.status).toBe(200);
    expect(await pdfToText(r.raw)).toContain("Développeur web");
    expect((await pool.query("SELECT filename, md5(data) AS h FROM cvs WHERE user_id = $1", [u.id])).rows).toEqual(before);
  });
  it("test_R38_an_id_that_is_not_the_users_gives_404_and_a_repeated_id_400", async () => {
    const a = await signup();
    const b = await signup();
    const [mine] = await seed(a.token, [e("project", "Le mien")]);
    const [theirs] = await seed(b.token, [e("project", "Le leur")]);
    const foreign = await call("POST", "/cv/tailored", a.token, { entryIds: [mine.id, theirs.id] });
    expect(foreign.status).toBe(404);
    expect(foreign.body).toEqual({ error: "not_found" });
    expect((await call("POST", "/cv/tailored", a.token, { entryIds: ["00000000-0000-4000-8000-000000000000"] })).status).toBe(404);
    expect((await call("POST", "/cv/tailored", a.token, { entryIds: [mine.id, mine.id] })).status).toBe(400);
    expect((await call("POST", "/cv/tailored", a.token, { entryIds: ["not-a-uuid"] })).status).toBe(400);
    expect((await call("POST", "/cv/tailored", a.token, { entryIds: [], jobTitle: "x".repeat(81) })).status).toBe(400);
  });
  it("test_R38_without_first_or_last_name_it_is_refused_with_400", async () => {
    const u = await signup(false);
    expect((await call("POST", "/cv/tailored", u.token, { entryIds: [] })).status).toBe(400);
  });
});

describe("R40 tailored CV kept with the application", () => {
  const offer = (over: object = {}) => ({ company: "Acme", title: "Dev", url: `https://jobs.test/${n++}`, answers: [{ fieldKey: "city", value: "Lyon" }], ...over });

  it("test_R40_the_cv_is_stored_with_the_application_and_can_be_downloaded_by_its_owner_only", async () => {
    const u = await signup();
    const other = await signup();
    const [p1, p2] = await seed(u.token, [e("project", "Projet Alpha"), e("project", "Projet Beta")]);
    const created = await call("POST", "/applications", u.token, offer({ cv: { entryIds: [p2.id], jobTitle: "Développeur Python" } }));
    expect(created.status).toBe(201);
    const stored = (await pool.query("SELECT filename, mime_type, octet_length(data)::int AS size FROM application_cvs WHERE application_id = $1", [created.body.id])).rows;
    expect(stored).toEqual([{ filename: "cv-jean-dupont-adapte.pdf", mime_type: "application/pdf", size: expect.any(Number) }]);
    const file = await call("GET", `/applications/${created.body.id}/cv`, u.token);
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("application/pdf");
    const text = await pdfToText(file.raw);
    expect(text).toContain("Projet Beta");
    expect(text).toContain("Développeur Python");
    expect(text).not.toContain("Projet Alpha");
    expect(p1.id).toBeTruthy();
    expect((await call("GET", `/applications/${created.body.id}/cv`, other.token)).status).toBe(404); // R8
    expect((await call("GET", `/applications/${created.body.id}/cv`, other.token)).body).toEqual({ error: "not_found" });
  });
  it("test_R40_the_list_tells_which_applications_have_a_cv_and_an_application_without_cv_has_none", async () => {
    const u = await signup();
    const [p] = await seed(u.token, [e("project", "P")]);
    const withCv = (await call("POST", "/applications", u.token, offer({ company: "Avec", cv: { entryIds: [p.id] } }))).body;
    const without = (await call("POST", "/applications", u.token, offer({ company: "Sans" }))).body;
    const list = (await call("GET", "/applications", u.token)).body;
    expect(list.find((a: any) => a.id === withCv.id).hasCv).toBe(true);
    expect(list.find((a: any) => a.id === without.id).hasCv).toBe(false);
    expect((await call("GET", `/applications/${without.id}/cv`, u.token)).status).toBe(404);
    expect(await count("application_cvs")).toBeGreaterThanOrEqual(1);
  });
  it("test_R40_an_unknown_entry_id_gives_404_and_nothing_at_all_is_written", async () => {
    const a = await signup();
    const b = await signup();
    const [theirs] = await seed(b.token, [e("project", "Le leur")]);
    const before = [await count("companies", "user_id", a.id), await count("job_offers", "user_id", a.id), await count("applications", "user_id", a.id)];
    const r = await call("POST", "/applications", a.token, offer({ company: "Fantome", cv: { entryIds: [theirs.id] } }));
    expect(r.status).toBe(404);
    expect([await count("companies", "user_id", a.id), await count("job_offers", "user_id", a.id), await count("applications", "user_id", a.id)]).toEqual(before);
  });
  it("test_R40_if_storing_the_cv_fails_nothing_is_kept_company_offer_application_answers_event", async () => {
    const u = await signup();
    const [p] = await seed(u.token, [e("project", "P")]);
    // The renderer returns 5 MB + 1 byte: application_cvs_size_ck refuses it AFTER the other rows were written.
    const r = await call("POST", "/applications", u.token, offer({ company: "Rollback", cv: { entryIds: [p.id] } }), brokenApp);
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ error: "constraint_violation" });
    for (const table of ["companies", "job_offers", "applications"]) expect(await count(table, "user_id", u.id), table).toBe(0);
    const orphans = await pool.query("SELECT (SELECT count(*) FROM application_answers a JOIN applications p ON p.id = a.application_id WHERE p.user_id = $1)::int AS answers", [u.id]);
    expect(orphans.rows[0].answers).toBe(0);
  });
  it("test_R40_without_a_name_in_the_profile_the_application_is_refused_and_nothing_is_written", async () => {
    const u = await signup(false);
    const r = await call("POST", "/applications", u.token, offer({ cv: { entryIds: [] } }));
    expect(r.status).toBe(400);
    expect(await count("applications", "user_id", u.id)).toBe(0);
  });
  it("test_R40_the_same_offer_twice_gives_409_and_only_one_cv_is_kept", async () => {
    const u = await signup();
    const body = offer({ cv: { entryIds: [] } });
    expect((await call("POST", "/applications", u.token, body)).status).toBe(201);
    expect((await call("POST", "/applications", u.token, body)).status).toBe(409);
    expect((await pool.query("SELECT count(*)::int AS n FROM application_cvs c JOIN applications a ON a.id = c.application_id WHERE a.user_id = $1", [u.id])).rows[0].n).toBe(1);
  });
});
