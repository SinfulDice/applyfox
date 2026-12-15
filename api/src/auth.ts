import { createHash, randomBytes } from "node:crypto";

export const SESSION_DAYS = 30;

/** Random 256-bit token given to the client; only its SHA-256 is stored (R13). */
export function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
