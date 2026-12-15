import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, failure, newUser } from "./helpers.js";

const api = apiClient();
const emails: string[] = [];

beforeAll(() => api.connect());
afterAll(async () => {
  await api.query("DELETE FROM users WHERE email = ANY($1)", [emails]);
  await api.end();
});

describe("R4 api_user: minimal rights", () => {
  it("test_R4_insert_select_update_delete_allowed", async () => {
    const email = `r4-${Date.now()}@test.local`;
    emails.push(email);
    const id = await newUser(api, email);
    await api.query("UPDATE users SET city = 'Paris' WHERE id = $1", [id]);
    const r = await api.query("SELECT city FROM users WHERE id = $1", [id]);
    expect(r.rows[0].city).toBe("Paris");
    await api.query("DELETE FROM users WHERE id = $1", [id]);
  });

  it("test_R4_drop_table_refused", async () => {
    expect((await failure(api, "DROP TABLE users"))?.code).toBe("42501");
  });

  it("test_R4_create_table_refused", async () => {
    expect((await failure(api, "CREATE TABLE intruder (id int)"))?.code).toBe("42501");
  });

  it("test_R4_truncate_and_alter_refused", async () => {
    expect((await failure(api, "TRUNCATE users"))?.code).toBe("42501");
    expect((await failure(api, "ALTER TABLE users ADD COLUMN x int"))?.code).toBe("42501");
  });

  it("test_R4_not_superuser_and_cannot_create_roles", async () => {
    const r = await api.query("SELECT rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = current_user");
    expect(r.rows[0]).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false });
  });

  it("test_R3_api_user_owns_no_table", async () => {
    const r = await api.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user");
    expect(r.rows[0].n).toBe(0);
  });
});
