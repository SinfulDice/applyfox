import pg from "pg";

// Credentials come from the root .env (git-ignored); nothing is hard-coded here.
try {
  process.loadEnvFile(new URL("../../../.env", import.meta.url));
} catch {
  // already provided by the environment (CI, shell)
}

const { POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, API_DB_PASSWORD } = process.env;
const host = "127.0.0.1:5432";

export const ownerClient = () =>
  new pg.Client({ connectionString: `postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@${host}/${POSTGRES_DB}` });
export const apiClient = () =>
  new pg.Client({ connectionString: `postgres://api_user:${API_DB_PASSWORD}@${host}/${POSTGRES_DB}` });

/** Runs a query and returns the PostgreSQL error (code + constraint), or null if it succeeded. */
export async function failure(client: pg.Client, sql: string, params: unknown[] = []) {
  try {
    await client.query(sql, params);
    return null;
  } catch (e) {
    const err = e as pg.DatabaseError;
    return { code: err.code, constraint: err.constraint, message: err.message };
  }
}

/** Creates a user with the api role and returns its id; the test deletes it in afterEach (cascade). */
export async function newUser(client: pg.Client, email: string) {
  const r = await client.query("INSERT INTO users(email, password_hash) VALUES ($1, 'x') RETURNING id", [email]);
  return r.rows[0].id as string;
}

export const apiUrl = () => `postgres://api_user:${API_DB_PASSWORD}@${host}/${POSTGRES_DB}`;
