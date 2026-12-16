import cors from "@fastify/cors";
import { and, eq, gt } from "drizzle-orm";
import Fastify from "fastify";
import { ZodError } from "zod";
import { hashToken } from "./auth.js";
import type { Db } from "./db/client.js";
import { sessions } from "./db/schema.js";
import { applicationRoutes } from "./routes/applications.js";
import { createGatewayClient, type AiClient } from "./ai/client.js";
import { AiRefusal, dailyLimit } from "./ai/service.js";
import type { RenderCv } from "./cv/service.js";
import { aiRoutes } from "./routes/ai.js";
import { authRoutes } from "./routes/auth.js";
import { cvRoutes } from "./routes/cv.js";
import { profileRoutes } from "./routes/profile.js";

declare module "fastify" {
  interface FastifyRequest {
    userId: string;
    token: string;
  }
}

const PUBLIC_ROUTES = new Set(["POST /auth/register", "POST /auth/login", "GET /health"]);

export function buildApp(db: Db, options: { renderCv?: RenderCv; ai?: AiClient; aiLimit?: number | null } = {}) {
  const ai = options.ai ?? createGatewayClient();
  const aiLimit = options.aiLimit !== undefined ? options.aiLimit : dailyLimit();
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024 });
  // The extension runs on moz-extension:// origins; the bearer token (not cookies) protects the API.
  app.register(cors, { origin: true, methods: ["GET", "POST", "PUT", "PATCH", "DELETE"] });

  // R7: every route except register/login/health needs a valid, unexpired session token.
  app.addHook("onRequest", async (req, reply) => {
    if (req.method === "OPTIONS" || PUBLIC_ROUTES.has(`${req.method} ${req.url.split("?")[0]}`)) return;
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const [session] = token
      ? await db
          .select({ userId: sessions.userId })
          .from(sessions)
          .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
      : [];
    if (!session) return reply.code(401).send({ error: "unauthorized" });
    req.userId = session.userId;
    req.token = token;
  });

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "invalid_request", issues: err.issues });
    // Drizzle wraps the PostgreSQL error: the SQLSTATE is on err.cause.
    const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
    if (code === "23505") return reply.code(409).send({ error: "conflict" });
    if (code === "23514" || code === "23503") return reply.code(400).send({ error: "constraint_violation" });
    const status = (err as { statusCode?: number }).statusCode;
    // R44: the AI cannot be used. The reason is one of a few fixed words, never the gateway's own message.
    if (err instanceof AiRefusal) {
      return err.reason === "quota" ? reply.code(429).send({ error: "ai_quota" }) : reply.code(503).send({ error: "ai_unavailable", reason: err.reason });
    }
    if (status === 404) return reply.code(404).send({ error: "not_found" });
    if (status === 409) return reply.code(409).send({ error: "conflict" });
    if (status && status < 500) return reply.code(status).send({ error: "bad_request" });
    app.log.error(err);
    return reply.code(500).send({ error: "internal_error" });
  });

  app.get("/health", async () => ({ ok: true }));
  app.register(authRoutes(db));
  app.register(profileRoutes(db));
  app.register(cvRoutes(db, options.renderCv, ai, aiLimit));
  app.register(aiRoutes(db, ai, aiLimit));
  app.register(applicationRoutes(db, options.renderCv));
  return app;
}
