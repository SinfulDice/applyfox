// Small pure helpers of the AI features (R41-R47), kept apart from the DOM code so they can be tested.
import { ApiError, type AiNote, type AiStatus } from "./api.js";

/** Is the AI usable right now: configured on the server, switched on by the user, calls left (R43). */
export const aiUsable = (status: AiStatus | null | undefined): boolean => !!status && status.available && status.enabled && (status.remaining === null || status.remaining > 0);

/** Why the proposal fell back to keywords (R44). "disabled" is the normal state: nothing to say. */
export function aiNoteMessage(note: AiNote | undefined): string | null {
  switch (note) {
    case "unavailable": return "IA indisponible : tri par mots-clés.";
    case "quota": return "Plafond d'appels IA atteint aujourd'hui : tri par mots-clés.";
    case "invalid": return "Réponse de l'IA inutilisable : tri par mots-clés.";
    default: return null;
  }
}

/** What to tell the user when an AI call fails (R44). */
export function aiErrorMessage(e: unknown): string {
  if (e instanceof ApiError && e.status === 429) return "Plafond d'appels IA atteint aujourd'hui.";
  if (e instanceof ApiError && e.status === 503) return "IA indisponible pour le moment.";
  return "L'appel à l'IA a échoué.";
}

export const PROFILE_VALUE_KEYS = ["firstName", "lastName", "fullName", "email", "phone", "city", "jobTitle", "linkedinUrl", "websiteUrl", "availability"] as const;

/** The value of a profile key; `fullName` is the first and last name together (R46). Null when it is empty. */
export function valueForKey(profile: Record<string, string | null | undefined>, key: string): string | null {
  if (key === "fullName") return [profile.firstName, profile.lastName].filter(Boolean).join(" ") || null;
  return (PROFILE_VALUE_KEYS as readonly string[]).includes(key) ? profile[key] || null : null;
}
