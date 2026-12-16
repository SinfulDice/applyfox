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

/** fetch with the session token. Throws ApiError on any non-2xx answer (a 401 also forgets the token). */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getToken();
  const res = await fetch(API_URL + path, {
    ...init,
    headers: { ...(init.headers as Record<string, string>), ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  if (res.status === 401 && token && !path.startsWith("/auth/")) await clearToken();
  if (!res.ok) throw new ApiError(res.status);
  return res;
}

export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await apiFetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

// ---- CV (R17-R19) ----
export interface CvMeta { filename: string; size: number; updatedAt: string }
export interface EntrySuggestion { title: string; organization: string | null; startDate: string | null; endDate: string | null; description: string | null }
export type EntryKind = "experience" | "education" | "project" | "skill" | "language" | "interest";
export interface Suggestions {
  profile: Partial<Record<ProfileKey | "summary", string>>;
  experiences: EntrySuggestion[];
  educations: EntrySuggestion[];
  projects: EntrySuggestion[];
  skills: EntrySuggestion[];
  languages: EntrySuggestion[];
  interests: EntrySuggestion[];
}
export interface Entry extends EntrySuggestion { id: string; kind: EntryKind; position: number }

// ---- tailored CV (R36-R40) ----
export interface TailorItem { id: string; kind: EntryKind; title: string; score: number; matched: string[]; reason?: string; kept: boolean }
export type AiNote = "disabled" | "unavailable" | "quota" | "invalid";
export interface TailorProposal { jobTitle: string; profileJobTitle: string | null; lowMatch: boolean; source: "ai" | "keywords"; aiNote?: AiNote; items: TailorItem[] }
/** R43: is the AI configured on the server, switched on by this user, and how many calls are left today. */
export interface AiAnswer { answer: string; warnings: string[] }
export interface AiStatus { available: boolean; enabled: boolean; remaining: number | null; limit: number | null }
export interface OfferInfo { company: string | null; jobTitle: string | null; location: string | null; contract: string | null }
export interface TailorSelection { entryIds: string[]; jobTitle: string | null; summary?: string | null }

const nameOf = (res: Response, fallback: string) =>
  decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallback);

/** R38: the PDF of the selection the user validated. */
export async function fetchTailoredCv(selection: TailorSelection): Promise<{ name: string; bytes: ArrayBuffer }> {
  const res = await apiFetch("/cv/tailored", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(selection) });
  return { name: nameOf(res, "cv-adapte.pdf"), bytes: await res.arrayBuffer() };
}

/**
 * Saves a blob through the downloads API, straight into the Downloads folder (no save dialog: a dialog takes the focus and
 * closes the popup, which would kill the blob: URL before Firefox reads it). data: URLs are refused by downloads.download.
 * Waits for the end of the download so that a failure is reported instead of lost.
 */
export async function saveBlob(blob: Blob, filename: string) {
  const safe = filename.replace(/[\\/:*?"<>|]/g, "_") || "cv.pdf";
  const url = URL.createObjectURL(blob);
  try {
    const id = await browser.downloads.download({ url, filename: safe, saveAs: false, conflictAction: "uniquify" });
    for (let i = 0; i < 50; i++) {
      const [item] = await browser.downloads.search({ id });
      if (item?.state === "complete") return safe;
      if (item?.state === "interrupted") throw new Error(`download interrupted: ${item.error ?? "unknown"}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    return safe; // still running after 5 s: the browser carries on
  } finally { setTimeout(() => URL.revokeObjectURL(url), 60_000); }
}
/** Returns the file name (to tell the user where the file went). */
export const downloadFrom = async (path: string, init?: RequestInit) => {
  const res = await apiFetch(path, init);
  return saveBlob(await res.blob(), nameOf(res, "cv.pdf"));
};

export type ImportWarning = "no_text" | "nothing_found" | "entries_truncated" | "no_name" | "no_experience";
export const uploadCv = async (file: File): Promise<{ cv: CvMeta; suggestions: Suggestions; warnings: ImportWarning[] }> =>
  (await apiFetch(`/cv?filename=${encodeURIComponent(file.name)}`, { method: "PUT", headers: { "content-type": "application/pdf" }, body: file })).json();

/** The current CV as bytes, or null if there is none yet. */
export async function fetchCvFile(): Promise<{ name: string; bytes: ArrayBuffer } | null> {
  try {
    const res = await apiFetch("/cv/file");
    const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "cv.pdf");
    return { name, bytes: await res.arrayBuffer() };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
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
