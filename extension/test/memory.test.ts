import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MEMORY_TTL_MS, forgetCurrentApplication, forgetMemory, isFresh, loadCurrentApplication, loadMemory, minutesAgo, saveCurrentApplication, saveMemory, siteKey,
  type CurrentApplication, type TailorMemory,
} from "../src/memory.js";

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

describe("R51 the application in progress is remembered per site", () => {
  const application = (over: Partial<CurrentApplication> = {}): CurrentApplication => ({ company: "Acme", title: "Dev", url: "https://careers.acme.com/jobs/1", savedAt: Date.now(), ...over });
  it("test_R51_every_page_of_a_site_finds_the_same_application_and_another_site_does_not", async () => {
    await saveCurrentApplication(siteKey("careers.acme.com"), application());
    expect(await loadCurrentApplication(siteKey("apply.acme.com"))).toMatchObject({ company: "Acme", url: "https://careers.acme.com/jobs/1" });
    expect(await loadCurrentApplication(siteKey("jobs.other.com"))).toBeNull();
  });
  it("test_R51_it_expires_after_2_hours_and_the_expired_entry_is_dropped", async () => {
    await saveCurrentApplication("acme.com", application({ savedAt: Date.now() - MEMORY_TTL_MS - 1000 }));
    expect(await loadCurrentApplication("acme.com")).toBeNull();
    expect((store.currentApplication as Record<string, unknown>)["acme.com"]).toBeUndefined();
  });
  it("test_R51_other_offer_forgets_it_and_the_tailored_cv_memory_is_left_alone", async () => {
    await saveCurrentApplication("acme.com", application());
    await saveMemory("acme.com", memory());
    await forgetCurrentApplication("acme.com");
    expect(await loadCurrentApplication("acme.com")).toBeNull();
    expect(await loadMemory("acme.com")).not.toBeNull();
  });
  it("test_R51_only_the_company_the_title_and_the_url_are_kept", async () => {
    await saveCurrentApplication("acme.com", application());
    expect(Object.keys((store.currentApplication as Record<string, object>)["acme.com"]).sort()).toEqual(["company", "savedAt", "title", "url"]);
  });
});
