import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveBlob } from "../src/api.js";

const download = vi.fn(async (_options: unknown) => 1);
beforeEach(() => {
  download.mockClear();
  (globalThis as unknown as { browser: unknown }).browser = { downloads: { download } };
});

describe("downloads from the popup", () => {
  it("test_R26_download_uses_a_data_url_that_outlives_the_popup_and_no_save_dialog", async () => {
    const name = await saveBlob(new Blob(["%PDF-1.4 hello"], { type: "application/pdf" }), "cv-adapte.pdf");
    expect(name).toBe("cv-adapte.pdf");
    const options = download.mock.calls[0][0] as { url: string; filename: string; saveAs: boolean };
    expect(options.url.startsWith("data:application/pdf;base64,")).toBe(true); // not blob:, which dies with the popup
    expect(atob(options.url.split(",")[1])).toBe("%PDF-1.4 hello");
    expect(options.saveAs).toBe(false); // a dialog would take the focus and close the popup
  });
  it("test_R26_download_file_names_cannot_contain_path_separators", async () => {
    expect(await saveBlob(new Blob(["x"]), "../évil/cv:1.pdf")).toBe(".._évil_cv_1.pdf");
    expect(await saveBlob(new Blob(["x"]), "")).toBe("cv.pdf");
  });
});
