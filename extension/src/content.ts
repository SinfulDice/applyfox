import { GREEN, attachCv, findCvField, readOffer, runFill, setValue, type FillData } from "./fill.js";

type Msg =
  | { type: "fill"; data: FillData }
  | { type: "fillOne"; selector: string; value: string; key: string }
  | { type: "offer" }
  | { type: "cvField" }
  | { type: "attachCv"; name: string; bytes: ArrayBuffer }
  | { type: "pageInfo" }
  | { type: "collect" };

declare global { interface Window { __applyfoxLoaded?: boolean } }

if (!window.__applyfoxLoaded) {
  window.__applyfoxLoaded = true;
  const filledNodes = new Map<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>();
  const keys = new Map<string, string>(); // selector -> profile/answer key

  browser.runtime.onMessage.addListener((raw: unknown) => {
    const msg = raw as Msg;
    if (msg.type === "fill") {
      const report = runFill(document, msg.data, filledNodes);
      report.filled.forEach((f) => keys.set(f.selector, f.key));
      return Promise.resolve(report);
    }
    if (msg.type === "fillOne") {
      const el = document.querySelector<HTMLInputElement>(msg.selector);
      const ok = !!el && setValue(el, msg.value);
      if (ok && el) { el.style.outline = `2px solid ${GREEN}`; filledNodes.set(msg.selector, el); keys.set(msg.selector, msg.key); }
      return Promise.resolve({ ok });
    }
    if (msg.type === "offer") return Promise.resolve(readOffer(document)); // R35: read only, nothing is changed in the page
    if (msg.type === "cvField") {
      const field = findCvField(document); // R24: only looks, nothing is attached yet
      return Promise.resolve({ found: !!field, label: field?.label });
    }
    if (msg.type === "attachCv") {
      return Promise.resolve(attachCv(document, new File([msg.bytes], msg.name, { type: "application/pdf" })));
    }
    if (msg.type === "pageInfo") {
      const og = document.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')?.content;
      return Promise.resolve({
        company: og || location.hostname.replace(/^www\./, ""),
        title: document.querySelector("h1")?.textContent?.trim() || document.title,
        url: location.href,
        domain: location.hostname,
      });
    }
    if (msg.type === "collect") {
      // one answer per filled field, only if the field still has a value
      const answers = new Map<string, string>();
      filledNodes.forEach((el, selector) => {
        const key = keys.get(selector) ?? selector;
        if (el.value && !answers.has(key)) answers.set(key, el.value);
      });
      return Promise.resolve(Array.from(answers, ([fieldKey, value]) => ({ fieldKey, value })));
    }
    return undefined;
  });
}
