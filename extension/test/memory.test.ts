import { beforeEach, describe, expect, it, vi } from "vitest";
import { MEMORY_TTL_MS, forgetMemory, isFresh, loadMemory, minutesAgo, saveMemory, siteKey, type TailorMemory } from "../src/memory.js";

const memory = (over: Partial<TailorMemory> = {}): TailorMemory => ({
  selection: { entryIds: ["a", "b"], jobTitle: "Développeur React" }, offerTitle: "Développeur React", offerUrl: "https://jobs.lever.co/acme/1", savedAt: Date.now(), ...over,
});

// A minimal browser.storage.local: what the extension keeps is exactly what the test sees.
let store: Record<string, unknown>;
beforeEach(() => {
  store = {};
  (globalThis as unknown as { browser: unknown }).browser = {
    storage: { local: {
      get: vi.fn(async (key: string) => ({ [key]: store[key] })),
      set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(store, values); }),
    } },
  };
});

describe("R39 which pages count as the same site", () => {
  it("test_R39_site_key_ignores_subdomains_and_handles_co_uk_style_suffixes", () => {
    expect(siteKey("jobs.lever.co")).toBe("lever.co");
    expect(siteKey("apply.lever.co")).toBe("lever.co");
    expect(siteKey("boards.greenhouse.io")).toBe("greenhouse.io");
    expect(siteKey("careers.acme.com")).toBe("acme.com");
    expect(siteKey("acme.com")).toBe("acme.com");
    expect(siteKey("careers.acme.co.uk")).toBe("acme.co.uk");
    expect(siteKey("APPLY.ACME.CO.UK")).toBe("acme.co.uk");
    expect(siteKey("localhost")).toBe("localhost");
  });
});

describe("R39 the tailored CV is remembered for 2 hours", () => {
  it("test_R39_a_memory_is_fresh_for_2_hours_and_not_after", () => {
    const now = Date.now();
    expect(MEMORY_TTL_MS).toBe(7_200_000);
    expect(isFresh(memory({ savedAt: now - 60_000 }), now)).toBe(true);
    expect(isFresh(memory({ savedAt: now - MEMORY_TTL_MS }), now)).toBe(true);
    expect(isFresh(memory({ savedAt: now - MEMORY_TTL_MS - 1 }), now)).toBe(false);
    expect(isFresh(memory({ savedAt: now + 60_000 }), now)).toBe(false); // a date in the future is not trusted
  });
  it("test_R39_age_is_written_in_french", () => {
    const now = Date.now();
    expect(minutesAgo(memory({ savedAt: now - 10_000 }), now)).toBe("à l'instant");
    expect(minutesAgo(memory({ savedAt: now - 12 * 60_000 }), now)).toBe("il y a 12 min");
    expect(minutesAgo(memory({ savedAt: now - 75 * 60_000 }), now)).toBe("il y a 1 h 15");
  });
  it("test_R39_save_then_load_returns_the_selection_the_title_and_the_offer_url_for_that_site_only", async () => {
    await saveMemory("lever.co", memory());
    expect(await loadMemory("lever.co")).toMatchObject({ offerTitle: "Développeur React", offerUrl: "https://jobs.lever.co/acme/1", selection: { entryIds: ["a", "b"] } });
    expect(await loadMemory("greenhouse.io")).toBeNull();
  });
  it("test_R39_only_the_latest_selection_per_site_is_kept_and_other_sites_are_untouched", async () => {
    await saveMemory("lever.co", memory({ offerTitle: "Premier" }));
    await saveMemory("acme.com", memory({ offerTitle: "Autre site" }));
    await saveMemory("lever.co", memory({ offerTitle: "Second" }));
    expect((await loadMemory("lever.co"))?.offerTitle).toBe("Second");
    expect((await loadMemory("acme.com"))?.offerTitle).toBe("Autre site");
  });
  it("test_R39_an_expired_memory_is_not_returned_and_is_erased_from_the_storage", async () => {
    await saveMemory("lever.co", memory({ savedAt: Date.now() - MEMORY_TTL_MS - 5_000 }));
    expect(await loadMemory("lever.co")).toBeNull();
    expect((store.tailorMemory as Record<string, unknown>)["lever.co"]).toBeUndefined();
  });
  it("test_R39_forget_erases_the_memory_of_that_site", async () => {
    await saveMemory("lever.co", memory());
    await saveMemory("acme.com", memory());
    await forgetMemory("lever.co");
    expect(await loadMemory("lever.co")).toBeNull();
    expect(await loadMemory("acme.com")).not.toBeNull();
  });
  it("test_R35_R39_the_offer_text_is_never_stored_only_selection_title_and_url", async () => {
    await saveMemory("lever.co", memory());
    expect(Object.keys((store.tailorMemory as Record<string, object>)["lever.co"]).sort()).toEqual(["offerTitle", "offerUrl", "savedAt", "selection"]);
  });
});
