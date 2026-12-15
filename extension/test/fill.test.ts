import { readdirSync, readFileSync, existsSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { attachCv, findCvField, runFill, type FillData } from "../src/fill.js";

const data: FillData = {
  profile: { firstName: "Pierre", lastName: "Dupont", email: "p@d.fr", phone: "0600000000", city: "Lyon", linkedinUrl: "https://linkedin.com/in/p" },
  answers: [{ key: "prétentions salariales", text: "40k" }],
  mappings: [],
};
const page = (html: string) => { document.body.innerHTML = html; };
const $ = (sel: string) => document.querySelector<HTMLInputElement>(sel)!;

beforeEach(() => { page(""); });

describe("R21 recognition order", () => {
  it("test_R21_autocomplete_label_name_id_placeholder", () => {
    page(`
      <input id="a" autocomplete="given-name">
      <label for="b">Nom de famille</label><input id="b">
      <input id="c" name="email_address">
      <input id="phone">
      <input id="e" placeholder="Votre ville">`);
    const r = runFill(document, data);
    expect(r.filled.map((f) => f.key)).toEqual(["firstName", "lastName", "email", "phone", "city"]);
    expect($("#a").value).toBe("Pierre");
    expect($("#e").value).toBe("Lyon");
  });
  it("test_R21_prenom_is_not_taken_for_nom", () => {
    page(`<label for="x">Prénom</label><input id="x"><label for="y">Nom</label><input id="y">`);
    runFill(document, data);
    expect([$("#x").value, $("#y").value]).toEqual(["Pierre", "Dupont"]);
  });
  it("test_R21_full_name_and_location_labels_seen_on_a_real_lever_form", () => {
    page(`<label for="n">Full name✱</label><input id="n" name="name"><label for="l">Current location</label><input id="l" name="location">`);
    const r = runFill(document, data);
    expect($("#n").value).toBe("Pierre Dupont");
    expect($("#l").value).toBe("Lyon");
    expect(r.unrecognized).toHaveLength(0);
  });
  it("test_R21_saved_mapping_beats_detection", () => {
    page(`<input id="q1" name="email">`);
    runFill(document, { ...data, mappings: [{ selector: "#q1", profileKey: "city" }] });
    expect($("#q1").value).toBe("Lyon");
  });
  it("test_R21_custom_answer_matched_by_label", () => {
    page(`<label for="s">Vos prétentions salariales</label><input id="s">`);
    expect(runFill(document, data).filled[0].key).toBe("prétentions salariales");
    expect($("#s").value).toBe("40k");
  });
  it("test_R21_user_typed_value_is_not_overwritten", () => {
    page(`<input id="a" name="prenom" value="Paul">`);
    runFill(document, data);
    expect($("#a").value).toBe("Paul");
  });
});

describe("R22 highlighting and counts", () => {
  it("test_R22_green_for_filled_orange_for_unrecognised", () => {
    page(`<input id="a" name="prenom"><input id="b" name="quelle_couleur">`);
    const r = runFill(document, data);
    expect($("#a").style.outline).toContain("rgb(46, 125, 50)");
    expect($("#b").style.outline).toContain("rgb(239, 108, 0)");
    expect([r.filled.length, r.unrecognized.length]).toEqual([1, 1]);
  });
});

describe("R23 React/Vue compatibility", () => {
  it("test_R23_native_setter_then_input_and_change_events", () => {
    page(`<input id="a" name="prenom">`);
    const el = $("#a");
    const events: string[] = [];
    el.addEventListener("input", () => events.push("input"));
    el.addEventListener("change", () => events.push("change"));
    // Simulate a framework that overrides the instance setter (React's value tracker): it must be bypassed.
    const instanceSetter = vi.fn();
    Object.defineProperty(el, "value", { configurable: true, get: () => "", set: instanceSetter });
    runFill(document, data);
    expect(instanceSetter).not.toHaveBeenCalled();
    expect(events).toEqual(["input", "change"]);
  });
});

describe("R24 attach the CV to the file field", () => {
  const cv = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
  // jsdom has no DataTransfer and a read-only `files`: a minimal stand-in records what the code does.
  beforeEach(() => {
    class FakeTransfer { list: File[] = []; items = { add: (f: File) => { this.list.push(f); } }; get files() { return this.list; } }
    (window as unknown as { DataTransfer: unknown }).DataTransfer = FakeTransfer;
  });
  const fileInputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
  const prepare = () => fileInputs().forEach((i) => Object.defineProperty(i, "files", { configurable: true, writable: true, value: [] }));
  const filesOf = (i: HTMLInputElement) => i.files as unknown as File[];

  it("test_R24_cv_goes_to_the_cv_field_not_the_cover_letter_and_change_is_fired", () => {
    page(`<label for="l">Lettre de motivation</label><input type="file" id="l">
          <label for="c">Votre CV</label><input type="file" id="c" accept=".pdf">`);
    prepare();
    const changed = vi.fn();
    $("#c").addEventListener("change", changed);
    expect(attachCv(document, cv)).toEqual({ attached: true, label: "Votre CV" });
    expect(filesOf($("#c"))).toEqual([cv]);
    expect(filesOf($("#l"))).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
  });
  it("test_R24_cv_hint_can_come_from_the_name_or_the_wrapper_text_of_a_hidden_input", () => {
    page(`<input type="file" name="resume_upload" style="display:none">`);
    prepare();
    expect(attachCv(document, cv).attached).toBe(true);
    page(`<div>Déposez votre CV ici <input type="file" style="display:none"></div><input type="file" name="photo">`);
    prepare();
    expect(findCvField(document)?.input.closest("div")).not.toBeNull();
    expect(attachCv(document, cv).attached).toBe(true);
    expect(filesOf(fileInputs()[1])).toEqual([]);
  });
  it("test_R24_a_single_unlabelled_file_field_is_used_but_a_cover_letter_field_never", () => {
    page(`<input type="file" id="a">`);
    prepare();
    expect(attachCv(document, cv).attached).toBe(true);
    page(`<label for="a">Cover letter</label><input type="file" id="a">`);
    prepare();
    expect(attachCv(document, cv)).toEqual({ attached: false });
    expect(filesOf($("#a"))).toEqual([]);
  });
  it("test_R24_two_unlabelled_file_fields_are_ambiguous_nothing_is_attached", () => {
    page(`<input type="file" id="a"><input type="file" id="b">`);
    prepare();
    expect(attachCv(document, cv).attached).toBe(false);
  });
  it("test_R24_field_that_refuses_pdf_or_already_has_a_file_is_left_alone", () => {
    page(`<label for="a">CV</label><input type="file" id="a" accept=".doc,.docx">`);
    prepare();
    expect(attachCv(document, cv).attached).toBe(false);
    page(`<label for="a">CV</label><input type="file" id="a">`);
    prepare();
    Object.defineProperty($("#a"), "files", { configurable: true, writable: true, value: [new File(["x"], "mine.pdf")] });
    expect(attachCv(document, cv).attached).toBe(false);
    expect(filesOf($("#a"))[0].name).toBe("mine.pdf");
  });
  it("test_R24_no_file_field_on_the_page", () => {
    page(`<input name="prenom">`);
    expect(findCvField(document)).toBeNull();
  });
});

describe("R26 never submits", () => {
  it("test_R26_no_submit_event_and_buttons_untouched", () => {
    page(`<form id="f"><input name="prenom"><button id="b" type="submit">Envoyer</button></form>`);
    const submit = vi.fn(); const click = vi.fn();
    $("#f").addEventListener("submit", submit);
    $("#b").addEventListener("click", click);
    runFill(document, data);
    expect(submit).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });
  it("test_R26_source_has_no_submit_or_click_call", () => {
    for (const f of readdirSync("src").filter((x) => x.endsWith(".ts"))) {
      const code = readFileSync(`src/${f}`, "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
      expect(code, f).not.toMatch(/\.submit\(|requestSubmit|\.click\(|Event\("submit"|dispatchEvent\(new (Mouse|Pointer)Event/);
    }
  });
});

describe("R32 / R33 / R34 manifest, French UI, icon", () => {
  const manifest = JSON.parse(readFileSync("static/manifest.json", "utf8"));
  it("test_R32_manifest_v3_for_firefox", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.browser_specific_settings.gecko.id).toBeTruthy();
  });
  it("test_R33_pages_are_in_french", () => {
    for (const f of ["popup.html", "options.html"]) expect(readFileSync(`static/${f}`, "utf8")).toContain('lang="fr"');
  });
  it("test_R34_custom_icon_svg_and_png_48_96", () => {
    for (const f of ["icon.svg", "icon-48.png", "icon-96.png"]) expect(existsSync(`static/icons/${f}`), f).toBe(true);
    expect(manifest.icons).toEqual({ "48": "icons/icon-48.png", "96": "icons/icon-96.png" });
  });
});

describe("R5 no secret in the extension", () => {
  it("test_R5_extension_contains_no_password_or_db_url", () => {
    for (const f of readdirSync("src")) expect(readFileSync(`src/${f}`, "utf8"), f).not.toMatch(/postgres:\/\/|POSTGRES_|API_DB_PASSWORD/);
  });
});
