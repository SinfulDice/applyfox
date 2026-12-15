import { ApiError, STATUS_LABELS, type ProfileKey, api, fetchCvFile, getToken, h, PROFILE_FIELDS } from "./api.js";
import type { FillData, FillReport } from "./fill.js";

const app = document.getElementById("app")!;
type Profile = Record<string, string | null>;
type Application = { id: string; status: string; title: string; company: string; url: string };

let tab: browser.tabs.Tab | undefined;
const sendToTab = <T>(msg: object) => browser.tabs.sendMessage(tab!.id!, msg) as Promise<T>;
const originPattern = () => { try { const u = new URL(tab!.url!); return /^https?:$/.test(u.protocol) ? `${u.origin}/*` : null; } catch { return null; } };

async function applicationsList() {
  const list = h("ul");
  const apps = await api<Application[]>("/applications?limit=10"); // R31
  if (!apps.length) list.append(h("li", { textContent: "Aucune candidature enregistrée." }));
  for (const a of apps) {
    const select = h("select");
    for (const [value, label] of Object.entries(STATUS_LABELS)) select.append(h("option", { value, textContent: label, selected: value === a.status }));
    select.onchange = async () => { await api(`/applications/${a.id}/status`, "PATCH", { status: select.value }); };
    list.append(h("li", {}, h("span", { className: "title", title: a.url, textContent: `${a.company} — ${a.title}` }), select));
  }
  return [h("h2", { textContent: "Dernières candidatures" }), list];
}

