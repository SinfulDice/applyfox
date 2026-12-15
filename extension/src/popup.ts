import {
  ApiError, STATUS_LABELS, type ProfileKey, type TailorItem, type TailorProposal, type TailorSelection,
  api, downloadFrom, fetchCvFile, fetchTailoredCv, getToken, h, PROFILE_FIELDS,
} from "./api.js";
import type { FillData, FillReport } from "./fill.js";

const app = document.getElementById("app")!;
type Profile = Record<string, string | null>;
type Application = { id: string; status: string; title: string; company: string; url: string; hasCv: boolean };
const KIND_LABELS: Record<string, string> = {
  experience: "Expériences", project: "Projets", education: "Formations", skill: "Compétences", language: "Langues", interest: "Centres d'intérêt",
};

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
    // R40: the CV that was sent with the application
    const cv = a.hasCv ? [h("button", { textContent: "CV", title: "Télécharger le CV envoyé", onclick: () => void downloadFrom(`/applications/${a.id}/cv`) })] : [];
    list.append(h("li", {}, h("span", { className: "title", title: a.url, textContent: `${a.company} — ${a.title}` }), ...cv, select));
  }
  return [h("h2", { textContent: "Dernières candidatures" }), list];
}

async function mainView() {
  const result = h("div");
  const unrecognizedBox = h("div");
  const applyBox = h("div");
  const tailorBox = h("div");
  let tailored: TailorSelection | null = null; // the tailored CV generated for this page (R40)
  let applyShown = false;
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
        await ensureApply();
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

  // R35-R39: read the offer, propose a selection, let the user validate it, then attach the tailored CV.
  const tailorButton = h("button", {
    textContent: "Adapter mon CV à l'offre",
    onclick: async () => {
      const pattern = originPattern();
      if (!pattern) return setStatus("Ouvrez une page d'offre (http ou https).", "warn");
      const granted = await browser.permissions.request({ origins: [pattern] }); // R27: must stay the first await of the click
      if (!granted) return setStatus("Accès au site refusé : l'offre n'est pas lue.", "warn");
      try {
        await browser.scripting.executeScript({ target: { tabId: tab!.id! }, files: ["content.js"] });
        const offer = await sendToTab<{ title: string; text: string }>({ type: "offer" }); // R35
        showTailor(await api<TailorProposal>("/cv/tailor", "POST", offer)); // R36-R37: reads only
      } catch (e) {
        setStatus(e instanceof ApiError ? "Erreur de l'API." : "Impossible de lire la page.", "err");
      }
    },
  });

  function showTailor(proposal: TailorProposal) {
    if (!proposal.items.length) {
      tailorBox.replaceChildren(h("div", { className: "msg warn", textContent: "Votre CV est vide : ajoutez des entrées dans les options." }));
      return;
    }
    const title = h("input", { value: proposal.jobTitle || proposal.profileJobTitle || "" });
    const boxes: { item: TailorItem; box: HTMLInputElement }[] = [];
    const list = h("div", { className: "tailor-list" });
    let kind = "";
    for (const item of proposal.items) {
      if (item.kind !== kind) { kind = item.kind; list.append(h("h4", { textContent: KIND_LABELS[kind] ?? kind })); }
      const box = h("input", { type: "checkbox", checked: item.kept });
      boxes.push({ item, box });
      list.append(h("label", { className: "check" }, box, h("span", { textContent: item.title }),
        ...(item.matched.length ? [h("span", { className: "found", textContent: ` · ${item.matched.join(", ")}` })] : []),
        ...(item.kept ? [] : [h("span", { className: "found", textContent: " · retiré (hors des 3 meilleurs)" })])));
    }
    const result = h("div", { className: "msg" });
    const selection = (): TailorSelection => ({ entryIds: boxes.filter((b) => b.box.checked).map((b) => b.item.id), jobTitle: title.value.trim() || null });
    const fail = (e: unknown) => { result.className = "msg err"; result.textContent = e instanceof ApiError && e.status === 404 ? "Une entrée a été supprimée : relancez « Adapter »." : "Génération impossible."; };
    const attach = h("button", {
      className: "primary", textContent: "Joindre à la page",
      onclick: async () => {
        const chosen = selection();
        try {
          const cv = await fetchTailoredCv(chosen);
          tailored = chosen; // R40: this is the CV that "J'ai postulé" will keep
          const field = await sendToTab<{ found: boolean }>({ type: "cvField" });
          if (!field.found) {
            result.className = "msg warn"; result.textContent = "CV adapté prêt, mais aucun champ CV sur la page : téléchargez-le.";
          } else {
            const res = await sendToTab<{ attached: boolean; label?: string }>({ type: "attachCv", name: cv.name, bytes: cv.bytes }); // R39
            result.className = res.attached ? "msg ok" : "msg warn";
            result.textContent = res.attached ? `CV adapté joint au champ « ${res.label} ». Il sera conservé avec la candidature.` : "Champ fichier non reconnu comme CV : téléchargez-le.";
          }
          await ensureApply();
        } catch (e) { fail(e); }
      },
    });
    const download = h("button", {
      textContent: "Télécharger",
      onclick: async () => {
        const chosen = selection();
        try {
          await downloadFrom("/cv/tailored", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(chosen) });
          tailored = chosen;
          await ensureApply();
        } catch (e) { fail(e); }
      },
    });
    tailorBox.replaceChildren(
      h("h2", { textContent: "CV adapté à l'offre" }),
      h("label", { textContent: "Titre du CV" }), title,
      h("p", { className: "hint", textContent: "Décochez ce que vous ne voulez pas. Rien n'est généré avant votre clic." }), list,
      h("div", { className: "actions" }, attach, download), result,
    );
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
  async function ensureApply() {
    if (applyShown) return;
    applyShown = true;
    await showApply();
  }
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
          await api("/applications", "POST", { company: company.value, title: title.value, url: info.url, answers, ...(tailored ? { cv: tailored } : {}) }); // R40
          msg.className = "msg ok"; msg.textContent = tailored ? "Candidature et CV adapté enregistrés." : "Candidature enregistrée.";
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
  app.replaceChildren(
    h("div", { className: "actions" }, fill, h("button", { textContent: "Options", onclick: () => browser.runtime.openOptionsPage() })),
    h("div", { className: "actions second" }, tailorButton),
    status, cvStatus, result, unrecognizedBox, tailorBox, applyBox, apps);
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
