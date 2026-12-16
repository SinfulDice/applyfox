import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { apiUrl } from "./db/helpers.js";

const { db, pool } = createDb(apiUrl());
const app = buildApp(db);
const suffix = `@api-${Date.now()}.test`;
let n = 0;

type Res = { status: number; body: any };
async function call(method: string, url: string, token?: string, payload?: unknown): Promise<Res> {
  const r = await app.inject({ method: method as "GET", url, payload: payload as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
}
async function signup() {
  const email = `u${n++}${suffix}`;
  const reg = await call("POST", "/auth/register", undefined, { email, password: "password123" });
  const login = await call("POST", "/auth/login", undefined, { email, password: "password123" });
  return { email, id: reg.body.id as string, token: login.body.token as string };
}
const count = async (table: string, userId: string) =>
  (await pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [userId])).rows[0].n as number;
const offer = (over: object = {}) => ({ company: "Acme", title: "Dev", url: `https://jobs.test/${n++}`, answers: [{ fieldKey: "city", value: "Paris" }], ...over });

beforeAll(() => app.ready());
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email LIKE $1", [`%${suffix}`]);
  await app.close();
  await pool.end();
});

describe("R12 / R13 account and session", () => {
  it("test_R12_password_is_hashed_with_argon2id", async () => {
    const u = await signup();
    const r = await pool.query("SELECT password_hash FROM users WHERE id = $1", [u.id]);
    expect(r.rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(r.rows[0].password_hash).not.toContain("password123");
  });
  it("test_R12_password_under_8_chars_refused", async () => {
    expect((await call("POST", "/auth/register", undefined, { email: `s${n++}${suffix}`, password: "short" })).status).toBe(400);
  });
  it("test_R12_duplicate_email_ignoring_case_gives_409", async () => {
    const u = await signup();
    expect((await call("POST", "/auth/register", undefined, { email: u.email.toUpperCase(), password: "password123" })).status).toBe(409);
  });
  it("test_R13_token_stored_hashed_valid_30_days", async () => {
    const u = await signup();
    const r = await pool.query("SELECT token_hash, expires_at FROM sessions WHERE user_id = $1", [u.id]);
    expect(r.rows[0].token_hash).not.toBe(u.token);
    const days = (r.rows[0].expires_at.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });
  it("test_R13_wrong_password_401_and_logout_deletes_token", async () => {
    const u = await signup();
    expect((await call("POST", "/auth/login", undefined, { email: u.email, password: "wrong-password" })).status).toBe(401);
    expect((await call("GET", "/profile", u.token)).status).toBe(200);
    expect((await call("POST", "/auth/logout", u.token)).status).toBe(204);
    expect((await call("GET", "/profile", u.token)).status).toBe(401);
    expect(await count("sessions", u.id)).toBe(0);
  });
  it("test_R13_expired_session_refused", async () => {
    const u = await signup();
    await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1", [u.id]);
    expect((await call("GET", "/profile", u.token)).status).toBe(401);
  });
});

describe("R7 authentication required", () => {
  it("test_R7_protected_routes_give_401_without_valid_token", async () => {
    for (const [m, url] of [["GET", "/profile"], ["PUT", "/profile"], ["GET", "/answers"], ["POST", "/applications"], ["GET", "/applications"], ["GET", "/mappings?domain=a.com"]]) {
      expect((await call(m, url)).status, `${m} ${url}`).toBe(401);
      expect((await call(m, url, "not-a-token")).status, `${m} ${url}`).toBe(401);
    }
  });
});

describe("R6 validation", () => {
  it("test_R6_invalid_application_gives_400_and_db_unchanged", async () => {
    const u = await signup();
    for (const bad of [{}, offer({ url: "not-a-url" }), offer({ company: "" }), offer({ extra: 1 }), offer({ answers: "x" }),
      offer({ answers: [{ fieldKey: "a", value: "1" }, { fieldKey: "a", value: "2" }] })]) {
      expect((await call("POST", "/applications", u.token, bad)).status).toBe(400);
    }
    expect(await count("companies", u.id)).toBe(0);
    expect(await count("applications", u.id)).toBe(0);
  });
  it("test_R6_invalid_id_status_query_and_profile_give_400", async () => {
    const u = await signup();
    expect((await call("PATCH", "/applications/not-a-uuid/status", u.token, { status: "applied" })).status).toBe(400);
    expect((await call("PATCH", "/applications/00000000-0000-0000-0000-000000000000/status", u.token, { status: "hired" })).status).toBe(400);
    expect((await call("GET", "/applications?limit=-1", u.token)).status).toBe(400);
    expect((await call("PUT", "/profile", u.token, { email: "nope", admin: true })).status).toBe(400);
    expect((await call("GET", "/mappings", u.token)).status).toBe(400);
  });
});

describe("R8 isolation between users", () => {
  it("test_R8_other_user_gets_404_and_nothing_changes", async () => {
    const a = await signup();
    const b = await signup();
    const created = await call("POST", "/applications", a.token, offer());
    const ans = await call("POST", "/answers", a.token, { key: "salary", text: "40k" });
    expect((await call("PATCH", `/applications/${created.body.id}/status`, b.token, { status: "rejected" })).status).toBe(404);
    expect((await call("PUT", `/answers/${ans.body.id}`, b.token, { key: "salary", text: "hacked" })).status).toBe(404);
    expect((await call("DELETE", `/answers/${ans.body.id}`, b.token)).status).toBe(404);
    expect((await call("GET", "/applications", b.token)).body).toEqual([]);
    expect((await call("GET", "/answers", b.token)).body).toEqual([]);
    const after = await pool.query("SELECT status FROM applications WHERE id = $1", [created.body.id]);
    expect(after.rows[0].status).toBe("applied");
    expect((await call("GET", "/answers", a.token)).body[0].text).toBe("40k");
  });
});

describe("R9 parameterised queries", () => {
  it("test_R9_sql_injection_payload_is_stored_as_plain_text", async () => {
    const u = await signup();
    const evil = "Robert'); DROP TABLE users;--";
    expect((await call("POST", "/answers", u.token, { key: "k", text: evil })).status).toBe(201);
    expect((await call("GET", "/answers", u.token)).body[0].text).toBe(evil);
    expect((await pool.query("SELECT count(*)::int AS n FROM users")).rows[0].n).toBeGreaterThan(0);
  });
  it("test_R9_no_raw_sql_or_string_built_queries_in_routes", () => {
    for (const dir of ["src/routes", "src"]) {
      for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
        const code = readFileSync(`${dir}/${f}`, "utf8");
        expect(code, f).not.toMatch(/sql\.raw|\.query\(`|pool\.query/);
      }
    }
  });
});

describe("R14 / R15 / R25 profile, answers, mappings", () => {
  it("test_R14_profile_read_and_update", async () => {
    const u = await signup();
    const put = await call("PUT", "/profile", u.token, { firstName: "Pierre", city: "Lyon" });
    expect(put.body).toMatchObject({ firstName: "Pierre", city: "Lyon" });
    expect((await call("GET", "/profile", u.token)).body).toMatchObject({ firstName: "Pierre", email: u.email });
    expect(put.body.passwordHash).toBeUndefined();
  });
  it("test_R15_answers_crud_and_unique_key", async () => {
    const u = await signup();
    const c = await call("POST", "/answers", u.token, { key: "salary", text: "40k" });
    expect(c.status).toBe(201);
    expect((await call("POST", "/answers", u.token, { key: "salary", text: "x" })).status).toBe(409);
    expect((await call("PUT", `/answers/${c.body.id}`, u.token, { key: "salary", text: "45k" })).body.text).toBe("45k");
    expect((await call("DELETE", `/answers/${c.body.id}`, u.token)).status).toBe(204);
    expect((await call("GET", "/answers", u.token)).body).toEqual([]);
  });
  it("test_R25_mapping_is_saved_and_updated_per_domain_selector", async () => {
    const u = await signup();
    const m = { domain: "jobs.test", selector: "#q1", profileKey: "city" };
    await call("PUT", "/mappings", u.token, m);
    await call("PUT", "/mappings", u.token, { ...m, profileKey: "phone" });
    const list = (await call("GET", "/mappings?domain=jobs.test", u.token)).body;
    expect(list).toHaveLength(1);
    expect(list[0].profileKey).toBe("phone");
  });
});

describe("R50-R52 drafts", () => {
  const answersOf = async (applicationId: string) =>
    (await pool.query("SELECT field_key, value FROM application_answers WHERE application_id = $1 ORDER BY field_key", [applicationId])).rows;
  it("test_R50_replaying_the_draft_over_three_pages_creates_no_duplicate", async () => {
    const u = await signup();
    const body = offer({ answers: [{ fieldKey: "firstName", value: "Jean" }, { fieldKey: "city", value: "Paris" }] });
    const p1 = await call("PUT", "/applications/draft", u.token, body);
    expect(p1.status).toBe(201);
    expect(p1.body.status).toBe("draft");
    const p2 = await call("PUT", "/applications/draft", u.token, { ...body, answers: [{ fieldKey: "city", value: "Lyon" }, { fieldKey: "phone", value: "0600000000" }] });
    expect(p2.status).toBe(200);
    expect(p2.body.id).toBe(p1.body.id);
    const p3 = await call("PUT", "/applications/draft", u.token, { ...body, company: "ACME", answers: [{ fieldKey: "email", value: "a@b.fr" }] });
    expect(p3.body.id).toBe(p1.body.id);
    expect([await count("companies", u.id), await count("job_offers", u.id), await count("applications", u.id)]).toEqual([1, 1, 1]);
    expect(await answersOf(p1.body.id)).toEqual([
      { field_key: "city", value: "Lyon" }, { field_key: "email", value: "a@b.fr" }, { field_key: "firstName", value: "Jean" }, { field_key: "phone", value: "0600000000" },
    ]);
    const other = await call("PUT", "/applications/draft", u.token, offer({ answers: [] })); // another offer: another application
    expect(other.status).toBe(201);
    expect(await count("applications", u.id)).toBe(2);
  });
  it("test_R50_a_blank_answer_in_a_draft_refuses_the_request_and_keeps_nothing", async () => {
    const u = await signup();
    const r = await call("PUT", "/applications/draft", u.token, offer({ answers: [{ fieldKey: "a", value: "1" }, { fieldKey: "b", value: "  " }] }));
    expect(r.status).toBe(400);
    expect([await count("companies", u.id), await count("job_offers", u.id), await count("applications", u.id)]).toEqual([0, 0, 0]);
  });
  it("test_R50_a_draft_never_changes_an_application_that_was_already_posted", async () => {
    const u = await signup();
    const body = offer({ answers: [{ fieldKey: "a", value: "1" }] });
    const posted = await call("POST", "/applications", u.token, body);
    const r = await call("PUT", "/applications/draft", u.token, { ...body, answers: [{ fieldKey: "b", value: "2" }] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: posted.body.id, status: "applied" });
    expect(await answersOf(posted.body.id)).toEqual([{ field_key: "a", value: "1" }]);
  });
  it("test_R50_drafts_are_private_and_listed_with_their_status", async () => {
    const u = await signup();
    const v = await signup();
    const body = offer();
    await call("PUT", "/applications/draft", u.token, body);
    expect((await call("GET", "/applications", u.token)).body[0]).toMatchObject({ status: "draft", url: body.url });
    expect((await call("GET", "/applications", v.token)).body).toEqual([]);
    expect((await call("PUT", "/applications/draft", undefined, body)).status).toBe(401);
    expect((await call("PUT", "/applications/draft", u.token, { ...body, extra: 1 })).status).toBe(400);
  });
  it("test_R52_posting_promotes_the_draft_keeps_its_answers_and_a_second_post_gives_409", async () => {
    const u = await signup();
    const body = offer({ answers: [{ fieldKey: "a", value: "1" }, { fieldKey: "b", value: "2" }] });
    const draft = await call("PUT", "/applications/draft", u.token, body);
    const posted = await call("POST", "/applications", u.token, { ...body, company: "Corrected Co", title: "Corrected title", answers: [{ fieldKey: "b", value: "22" }, { fieldKey: "c", value: "3" }] });
    expect(posted.status).toBe(201);
    expect(posted.body).toMatchObject({ id: draft.body.id, status: "applied" });
    expect(await count("applications", u.id)).toBe(1);
    expect(await answersOf(draft.body.id)).toEqual([{ field_key: "a", value: "1" }, { field_key: "b", value: "22" }, { field_key: "c", value: "3" }]);
    const ev = await pool.query("SELECT type FROM application_events WHERE application_id = $1", [draft.body.id]);
    expect(ev.rows.map((x) => x.type)).toEqual(["applied"]);
    const row = (await call("GET", "/applications", u.token)).body[0];
    expect(row).toMatchObject({ company: "Corrected Co", title: "Corrected title", status: "applied" });
    expect((await call("POST", "/applications", u.token, body)).status).toBe(409);
  });
  it("test_R52_a_failure_while_promoting_keeps_the_draft_as_it_was", async () => {
    const u = await signup();
    const body = offer({ answers: [{ fieldKey: "a", value: "1" }] });
    const draft = await call("PUT", "/applications/draft", u.token, body);
    const r = await call("POST", "/applications", u.token, { ...body, company: "Nope", answers: [{ fieldKey: "z", value: "   " }] });
    expect(r.status).toBe(400);
    expect((await call("GET", "/applications", u.token)).body[0]).toMatchObject({ id: draft.body.id, status: "draft", company: "Acme" });
    expect(await count("companies", u.id)).toBe(1);
    expect(await answersOf(draft.body.id)).toEqual([{ field_key: "a", value: "1" }]);
  });
});

describe("R28-R31 applications", () => {
  it("test_R28_application_writes_everything_in_one_go_and_reuses_company", async () => {
    const u = await signup();
    const r1 = await call("POST", "/applications", u.token, offer({ answers: [{ fieldKey: "a", value: "1" }, { fieldKey: "b", value: "2" }] }));
    expect(r1.status).toBe(201);
    expect(r1.body.status).toBe("applied");
    const r2 = await call("POST", "/applications", u.token, offer({ company: "ACME" }));
    expect(r2.status).toBe(201);
    expect(await count("companies", u.id)).toBe(1);
    expect(await count("job_offers", u.id)).toBe(2);
    const ev = await pool.query("SELECT type FROM application_events WHERE application_id = $1", [r1.body.id]);
    expect(ev.rows.map((x) => x.type)).toEqual(["applied"]);
    expect((await pool.query("SELECT count(*)::int AS n FROM application_answers WHERE application_id = $1", [r1.body.id])).rows[0].n).toBe(2);
  });
  it("test_R29_12th_blank_answer_rolls_back_company_offer_and_first_11_answers", async () => {
    const u = await signup();
    const answers = Array.from({ length: 12 }, (_, i) => ({ fieldKey: `f${i + 1}`, value: i === 11 ? "   " : `v${i + 1}` }));
    const r = await call("POST", "/applications", u.token, offer({ company: "RollbackCorp", answers }));
    expect(r.status).toBe(400);
    expect(await count("companies", u.id)).toBe(0);
    expect(await count("job_offers", u.id)).toBe(0);
    expect(await count("applications", u.id)).toBe(0);
    const n = await pool.query("SELECT count(*)::int AS n FROM application_answers a JOIN applications p ON p.id = a.application_id WHERE p.user_id = $1", [u.id]);
    expect(n.rows[0].n).toBe(0);
  });
  it("test_R30_same_offer_twice_gives_409_and_writes_nothing", async () => {
    const u = await signup();
    const body = offer();
    expect((await call("POST", "/applications", u.token, body)).status).toBe(201);
    const before = [await count("applications", u.id), await count("job_offers", u.id), await count("companies", u.id)];
    expect((await call("POST", "/applications", u.token, { ...body, company: "Other Co" })).status).toBe(409);
    expect([await count("applications", u.id), await count("job_offers", u.id), await count("companies", u.id)]).toEqual(before);
  });
  it("test_R31_list_returns_10_latest_and_status_change_adds_event", async () => {
    const u = await signup();
    let first = "";
    for (let i = 0; i < 12; i++) {
      const r = await call("POST", "/applications", u.token, offer({ answers: [] }));
      if (i === 0) first = r.body.id;
    }
    const list = (await call("GET", "/applications", u.token)).body;
    expect(list).toHaveLength(10);
    expect(list.map((x: any) => x.id)).not.toContain(first);
    const latest = list[0].id;
    const patched = await call("PATCH", `/applications/${latest}/status`, u.token, { status: "interview" });
    expect(patched.body.status).toBe("interview");
    const ev = await pool.query("SELECT type, status FROM application_events WHERE application_id = $1 ORDER BY created_at, type", [latest]);
    expect(ev.rows).toEqual(expect.arrayContaining([{ type: "status_changed", status: "interview" }]));
    expect(ev.rows).toHaveLength(2);
  });
});
