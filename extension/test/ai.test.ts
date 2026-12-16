import { describe, expect, it } from "vitest";
import { aiErrorMessage, aiNoteMessage, aiUsable, valueForKey } from "../src/ai.js";
import { ApiError } from "../src/api.js";

describe("R43 the AI is usable only when configured, switched on and calls remain", () => {
  const status = { available: true, enabled: true, remaining: 5, limit: 30 };
  it("test_R43_all_three_conditions_are_needed", () => {
    expect(aiUsable(status)).toBe(true);
    expect(aiUsable({ ...status, available: false })).toBe(false);
    expect(aiUsable({ ...status, enabled: false })).toBe(false);
    expect(aiUsable({ ...status, remaining: 0 })).toBe(false);
    expect(aiUsable({ ...status, remaining: null, limit: null })).toBe(true); // no limit
    expect(aiUsable(null)).toBe(false);
    expect(aiUsable(undefined)).toBe(false);
  });
});

describe("R44 what the user is told when the AI is not used", () => {
  it("test_R44_each_fallback_reason_has_a_french_message_and_disabled_has_none", () => {
    expect(aiNoteMessage("unavailable")).toMatch(/indisponible/);
    expect(aiNoteMessage("quota")).toMatch(/Plafond/);
    expect(aiNoteMessage("invalid")).toMatch(/inutilisable/);
    expect(aiNoteMessage("disabled")).toBeNull();
    expect(aiNoteMessage(undefined)).toBeNull();
  });
  it("test_R44_errors_are_explained_by_their_status", () => {
    expect(aiErrorMessage(new ApiError(429))).toMatch(/Plafond/);
    expect(aiErrorMessage(new ApiError(503))).toMatch(/indisponible/);
    expect(aiErrorMessage(new ApiError(500))).toMatch(/échoué/);
    expect(aiErrorMessage(new TypeError("network"))).toMatch(/échoué/);
  });
});

describe("R46 the value to put in a field comes from the profile, never from the AI", () => {
  const profile = { firstName: "Camille", lastName: "Durand", email: "c@d.fr", phone: null, city: "" };
  it("test_R46_known_keys_give_the_profile_value_and_full_name_joins_first_and_last", () => {
    expect(valueForKey(profile, "email")).toBe("c@d.fr");
    expect(valueForKey(profile, "fullName")).toBe("Camille Durand");
    expect(valueForKey({ lastName: "Durand" }, "fullName")).toBe("Durand");
    expect(valueForKey({}, "fullName")).toBeNull();
  });
  it("test_R46_an_empty_value_or_an_unknown_key_gives_null", () => {
    expect(valueForKey(profile, "phone")).toBeNull();
    expect(valueForKey(profile, "city")).toBeNull();
    expect(valueForKey(profile, "password")).toBeNull();
    expect(valueForKey({ password: "secret" } as Record<string, string>, "password")).toBeNull();
    expect(valueForKey(profile, "constructor")).toBeNull();
  });
});
