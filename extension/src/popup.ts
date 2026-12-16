import { aiErrorMessage, aiNoteMessage, aiUsable, guessSummary, valueForMatch } from "./ai.js";
import {
  ApiError, STATUS_LABELS, type AiAnswer, type AiStatus, type OfferInfo, type ProfileKey, type TailorItem, type TailorProposal, type TailorSelection,
  api, downloadFrom, fetchCvFile, fetchTailoredCv, getToken, h, PROFILE_FIELDS,
} from "./api.js";
import type { FillData, FillReport } from "./fill.js";
import {
  type CurrentApplication, type TailorMemory, forgetCurrentApplication, forgetMemory, loadCurrentApplication, loadMemory, minutesAgo,
  saveCurrentApplication, saveMemory, siteKey,
} from "./memory.js";

const app = document.getElementById("app")!;
type Profile = Record<string, string | null>;
type Application = { id: string; status: string; title: string; company: string; url: string; hasCv: boolean };
const KIND_LABELS: Record<string, string> = {
  experience: "Expériences", project: "Projets", education: "Formations", skill: "Compétences", language: "Langues", interest: "Centres d'intérêt",
};

let tab: browser.tabs.Tab | undefined;
const sendToTab = <T>(msg: object) => browser.tabs.sendMessage(tab!.id!, msg) as Promise<T>;
const siteOfTab = () => { try { const u = new URL(tab!.url!); return /^https?:$/.test(u.protocol) ? siteKey(u.hostname) : null; } catch { return null; } };
const originPattern = () => { try { const u = new URL(tab!.url!); return /^https?:$/.test(u.protocol) ? `${u.origin}/*` : null; } catch { return null; } };

let notify: (text: string, cls?: string) => void = () => undefined; // set by mainView: where messages of the list are shown
async function applicationsList() {
  const list = h("ul");
  const apps = await api<Application[]>("/applications?limit=10"); // R31
  if (!apps.length) list.append(h("li", { textContent: "Aucune candidature enregistrée." }));
  for (const a of apps) {
    const select = h("select");
    for (const [value, label] of Object.entries(STATUS_LABELS)) select.append(h("option", { value, textContent: label, selected: value === a.status }));
    select.onchange = async () => { await api(`/applications/${a.id}/status`, "PATCH", { status: select.value }); };
    // R40: the CV that was sent with the application
    const cv = a.hasCv ? [h("button", { textContent: "CV", title: "Télécharger le CV envoyé", onclick: () => downloadFrom(`/applications/${a.id}/cv`).then((n) => notify(`« ${n} » enregistré dans Téléchargements.`, "ok"), () => notify("Téléchargement impossible.", "err")) })] : [];
    list.append(h("li", {}, h("span", { className: "title", title: a.url, textContent: `${a.company} — ${a.title}` }), ...cv, select));
  }
  return [h("h2", { textContent: "Dernières candidatures" }), list];
}

