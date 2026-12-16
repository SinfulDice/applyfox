// R43/R44: who may use the AI, how many times, and what happens when it cannot be used.
import { sql, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { aiUsage, users } from "../db/schema.js";
import { AiError, type AiClient } from "./client.js";

export type AiReason = "disabled" | "unavailable" | "quota" | "invalid";

/** The AI cannot be used for this request; `reason` is the fixed, safe explanation (R44). */
export class AiRefusal extends Error {
  constructor(public readonly reason: AiReason) {
    super(reason);
  }
}

/** R43: no daily limit unless AI_DAILY_LIMIT is an integer >= 1 (null = unlimited). */
export const dailyLimit = (env: Record<string, string | undefined> = process.env): number | null => {
  const n = Number(env.AI_DAILY_LIMIT);
  return Number.isInteger(n) && n >= 1 ? n : null;
};
const today = () => new Date().toISOString().slice(0, 10); // UTC day

export async function aiStatus(db: Db, client: AiClient, userId: string, limit: number | null) {
  const [user] = await db.select({ enabled: users.aiEnabled }).from(users).where(eq(users.id, userId));
  const [usage] = await db.select({ calls: aiUsage.calls }).from(aiUsage).where(sql`${aiUsage.userId} = ${userId} AND ${aiUsage.day} = ${today()}`);
  return { available: client.configured, enabled: user.enabled, remaining: limit === null ? null : Math.max(0, limit - (usage?.calls ?? 0)), limit };
}

/**
 * Runs one AI task for a user. Order of the checks: server configured, user switch on, daily limit (the slot is taken
 * atomically before the call, so parallel requests cannot exceed it). Any failure becomes an AiRefusal.
 */
export async function useAi<T>(db: Db, client: AiClient, userId: string, limit: number | null, task: (client: AiClient) => Promise<T>): Promise<T> {
  if (!client.configured) throw new AiRefusal("unavailable");
  const [user] = await db.select({ enabled: users.aiEnabled }).from(users).where(eq(users.id, userId));
  if (!user?.enabled) throw new AiRefusal("disabled");
  const slot = await db
    .insert(aiUsage)
    .values({ userId, day: today(), calls: 1 })
    .onConflictDoUpdate({ target: [aiUsage.userId, aiUsage.day], set: { calls: sql`${aiUsage.calls} + 1` }, ...(limit === null ? {} : { setWhere: sql`${aiUsage.calls} < ${limit}` }) })
    .returning({ calls: aiUsage.calls });
  if (!slot.length) throw new AiRefusal("quota");
  try {
    return await task(client);
  } catch (e) {
    if (e instanceof AiError) throw new AiRefusal(e.reason);
    throw e;
  }
}
