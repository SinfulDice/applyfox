// R43/R44: the only place that talks to the AI gateway (OpenAI-compatible /chat/completions).
// The key, the URL and the model come from the server environment only. Nothing the gateway answers with an
// error is passed on: callers get a short, fixed reason.

export class AiError extends Error {
  constructor(public readonly reason: "unavailable" | "invalid", message: string) {
    super(message);
  }
}

export interface AiRequest {
  system: string;
  user: string;
  /** Ask for a JSON object (response_format json_object). */
  json?: boolean;
  maxTokens?: number;
}
export interface AiClient {
  /** True when the key, the model and a valid URL are set. */
  configured: boolean;
  complete(req: AiRequest): Promise<string>;
}

export interface GatewayDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

const TIMEOUT_MS = 45_000;
const RETRY_DELAY_MS = 1_500;

export function createGatewayClient(env: Record<string, string | undefined> = process.env, deps: GatewayDeps = {}): AiClient {
  const key = env.AI_API_KEY?.trim();
  const model = env.AI_MODEL?.trim();
  const base = env.AI_BASE_URL?.trim().replace(/\/+$/, "");
  const configured = !!key && !!model && !!base && /^https?:\/\//.test(base);
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  return {
    configured,
    async complete(req) {
      if (!configured) throw new AiError("unavailable", "not configured");
      const body = JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: req.maxTokens ?? 1500,
        ...(req.json ? { response_format: { type: "json_object" } } : {}),
        messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }],
      });
      // One more try on 429, 5xx and network errors (the gateway can be rate-limited upstream for a moment).
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) await sleep(RETRY_DELAY_MS);
        let status = 0;
        try {
          const res = await doFetch(`${base}/chat/completions`, {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
            body,
            signal: AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS),
          });
          status = res.status;
          if (res.ok) {
            const data = (await res.json().catch(() => null)) as { choices?: { message?: { content?: unknown } }[] } | null;
            const content = data?.choices?.[0]?.message?.content;
            if (typeof content !== "string" || !content.trim()) throw new AiError("invalid", "empty answer");
            return content;
          }
        } catch (e) {
          if (e instanceof AiError) throw e;
          // network error or timeout: try again once
        }
        if (status !== 0 && status !== 429 && status < 500) throw new AiError("unavailable", `gateway status ${status}`);
      }
      throw new AiError("unavailable", "gateway unreachable");
    },
  };
}
