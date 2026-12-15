import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, failure, newUser } from "./helpers.js";

const db = apiClient();
const created: string[] = [];
let n = 0;

async function user() {
  const email = `r10-${Date.now()}-${n++}@test.local`;
  created.push(email);
  return newUser(db, email);
}
async function offer(userId: string, name = "ACME", url = `https://jobs.test/${n++}`) {
  const c = await db.query("INSERT INTO companies(user_id, name) VALUES ($1, $2) RETURNING id", [userId, `${name}-${n++}`]);
  const o = await db.query("INSERT INTO job_offers(user_id, company_id, title, url) VALUES ($1, $2, 'Dev', $3) RETURNING id", [userId, c.rows[0].id, url]);
  return { companyId: c.rows[0].id as string, offerId: o.rows[0].id as string };
}
async function application(userId: string) {
  const { offerId } = await offer(userId);
  const a = await db.query("INSERT INTO applications(user_id, job_offer_id) VALUES ($1, $2) RETURNING id", [userId, offerId]);
  return { applicationId: a.rows[0].id as string, offerId };
}

beforeAll(() => db.connect());
afterAll(async () => {
  await db.query("DELETE FROM users WHERE email = ANY($1)", [created]);
  await db.end();
});

describe("R10 constraints", () => {
  it("test_R10_email_unique_case_insensitive", async () => {
    const email = `Dup-${Date.now()}@Test.local`;
    created.push(email);
    await newUser(db, email);
    const err = await failure(db, "INSERT INTO users(email, password_hash) VALUES ($1, 'x')", [email.toLowerCase()]);
    expect(err).toMatchObject({ code: "23505", constraint: "users_email_lower_uq" });
  });

  it("test_R10_application_status_closed_list", async () => {
    const { applicationId } = await application(await user());
    const err = await failure(db, "UPDATE applications SET status = 'hired' WHERE id = $1", [applicationId]);
    expect(err).toMatchObject({ code: "23514", constraint: "applications_status_ck" });
    for (const s of ["draft", "applied", "interview", "offer", "rejected", "withdrawn"]) {
      expect(await failure(db, "UPDATE applications SET status = $2 WHERE id = $1", [applicationId, s])).toBeNull();
    }
  });

  it("test_R10_event_type_closed_list", async () => {
    const { applicationId } = await application(await user());
    const err = await failure(db, "INSERT INTO application_events(application_id, type) VALUES ($1, 'bogus')", [applicationId]);
    expect(err).toMatchObject({ code: "23514", constraint: "application_events_type_ck" });
  });

  it("test_R10_field_mapping_unique_per_user_domain_selector", async () => {
    const u = await user();
    const sql = "INSERT INTO field_mappings(user_id, domain, selector, profile_key) VALUES ($1, 'a.com', '#x', 'city')";
    expect(await failure(db, sql, [u])).toBeNull();
    expect(await failure(db, sql, [u])).toMatchObject({ code: "23505", constraint: "field_mappings_user_domain_selector_uq" });
    expect(await failure(db, sql, [await user()])).toBeNull(); // another user may reuse the pair
  });

  it("test_R10_one_application_per_user_and_offer", async () => {
    const u = await user();
    const { offerId } = await application(u);
    const err = await failure(db, "INSERT INTO applications(user_id, job_offer_id) VALUES ($1, $2)", [u, offerId]);
    expect(err).toMatchObject({ code: "23505", constraint: "applications_user_offer_uq" });
  });

  it("test_R10_cv_mime_must_be_pdf", async () => {
    const err = await failure(db, "INSERT INTO cvs(user_id, filename, mime_type, data) VALUES ($1, 'a.png', 'image/png', '\\x00')", [await user()]);
    expect(err).toMatchObject({ code: "23514", constraint: "cvs_mime_type_ck" });
  });

  it("test_R10_cv_size_max_5_mb", async () => {
    const ok = Buffer.alloc(5 * 1024 * 1024);
    const tooBig = Buffer.alloc(5 * 1024 * 1024 + 1);
    const sql = "INSERT INTO cvs(user_id, filename, mime_type, data) VALUES ($1, 'cv.pdf', 'application/pdf', $2)";
    expect(await failure(db, sql, [await user(), ok])).toBeNull();
    expect(await failure(db, sql, [await user(), tooBig])).toMatchObject({ code: "23514", constraint: "cvs_size_ck" });
  });

  it("test_R10_one_cv_per_user", async () => {
    const u = await user();
    const sql = "INSERT INTO cvs(user_id, filename, mime_type, data) VALUES ($1, 'cv.pdf', 'application/pdf', '\\x00')";
    await db.query(sql, [u]);
    expect(await failure(db, sql, [u])).toMatchObject({ code: "23505", constraint: "cvs_user_uq" });
  });

  it("test_R10_cv_entries_kind_title_position_and_user_fk", async () => {
    const u = await user();
    const ins = "INSERT INTO cv_entries(user_id, kind, position, title) VALUES ($1, $2, $3, $4)";
    expect(await failure(db, ins, [u, "hobby", 0, "x"])).toMatchObject({ code: "23514", constraint: "cv_entries_kind_ck" });
    expect(await failure(db, ins, [u, "experience", -1, "x"])).toMatchObject({ code: "23514", constraint: "cv_entries_position_ck" });
    expect(await failure(db, ins, [u, "experience", 0, "  "])).toMatchObject({ code: "23514", constraint: "cv_entries_title_not_blank_ck" });
    expect(await failure(db, ins, ["00000000-0000-0000-0000-000000000000", "experience", 0, "x"])).toMatchObject({ code: "23503", constraint: "cv_entries_user_fk" });
    expect(await failure(db, ins, [u, "education", 0, "Master"])).toBeNull();
    for (const kind of ["project", "skill", "language", "interest"]) expect(await failure(db, ins, [u, kind, 0, "x"]), kind).toBeNull();
  });

  it("test_R10_profile_summary_limited_to_1500_characters", async () => {
    const u = await user();
    const upd = "UPDATE users SET summary = repeat('x', $2::int) WHERE id = $1";
    expect(await failure(db, upd, [u, 1501])).toMatchObject({ code: "23514", constraint: "users_summary_len_ck" });
    expect(await failure(db, upd, [u, 1500])).toBeNull();
  });

  it("test_R10_application_cvs_pdf_only_5MB_one_per_application_and_cascade", async () => {
    const u = await user();
    const { applicationId } = await application(u);
    const ins = "INSERT INTO application_cvs(application_id, filename, mime_type, data) VALUES ($1, 'cv.pdf', $2, $3)";
    expect(await failure(db, ins, [applicationId, "image/png", "\\x00"])).toMatchObject({ code: "23514", constraint: "application_cvs_mime_type_ck" });
    const tooBig = Buffer.alloc(5 * 1024 * 1024 + 1);
    expect(await failure(db, ins, [applicationId, "application/pdf", tooBig])).toMatchObject({ code: "23514", constraint: "application_cvs_size_ck" });
    expect(await failure(db, "INSERT INTO application_cvs(application_id, filename, mime_type, data) VALUES (gen_random_uuid(), 'cv.pdf', 'application/pdf', '\\x00')"))
      .toMatchObject({ code: "23503", constraint: "application_cvs_application_fk" });
    expect(await failure(db, ins, [applicationId, "application/pdf", "\\x00"])).toBeNull();
    expect(await failure(db, ins, [applicationId, "application/pdf", "\\x00"])).toMatchObject({ code: "23505", constraint: "application_cvs_application_uq" });
    await db.query("DELETE FROM applications WHERE id = $1", [applicationId]);
    expect((await db.query("SELECT count(*)::int AS n FROM application_cvs WHERE application_id = $1", [applicationId])).rows[0].n).toBe(0);
  });

  it("test_R10_ai_usage_one_row_per_user_and_day_not_negative_cascade_and_ai_is_off_by_default", async () => {
    const u = await user();
    expect((await db.query("SELECT ai_enabled FROM users WHERE id = $1", [u])).rows[0].ai_enabled).toBe(false);
    const ins = "INSERT INTO ai_usage(user_id, day, calls) VALUES ($1, $2, $3)";
    expect(await failure(db, ins, [u, "2026-12-15", -1])).toMatchObject({ code: "23514", constraint: "ai_usage_calls_ck" });
    expect(await failure(db, ins, ["00000000-0000-0000-0000-000000000000", "2026-12-15", 1])).toMatchObject({ code: "23503", constraint: "ai_usage_user_fk" });
    expect(await failure(db, ins, [u, "2026-12-15", 1])).toBeNull();
    expect(await failure(db, ins, [u, "2026-12-15", 1])).toMatchObject({ code: "23505", constraint: "ai_usage_user_day_uq" });
    expect(await failure(db, ins, [u, "2026-12-16", 1])).toBeNull();
    await db.query("DELETE FROM users WHERE id = $1", [u]);
    expect((await db.query("SELECT count(*)::int AS n FROM ai_usage WHERE user_id = $1", [u])).rows[0].n).toBe(0);
  });

  it("test_R10_foreign_key_rejects_unknown_parent", async () => {
    const err = await failure(db, "INSERT INTO companies(user_id, name) VALUES (gen_random_uuid(), 'Ghost')");
    expect(err).toMatchObject({ code: "23503", constraint: "companies_user_fk" });
  });

  it("test_R10_answer_blank_value_refused_and_key_unique", async () => {
    const { applicationId } = await application(await user());
    const sql = "INSERT INTO application_answers(application_id, field_key, value) VALUES ($1, $2, $3)";
    expect(await failure(db, sql, [applicationId, "k", "  "])).toMatchObject({ code: "23514", constraint: "application_answers_value_not_blank_ck" });
    expect(await failure(db, sql, [applicationId, "k", "v"])).toBeNull();
    expect(await failure(db, sql, [applicationId, "k", "w"])).toMatchObject({ code: "23505", constraint: "application_answers_application_key_uq" });
  });

  it("test_R10_company_name_and_offer_url_unique_per_user", async () => {
    const u = await user();
    await db.query("INSERT INTO companies(user_id, name) VALUES ($1, 'Acme')", [u]);
    expect(await failure(db, "INSERT INTO companies(user_id, name) VALUES ($1, 'ACME')", [u])).toMatchObject({ constraint: "companies_user_name_lower_uq" });
    const { companyId } = await offer(u);
    const sql = "INSERT INTO job_offers(user_id, company_id, title, url) VALUES ($1, $2, 'Dev', 'https://same.test')";
    await db.query(sql, [u, companyId]);
    expect(await failure(db, sql, [u, companyId])).toMatchObject({ constraint: "job_offers_user_url_uq" });
  });

  it("test_R10_user_answer_key_unique_per_user", async () => {
    const u = await user();
    const sql = "INSERT INTO user_answers(user_id, key, text) VALUES ($1, 'salary', '40k')";
    await db.query(sql, [u]);
    expect(await failure(db, sql, [u])).toMatchObject({ code: "23505", constraint: "user_answers_user_key_uq" });
  });
});

