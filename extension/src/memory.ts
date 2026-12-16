// R39: the last tailored CV is remembered per site for 2 hours, so it can be attached on the application form page
// (often another page of the same site). Only the selection, the title and the URL of the offer are kept, never the offer text.
import type { TailorSelection } from "./api.js";

export const MEMORY_TTL_MS = 2 * 60 * 60 * 1000;
const KEY = "tailorMemory";

export interface TailorMemory { selection: TailorSelection; offerTitle: string; offerUrl: string; savedAt: number }

/** jobs.lever.co and apply.lever.co are the same site; so are careers.acme.co.uk and apply.acme.co.uk. */
export function siteKey(hostname: string): string {
  const parts = hostname.toLowerCase().split(".");
  if (parts.length <= 2) return parts.join(".");
  const secondLevel = parts[parts.length - 2];
  const compoundSuffix = parts[parts.length - 1].length === 2 && ["co", "com", "org", "net", "gov", "gouv", "ac"].includes(secondLevel);
  return parts.slice(compoundSuffix ? -3 : -2).join(".");
}

export const isFresh = (m: { savedAt: number }, now = Date.now()) => now - m.savedAt >= 0 && now - m.savedAt <= MEMORY_TTL_MS;

export function minutesAgo(m: TailorMemory, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - m.savedAt) / 60_000));
  return min < 1 ? "à l'instant" : min < 60 ? `il y a ${min} min` : `il y a ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}

type Store = Record<string, TailorMemory>;
const read = async (): Promise<Store> => ((await browser.storage.local.get(KEY))[KEY] as Store | undefined) ?? {};

/** The remembered CV for this site, or null (expired entries are dropped). */
export async function loadMemory(site: string): Promise<TailorMemory | null> {
  const store = await read();
  const m = store[site];
  if (m && isFresh(m)) return m;
  if (m) { delete store[site]; await browser.storage.local.set({ [KEY]: store }); }
  return null;
}
export async function saveMemory(site: string, memory: TailorMemory) {
  const store = await read();
  store[site] = memory; // only the latest per site
  await browser.storage.local.set({ [KEY]: store });
}
// R51: the application in progress on a site (company, job title, offer URL), so that every page of a multi-page form
// is attached to the same application. Same 2 hours; never the text of the offer.
export interface CurrentApplication { company: string; title: string; url: string; savedAt: number }
const APPLICATION_KEY = "currentApplication";
type ApplicationStore = Record<string, CurrentApplication>;
const readApplications = async (): Promise<ApplicationStore> =>
  ((await browser.storage.local.get(APPLICATION_KEY))[APPLICATION_KEY] as ApplicationStore | undefined) ?? {};

export async function loadCurrentApplication(site: string): Promise<CurrentApplication | null> {
  const store = await readApplications();
  const a = store[site];
  if (a && isFresh(a)) return a;
  if (a) { delete store[site]; await browser.storage.local.set({ [APPLICATION_KEY]: store }); }
  return null;
}
export async function saveCurrentApplication(site: string, application: CurrentApplication) {
  const store = await readApplications();
  store[site] = application;
  await browser.storage.local.set({ [APPLICATION_KEY]: store });
}
export async function forgetCurrentApplication(site: string) {
  const store = await readApplications();
  delete store[site];
  await browser.storage.local.set({ [APPLICATION_KEY]: store });
}

export async function forgetMemory(site: string) {
  const store = await read();
  delete store[site];
  await browser.storage.local.set({ [KEY]: store });
}
