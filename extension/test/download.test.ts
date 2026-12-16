import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveBlob } from "../src/api.js";

const download = vi.fn(async (_options: unknown) => 7);
const search = vi.fn(async (_query: unknown): Promise<{ state: string; error?: string }[]> => [{ state: "complete" }]);
beforeEach(() => {
  download.mockClear();
  search.mockClear();
  (globalThis as unknown as { browser: unknown }).browser = { downloads: { download, search } };
  URL.createObjectURL = vi.fn(() => "blob:moz-extension://x/1");
  URL.revokeObjectURL = vi.fn();
});

describe("downloads from the popup", () => {
  it("test_R26_download_goes_to_the_downloads_folder_without_a_save_dialog_with_a_blob_url", async () => {
    const name = await saveBlob(new Blob(["%PDF-1.4 hello"], { type: "application/pdf" }), "cv-adapte.pdf");
    expect(name).toBe("cv-adapte.pdf");
    const options = download.mock.calls[0][0] as { url: string; filename: string; saveAs: boolean };
    expect(options.url.startsWith("blob:")).toBe(true); // Firefox refuses data: URLs in downloads.download
    expect(options.saveAs).toBe(false); // a dialog would take the focus and close the popup, killing the blob URL
  });
  it("test_R26_an_interrupted_download_is_reported_not_lost", async () => {
    search.mockResolvedValueOnce([{ state: "interrupted", error: "FILE_ACCESS_DENIED" }]);
    await expect(saveBlob(new Blob(["x"]), "cv.pdf")).rejects.toThrow("FILE_ACCESS_DENIED");
  });
  it("test_R26_download_file_names_cannot_contain_path_separators", async () => {
    expect(await saveBlob(new Blob(["x"]), "../évil/cv:1.pdf")).toBe(".._évil_cv_1.pdf");
    expect(await saveBlob(new Blob(["x"]), "")).toBe("cv.pdf");
  });
});