async function mainView() {
  const result = h("div");
  const unrecognizedBox = h("div");
  const applyBox = h("div");
  const status = h("div", { className: "msg" });
  const cvStatus = h("div", { className: "msg" });
  const setStatus = (text: string, cls = "") => { status.className = `msg ${cls}`; status.textContent = text; };
  let data: FillData;

  // R27: ask for access to this site only; permissions.request must run inside the click handler.
  const fill = h("button", {
    className: "primary", textContent: "Remplir",
    onclick: async () => {
      const pattern = originPattern();
      if (!pattern) return setStatus("Ouvrez une page de candidature (http ou https).", "warn");
      const granted = await browser.permissions.request({ origins: [pattern] });
      if (!granted) return setStatus("Accès au site refusé : rien n'est rempli.", "warn");
      try {
        const [profile, answers, mappings] = await Promise.all([
          api<Profile>("/profile"), api<FillData["answers"]>("/answers"),
          api<FillData["mappings"]>(`/mappings?domain=${encodeURIComponent(new URL(tab!.url!).hostname)}`),
        ]);
        data = { profile, answers, mappings };
        await browser.scripting.executeScript({ target: { tabId: tab!.id! }, files: ["content.js"] });
        const report = await sendToTab<FillReport>({ type: "fill", data });
        setStatus(`${report.filled.length} remplis, ${report.unrecognized.length} à compléter`, report.unrecognized.length ? "warn" : "ok"); // R22
        showUnrecognized(report);
        await attachCurrentCv().catch(() => { cvStatus.className = "msg warn"; cvStatus.textContent = "Le CV n'a pas pu être joint."; });
        showApply();
      } catch (e) {
        setStatus(e instanceof ApiError ? "Erreur de l'API." : "Impossible d'accéder à la page.", "err");
      }
    },
  });

  // R24: if the page has a CV file field, attach the current CV to it.
  async function attachCurrentCv() {
    cvStatus.className = "msg"; cvStatus.textContent = "";
    const field = await sendToTab<{ found: boolean; label?: string }>({ type: "cvField" });
    if (!field.found) return;
    const cv = await fetchCvFile();
    if (!cv) { cvStatus.className = "msg warn"; cvStatus.textContent = "Champ CV détecté, mais aucun CV enregistré (voir les options)."; return; }
    const res = await sendToTab<{ attached: boolean; label?: string }>({ type: "attachCv", name: cv.name, bytes: cv.bytes });
    cvStatus.className = res.attached ? "msg ok" : "msg warn";
    cvStatus.textContent = res.attached ? `CV « ${cv.name} » joint au champ « ${res.label} ».` : "Champ fichier non reconnu comme CV.";
  }

  // R25: pick the profile data for an unrecognised field; the choice is saved for this domain.
  function showUnrecognized(report: FillReport) {
    unrecognizedBox.replaceChildren();
    if (!report.unrecognized.length) return;
    const list = h("ul");
    for (const f of report.unrecognized) {
      const select = h("select", {}, h("option", { value: "", textContent: "Choisir…" }),
        ...PROFILE_FIELDS.map(([k, l]) => h("option", { value: k, textContent: l })),
        ...data.answers.map((a) => h("option", { value: `answer:${a.key}`, textContent: `Réponse : ${a.key}` })));
      select.onchange = async () => {
        if (!select.value) return;
        const value = select.value.startsWith("answer:")
          ? data.answers.find((a) => a.key === select.value.slice(7))?.text : data.profile[select.value as ProfileKey];
        if (!value) return setStatus("Cette donnée est vide dans votre profil.", "warn");
        const res = await sendToTab<{ ok: boolean }>({ type: "fillOne", selector: f.selector, value, key: select.value.replace("answer:", "") });
        if (!res.ok) return setStatus("Impossible de remplir ce champ.", "warn");
        await api("/mappings", "PUT", { domain: new URL(tab!.url!).hostname, selector: f.selector, profileKey: select.value });
        select.disabled = true;
      };
      list.append(h("li", {}, h("span", { className: "title", title: f.label, textContent: f.label }), select));
    }
    unrecognizedBox.append(h("h2", { textContent: "Champs à compléter" }), list);
  }

  // R28: one request that saves company, offer, application, answers and event together.
  async function showApply() {
    const info = await sendToTab<{ company: string; title: string; url: string }>({ type: "pageInfo" });
    const company = h("input", { value: info.company });
    const title = h("input", { value: info.title.slice(0, 300) });
    const msg = h("div", { className: "msg" });
    const button = h("button", {
      textContent: "J'ai postulé",
      onclick: async () => {
        button.disabled = true;
        try {
          const answers = await sendToTab<{ fieldKey: string; value: string }[]>({ type: "collect" });
          await api("/applications", "POST", { company: company.value, title: title.value, url: info.url, answers });
          msg.className = "msg ok"; msg.textContent = "Candidature enregistrée.";
          apps.replaceChildren(...(await applicationsList()));
        } catch (e) {
          button.disabled = false;
          msg.className = "msg err";
          msg.textContent = e instanceof ApiError && e.status === 409 ? "Déjà enregistrée pour cette offre." : "Enregistrement impossible : rien n'a été conservé.";
        }
      },
    });
    applyBox.replaceChildren(h("h2", { textContent: "Enregistrer la candidature" }),
      h("label", { textContent: "Entreprise" }), company, h("label", { textContent: "Poste" }), title, button, msg);
  }

  const apps = h("div");
  apps.append(...(await applicationsList()));
  app.replaceChildren(h("div", { className: "actions" }, fill, h("button", { textContent: "Options", onclick: () => browser.runtime.openOptionsPage() })), status, cvStatus, result, unrecognizedBox, applyBox, apps);
}

async function init() {
  [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!(await getToken())) {
    app.replaceChildren(h("p", { textContent: "Connectez-vous pour utiliser applyfox." }),
      h("button", { className: "primary", textContent: "Ouvrir les options", onclick: () => browser.runtime.openOptionsPage() }));
    return;
  }
  try { await mainView(); } catch (e) {
    app.replaceChildren(h("div", { className: "msg err", textContent: e instanceof ApiError && e.status === 401 ? "Session expirée : reconnectez-vous dans les options." : "API injoignable : lancez `docker compose up -d`." }),
      h("button", { textContent: "Options", onclick: () => browser.runtime.openOptionsPage() }));
  }
}
void init();