describe("R10 foreign keys: CASCADE and RESTRICT", () => {
  it("test_R10_delete_user_deletes_all_their_data", async () => {
    const u = await user();
    const { applicationId } = await application(u);
    await db.query("INSERT INTO application_answers(application_id, field_key, value) VALUES ($1, 'k', 'v')", [applicationId]);
    await db.query("INSERT INTO application_events(application_id, type) VALUES ($1, 'applied')", [applicationId]);
    await db.query("INSERT INTO sessions(user_id, token_hash, expires_at) VALUES ($1, $2, now())", [u, `h-${n++}-${Date.now()}`]);
    await db.query("DELETE FROM users WHERE id = $1", [u]);
    for (const [table, col] of [["companies", "user_id"], ["job_offers", "user_id"], ["applications", "user_id"], ["sessions", "user_id"]]) {
      const r = await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${col} = $1`, [u]);
      expect(r.rows[0].n, table).toBe(0);
    }
    for (const table of ["application_answers", "application_events"]) {
      const r = await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE application_id = $1`, [applicationId]);
      expect(r.rows[0].n, table).toBe(0);
    }
  });

  it("test_R10_company_with_offers_cannot_be_deleted", async () => {
    const { companyId } = await offer(await user());
    const err = await failure(db, "DELETE FROM companies WHERE id = $1", [companyId]);
    expect(err).toMatchObject({ code: "23503", constraint: "job_offers_company_fk" });
  });

  it("test_R10_company_without_offers_can_be_deleted", async () => {
    const c = await db.query("INSERT INTO companies(user_id, name) VALUES ($1, 'Lonely') RETURNING id", [await user()]);
    expect(await failure(db, "DELETE FROM companies WHERE id = $1", [c.rows[0].id])).toBeNull();
  });
});
