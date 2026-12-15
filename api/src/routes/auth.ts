import argon2 from "argon2";
import { eq, sql } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { newToken, SESSION_DAYS, hashToken } from "../auth.js";
import type { Db } from "../db/client.js";
import { sessions, users } from "../db/schema.js";

const credentials = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(200), // R12: 8 characters minimum
});

export const authRoutes = (db: Db): FastifyPluginAsync => async (app) => {
  app.post("/auth/register", async (req, reply) => {
    const { email, password } = credentials.parse(req.body);
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id }); // R12
    const [user] = await db.insert(users).values({ email, passwordHash }).returning({ id: users.id });
    return reply.code(201).send({ id: user.id }); // duplicate email -> 23505 -> 409
  });

  app.post("/auth/login", async (req, reply) => {
    const { email, password } = credentials.parse(req.body);
    const [user] = await db.select().from(users).where(sql`lower(${users.email}) = lower(${email})`);
    // Same answer for "unknown email" and "wrong password": do not reveal which accounts exist.
    if (!user || !(await argon2.verify(user.passwordHash, password))) {
      return reply.code(401).send({ error: "invalid_credentials" });
    }
    const { token, hash } = newToken();
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000);
    await db.insert(sessions).values({ userId: user.id, tokenHash: hash, expiresAt });
    return { token, expiresAt };
  });

  app.post("/auth/logout", async (req, reply) => {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(req.token)));
    return reply.code(204).send();
  });
};