async function mainView() {
  const result = h("div");
  const unrecognizedBox = h("div");
  const applyBox = h("div");
  const tailorBox = h("div");
  const memoryBox = h("div");
  let tailored: TailorSelection | null = null; // the tailored CV generated or re-attached on this page (R40)
  let offerOverride: { url: string; title: string } | null = null; // the offer the tailored CV was made for (R39/R40)
  let applyShown = false;
  const site = siteOfTab();
  let memory: TailorMemory | null = site ? await loadMemory(site) : null; // R39: the last tailored CV for this site (2 h)
  let current: CurrentApplication | null = site ? await loadCurrentApplication(site) : null; // R51: the application in progress on this site (2 h)
  const currentBox = h("div");
  let applyForm: { company: HTMLInputElement; title: HTMLInputElement; offerUrl: string } | null = null;
  const aiOn = aiUsable(await api<AiStatus>("/ai/status").catch(() => null)); // R43: configured, switched on, calls left
  let lastOffer: { title: string; titles: string[]; text: string } | null = null; // what was read on the page (R35)
  let offerInfo: Promise<OfferInfo | null> | null = null; // R45: the AI reads the offer once per popup
  const status = h("div", { className: "msg" });
  const cvStatus = h("div", { className: "msg" });
  const setStatus = (text: string, cls = "") => { status.className = `msg ${cls}`; status.textContent = text; };
  notify = setStatus;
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
        await saveDraft().catch(() => renderCurrent("error")); // R50: every "Remplir" keeps the draft up to date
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
        const offer = await sendToTab<{ title: string; titles: string[]; text: string }>({ type: "offer" }); // R35
        lastOffer = offer;
        showTailor(await api<TailorProposal>("/cv/tailor", "POST", offer), tab!.url!); // R36-R37: reads only
      } catch (e) {
        setStatus(e instanceof ApiError ? "Erreur de l'API." : "Impossible de lire la page.", "err");
      }
    },
  });

  // R39: attach a tailored CV to the page's CV field and say what happened.
  async function attachAndReport(cv: { name: string; bytes: ArrayBuffer }, out: HTMLElement) {
    const field = await sendToTab<{ found: boolean }>({ type: "cvField" });
    if (!field.found) {
      out.className = "msg warn"; out.textContent = "CV adapté prêt, mais aucun champ CV sur la page : téléchargez-le.";
      return;
    }
    const res = await sendToTab<{ attached: boolean; label?: string }>({ type: "attachCv", name: cv.name, bytes: cv.bytes });
    out.className = res.attached ? "msg ok" : "msg warn";
    out.textContent = res.attached ? `CV adapté joint au champ « ${res.label} ». Il sera conservé avec la candidature.` : "Champ fichier non reconnu comme CV : téléchargez-le.";
  }
  // The application is recorded with the offer's title and URL, not the form page's (R39/R40), and the CV is remembered for the site.
  async function useTailored(selection: TailorSelection, offerUrl: string, offerTitle: string) {
    tailored = selection;
    offerOverride = { url: offerUrl, title: offerTitle };
    memory = { selection, offerTitle, offerUrl, savedAt: Date.now() };
    if (site) await saveMemory(site, memory);
    renderMemory();
    applyShown = false; // the form below is rebuilt with the offer's title and URL
    await ensureApply();
  }

  function renderMemory() {
    if (!memory) { memoryBox.replaceChildren(); return; }
    const saved = memory;
    const out = h("div", { className: "msg" });
    memoryBox.replaceChildren(
      h("h2", { textContent: "CV adapté mémorisé" }),
      h("p", { className: "hint", textContent: `« ${saved.offerTitle || "offre"} » (${minutesAgo(saved)}) : pour ce site, 2 heures.` }),
      h("div", { className: "actions" },
        h("button", {
          className: "primary", textContent: "Joindre le CV adapté",
          onclick: async () => {
            const pattern = originPattern();
            if (!pattern) return;
            if (!(await browser.permissions.request({ origins: [pattern] }))) { out.className = "msg warn"; out.textContent = "Accès au site refusé."; return; } // R27
            try {
              await browser.scripting.executeScript({ target: { tabId: tab!.id! }, files: ["content.js"] });
              await attachAndReport(await fetchTailoredCv(saved.selection), out);
              await useTailored(saved.selection, saved.offerUrl, saved.offerTitle);
            } catch (e) {
              out.className = "msg err";
              out.textContent = e instanceof ApiError && e.status === 404 ? "Une entrée a été supprimée : relancez « Adapter mon CV »." : "Impossible de joindre le CV.";
            }
          },
        }),
        h("button", { textContent: "Oublier", onclick: async () => { if (site) await forgetMemory(site); memory = null; renderMemory(); } })),
      out,
    );
  }

  function showTailor(proposal: TailorProposal, offerUrl: string) {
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
      // R41: with the AI, the reason it gave; otherwise the words found (R36)
      const why = item.reason || item.matched.join(", ");
      list.append(h("label", { className: "check" }, box, h("span", { textContent: item.title }),
        ...(why ? [h("span", { className: "found", textContent: ` · ${why}` })] : []),
        ...(item.kept ? [] : [h("span", { className: "found", textContent: " · retiré (hors des 3 meilleurs)" })])));
    }
    const result = h("div", { className: "msg" });
    // R42: the summary written by the AI, shown in an editable field; used only if the user keeps it ticked.
    const summaryBox = h("div");
    let summaryArea: HTMLTextAreaElement | null = null;
    let useSummary: HTMLInputElement | null = null;
    const summaryButton = h("button", {
      textContent: "Proposer un résumé (IA)",
      onclick: async () => {
        summaryButton.disabled = true;
        summaryBox.replaceChildren(h("div", { className: "msg", textContent: "Rédaction en cours…" }));
        try {
          const r = await api<{ summary: string; warnings: string[] }>("/cv/tailor/summary", "POST", {
            title: title.value || proposal.jobTitle, text: lastOffer?.text ?? "", entryIds: boxes.filter((b) => b.box.checked).map((b) => b.item.id),
          });
          summaryArea = h("textarea", { value: r.summary, rows: 4, maxLength: 600 });
          useSummary = h("input", { type: "checkbox", checked: true });
          summaryBox.replaceChildren(
            h("label", { textContent: "Résumé proposé (modifiable)" }), summaryArea,
            ...(r.warnings.length ? [h("div", { className: "msg warn", textContent: `À vérifier : ni votre CV ni l'offre ne contiennent : ${r.warnings.join(", ")}.` })] : []),
            h("label", { className: "check" }, useSummary, "Utiliser ce résumé dans ce CV (votre profil n'est pas modifié)"),
          );
        } catch (e) { summaryBox.replaceChildren(h("div", { className: "msg err", textContent: aiErrorMessage(e) })); }
        finally { summaryButton.disabled = false; }
      },
    });
    const selection = (): TailorSelection => {
      const summary = summaryArea && useSummary?.checked ? summaryArea.value.trim() : "";
      return { entryIds: boxes.filter((b) => b.box.checked).map((b) => b.item.id), jobTitle: title.value.trim() || null, ...(summary ? { summary } : {}) };
    };
    const fail = (e: unknown) => { result.className = "msg err"; result.textContent = e instanceof ApiError && e.status === 404 ? "Une entrée a été supprimée : relancez « Adapter »." : "Génération impossible."; };
    const attach = h("button", {
      className: "primary", textContent: "Joindre à la page",
      onclick: async () => {
        const chosen = selection();
        try {
          const cv = await fetchTailoredCv(chosen);
          await attachAndReport(cv, result);
          await useTailored(chosen, offerUrl, chosen.jobTitle ?? proposal.jobTitle); // R40: this is the CV that "J'ai postulé" will keep
        } catch (e) { fail(e); }
      },
    });
    const download = h("button", {
      textContent: "Télécharger",
      onclick: async () => {
        const chosen = selection();
        try {
          const saved = await downloadFrom("/cv/tailored", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(chosen) });
          result.className = "msg ok"; result.textContent = `« ${saved} » enregistré dans Téléchargements.`;
          await useTailored(chosen, offerUrl, chosen.jobTitle ?? proposal.jobTitle);
        } catch (e) { fail(e); }
      },
    });
    tailorBox.replaceChildren(
      h("h2", { textContent: "CV adapté à l'offre" }),
      ...(proposal.source === "ai" ? [h("div", { className: "ai-note", textContent: "Tri fait par l'IA : la raison est indiquée pour chaque entrée." })] : []),
      ...(aiNoteMessage(proposal.aiNote) ? [h("div", { className: "msg warn", textContent: aiNoteMessage(proposal.aiNote)! })] : []),
      ...(proposal.lowMatch ? [h("div", { className: "msg warn", textContent: proposal.source === "ai" ? "Cette offre correspond peu à votre profil : l'IA n'a trouvé aucune expérience, aucun projet ni aucune compétence vraiment liés au poste." : "Correspondance faible avec l'offre : le tri est peu fiable, vérifiez la sélection." })] : []),
      h("label", { textContent: "Titre du CV" }), title,
      h("p", { className: "hint", textContent: "Décochez ce que vous ne voulez pas. Rien n'est généré avant votre clic." }), list,
      ...(aiOn ? [summaryButton, summaryBox] : []),
      h("div", { className: "actions" }, attach, download), result,
    );
  }

  // R25: pick the profile data for an unrecognised field; the choice is saved for this domain.
  function showUnrecognized(report: FillReport) {
    unrecognizedBox.replaceChildren();
    if (!report.unrecognized.length) return;
    const list = h("ul");
    const selects = new Map<string, HTMLSelectElement>();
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
      selects.set(f.selector, select);
      // R55: an open question (text area) can be answered by the AI from the CV facts; the user reads and corrects it in the page.
      const write = h("button", {
        textContent: "Rédiger (IA)",
        onclick: async () => {
          write.disabled = true;
          setStatus("Rédaction en cours…");
          try {
            const offer = lastOffer ?? await sendToTab<{ title: string; titles: string[]; text: string }>({ type: "offer" });
            const { answer, warnings } = await api<AiAnswer>("/ai/answer", "POST", { question: f.label.slice(0, 300), title: offer.title, text: offer.text });
            const res = await sendToTab<{ ok: boolean }>({ type: "fillOne", selector: f.selector, value: answer, key: "ai-answer" });
            if (!res.ok) return setStatus("Impossible de remplir ce champ.", "warn");
            select.disabled = true;
            setStatus(warnings.length ? `Réponse rédigée par l'IA, à relire : elle cite « ${warnings.slice(0, 4).join(" », « ")} » qui ne figure pas dans votre CV.` : "Réponse rédigée par l'IA à partir de votre CV : relisez-la avant d'envoyer.", warnings.length ? "warn" : "ok");
          } catch (e) { setStatus(aiErrorMessage(e), "err"); write.disabled = false; }
        },
      });
      list.append(h("li", {}, h("span", { className: "title", title: f.label, textContent: f.label }), select, ...(aiOn && f.multiline ? [write] : [])));
    }
    // R46: the AI sees only the labels of the fields (a short number each, never the selectors) and picks a profile key.
    const guess = h("button", {
      textContent: "Deviner avec l'IA",
      onclick: async () => {
        guess.disabled = true;
        try {
          const fields = report.unrecognized.slice(0, 40);
          const { matches } = await api<{ matches: { id: string; profileKey: string }[] }>("/ai/fields", "POST", { fields: fields.map((f, i) => ({ id: String(i), label: f.label })) });
          let filled = 0;
          for (const m of matches) {
            const field = fields[Number(m.id)];
            const value = field && valueForMatch({ profile: data.profile as Record<string, string | null | undefined>, answers: data.answers }, m.profileKey);
            if (!field || !value) continue;
            const res = await sendToTab<{ ok: boolean }>({ type: "fillOne", selector: field.selector, value, key: m.profileKey });
            if (!res.ok) continue;
            await api("/mappings", "PUT", { domain: new URL(tab!.url!).hostname, selector: field.selector, profileKey: m.profileKey }); // R25: remembered for this site
            const select = selects.get(field.selector);
            if (select) { select.disabled = true; select.title = "Rempli avec l'IA"; }
            filled++;
          }
          const summary = guessSummary(matches.length, filled);
          setStatus(summary.text, summary.cls);
        } catch (e) { setStatus(aiErrorMessage(e), "err"); } finally { guess.disabled = false; }
      },
    });
    unrecognizedBox.append(h("h2", { textContent: "Champs à compléter" }), list, ...(aiOn ? [guess] : []));
  }

  // R28: one request that saves company, offer, application, answers and event together.
  async function ensureApply() {
    if (applyShown) return;
    applyShown = true;
    await showApply();
  }
  async function showApply() {
    // Which offer is this application for? (1) the one tailored in this popup, (2) the application in progress on this site (R51),
    // (3) the offer the remembered tailored CV was made for (R39), (4) the page itself. The page is only read when needed.
    const readPage = () => sendToTab<{ company: string; title: string; url: string }>({ type: "pageInfo" });
    let offerUrl: string, companyName: string, titleText: string;
    const usesCurrent = !!current && (!offerOverride || offerOverride.url === current.url);
    if (usesCurrent) {
      offerUrl = current!.url; companyName = current!.company; titleText = offerOverride?.title || current!.title;
    } else if (offerOverride) {
      const info = await readPage();
      offerUrl = offerOverride.url; companyName = info.company; titleText = offerOverride.title || info.title;
    } else if (memory) {
      const info = await readPage();
      offerUrl = memory.offerUrl; companyName = info.company; titleText = memory.offerTitle || info.title;
    } else {
      const info = await readPage();
      offerUrl = info.url; companyName = info.company; titleText = info.title;
    }
    const company = h("input", { value: companyName });
    const title = h("input", { value: titleText.slice(0, 300) });
    const msg = h("div", { className: "msg" });
    // R45: the AI reads the offer and proposes the company and the job title; what the user typed is never overwritten.
    const aiHint = h("div", { className: "ai-note" });
    let companyTyped = false, titleTyped = false;
    company.oninput = () => { companyTyped = true; };
    title.oninput = () => { titleTyped = true; };
    if (aiOn && !usesCurrent) { // on a later page of the same application the page is not the offer: the AI is not asked
      offerInfo ??= sendToTab<{ title: string; titles: string[]; text: string }>({ type: "offer" })
        .then((offer) => api<OfferInfo>("/ai/offer", "POST", offer)).catch(() => null);
      void offerInfo.then((found) => {
        if (!found) return;
        if (found.company && !companyTyped) company.value = found.company;
        if (found.jobTitle && !titleTyped && !offerOverride?.title) title.value = found.jobTitle;
        if (found.company || found.jobTitle) aiHint.textContent = "Entreprise et poste lus par l'IA : vérifiez-les.";
      });
    }
    const button = h("button", {
      textContent: "J'ai postulé",
      onclick: async () => {
        button.disabled = true;
        try {
          // R52: the draft already holds the answers of the earlier pages: a page without fields (confirmation) is fine.
          const answers = await sendToTab<{ fieldKey: string; value: string }[]>({ type: "collect" }).catch(() => []);
          const cv = tailored ?? (memory && memory.offerUrl === offerUrl ? memory.selection : null);
          await api("/applications", "POST", { company: company.value, title: title.value, url: offerUrl, answers, ...(cv ? { cv } : {}) }); // R40, R52
          msg.className = "msg ok"; msg.textContent = cv ? "Candidature et CV adapté enregistrés." : "Candidature enregistrée.";
          current = { company: company.value.trim(), title: title.value.trim(), url: offerUrl, savedAt: Date.now() };
          if (site) await saveCurrentApplication(site, current);
          renderCurrent("applied");
          apps.replaceChildren(...(await applicationsList()));
        } catch (e) {
          button.disabled = false;
          msg.className = "msg err";
          msg.textContent = e instanceof ApiError && e.status === 409 ? "Déjà enregistrée pour cette offre." : "Enregistrement impossible : rien n'a été conservé.";
        }
      },
    });
    applyForm = { company, title, offerUrl };
    applyBox.replaceChildren(h("h2", { textContent: "Enregistrer la candidature" }),
      h("label", { textContent: "Entreprise" }), company, h("label", { textContent: "Poste" }), title, aiHint, button, msg);
  }

  // R50: "Remplir" keeps a draft of the application; replaying it on the next pages of the form adds to it, never duplicates it.
  async function saveDraft() {
    if (!applyForm || !applyForm.company.value.trim() || !applyForm.title.value.trim()) return;
    const collected = await sendToTab<{ fieldKey: string; value: string }[]>({ type: "collect" });
    const answers = collected.filter((a) => a.value.trim() !== "");
    const { company, title, offerUrl } = applyForm;
    const saved = await api<{ id: string; status: string }>("/applications/draft", "PUT", { company: company.value.trim(), title: title.value.trim(), url: offerUrl, answers });
    current = { company: company.value.trim(), title: title.value.trim(), url: offerUrl, savedAt: Date.now() };
    if (site) await saveCurrentApplication(site, current);
    renderCurrent(saved.status);
    apps.replaceChildren(...(await applicationsList()));
  }

  // R51: what the next pages of this site will be attached to.
  function renderCurrent(state: string) {
    if (!current) { currentBox.replaceChildren(); return; }
    const text = state === "applied" ? "Déjà postulée : « Remplir » ne modifie plus cette candidature."
      : state === "error" ? "Brouillon non enregistré : vérifiez la connexion à l'API."
      : state === "draft" ? "Brouillon enregistré. Les pages suivantes de ce site s'y ajoutent (2 heures)."
      : "Les pages de ce site s'y ajoutent (2 heures).";
    currentBox.replaceChildren(
      h("h2", { textContent: "Candidature en cours" }),
      h("p", { className: "title", textContent: `${current.company} — ${current.title}` }),
      h("p", { className: state === "error" ? "msg warn" : "hint", textContent: text }),
      h("button", {
        textContent: "Autre offre",
        title: "Oublier cette candidature : la prochaine page remplie sera une nouvelle offre",
        onclick: async () => {
          if (site) await forgetCurrentApplication(site);
          current = null; offerOverride = null; tailored = null; applyForm = null; applyShown = false;
          currentBox.replaceChildren(); applyBox.replaceChildren();
        },
      }),
    );
  }

  const apps = h("div");
  apps.append(...(await applicationsList()));
  renderMemory();
  if (current) { await ensureApply().catch(() => undefined); renderCurrent(""); } // R51: "J'ai postulé" is there as soon as the popup opens
  app.replaceChildren(
    h("div", { className: "actions" }, fill, h("button", { textContent: "Options", onclick: () => browser.runtime.openOptionsPage() })),
    h("div", { className: "actions second" }, tailorButton),
    status, cvStatus, result, unrecognizedBox, memoryBox, tailorBox, currentBox, applyBox, apps);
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
