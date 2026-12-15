// The extension knows two things only: the API URL and the session token (R5).
export const API_URL = "http://127.0.0.1:3000";

export class ApiError extends Error {
  constructor(public status: number) {
    super(`API ${status}`);
  }
}

export const getToken = async () => ((await browser.storage.local.get("token")).token as string | undefined) ?? null;
export const setToken = (token: string) => browser.storage.local.set({ token });
export const clearToken = () => browser.storage.local.remove("token");

export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const token = await getToken();
  const res = await fetch(API_URL + path, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && token && !path.startsWith("/auth/")) await clearToken();
  if (!res.ok) throw new ApiError(res.status);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const PROFILE_FIELDS = [
  ["firstName", "Prénom"], ["lastName", "Nom"], ["email", "Email"], ["phone", "Téléphone"], ["city", "Ville"],
  ["jobTitle", "Titre recherché"], ["linkedinUrl", "LinkedIn"], ["websiteUrl", "GitHub / site"], ["availability", "Disponibilité"],
] as const;
export type ProfileKey = (typeof PROFILE_FIELDS)[number][0];

export const STATUS_LABELS: Record<string, string> = {
  draft: "Brouillon", applied: "Postulé", interview: "Entretien", offer: "Offre", rejected: "Refusé", withdrawn: "Retiré",
};

/** Tiny DOM helper: builds nodes with textContent only, so no HTML injection is possible. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  Object.assign(el, props);
  el.append(...children);
  return el;
}
