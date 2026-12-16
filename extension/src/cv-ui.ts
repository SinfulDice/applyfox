// Options page: CV import (R17-R18), the lists behind the CV (R16), CV generation (R19).
import {
  ApiError, PROFILE_FIELDS, api, type ImportWarning, downloadFrom, h, uploadCv,
  type AiStatus, type CvMeta, type Entry, type EntryKind, type EntrySuggestion, type ProfileKey, type Suggestions,
} from "./api.js";

import { aiErrorMessage, aiUsable } from "./ai.js";

/** R48: shown under the import message. */
const WARNING_TEXT: Record<ImportWarning, string> = {
  no_text: "ce PDF ne contient aucun texte (scan ?), rien n'a pu être lu ; saisissez vos expériences à la main.",
  nothing_found: "aucune expérience, formation ou compétence reconnue ; vérifiez les titres de sections ou saisissez-les à la main.",
  entries_truncated: "30 entrées maximum par liste : les suivantes ont été ignorées.",
  no_name: "nom et prénom non trouvés ; remplissez-les dans l'onglet Profil.",
  no_experience: "aucune expérience reconnue, alors que le CV semble en parler ; un titre de section n'a peut-être pas été compris, ajoutez-les à la main.",
};

type Profile = Record<string, string | null>;
const MAX_CV_BYTES = 5 * 1024 * 1024;

/** What each list is called and which fields make sense for it (a skill has no dates, a language has a level...). */
interface KindConfig {
  kind: EntryKind;
  title: string;
  add: string;
  open: boolean;
  fields: { title: string; organization?: string; dates?: boolean; description?: string; long?: boolean };
  suggestions: (s: Suggestions) => EntrySuggestion[];
  line: (e: EntrySuggestion) => string;
}
const dashes = (...parts: (string | null)[]) => parts.filter(Boolean).join(" — ");
const period = (e: EntrySuggestion) => [e.startDate, e.endDate].filter(Boolean).join(" – ");
export const KINDS: KindConfig[] = [
  { kind: "experience", title: "Expériences", add: "Ajouter une expérience", open: true, suggestions: (s) => s.experiences,
    fields: { title: "Intitulé", organization: "Structure", dates: true, description: "Description", long: true }, line: (e) => dashes(e.title, e.organization, period(e)) },
  { kind: "project", title: "Projets", add: "Ajouter un projet", open: false, suggestions: (s) => s.projects,
    fields: { title: "Intitulé", organization: "Type (ex. Projet personnel)", dates: true, description: "Description", long: true }, line: (e) => dashes(e.title, e.organization, period(e)) },
  { kind: "education", title: "Formations", add: "Ajouter une formation", open: true, suggestions: (s) => s.educations,
    fields: { title: "Intitulé", organization: "Structure", dates: true, description: "Description", long: true }, line: (e) => dashes(e.title, e.organization, period(e)) },
  { kind: "skill", title: "Compétences", add: "Ajouter une compétence", open: false, suggestions: (s) => s.skills,
    fields: { title: "Catégorie (ex. Langages)", description: "Liste (ex. Python, Go)" }, line: (e) => (e.description ? `${e.title} : ${e.description}` : e.title) },
  { kind: "language", title: "Langues", add: "Ajouter une langue", open: false, suggestions: (s) => s.languages,
    fields: { title: "Langue", description: "Niveau (ex. B2)" }, line: (e) => dashes(e.title, e.description) },
  { kind: "interest", title: "Centres d'intérêt", add: "Ajouter un centre d'intérêt", open: false, suggestions: (s) => s.interests,
    fields: { title: "Centre d'intérêt" }, line: (e) => e.title },
];

const say = (box: HTMLElement, text: string, cls = "") => { box.className = `msg ${cls}`; box.textContent = text; };

const describeError = (e: unknown) =>
  e instanceof ApiError
    ? e.status === 413 ? "Fichier trop gros (5 Mo maximum)."
      : e.status === 400 ? "Ce fichier n'est pas un PDF lisible, ou le profil est incomplet (prénom ou nom manquant)."
      : e.status === 409 ? "Cet email est déjà utilisé par un autre compte."
      : "Erreur de l'API."
    : "API injoignable : la pile Docker est-elle lancée ?";

/** The inputs of one entry, limited to the fields of its list. `get()` returns what the user typed. */
function entryInputs(cfg: KindConfig, initial: Partial<EntrySuggestion>) {
  const f = cfg.fields;
  const title = h("input", { value: initial.title ?? "", placeholder: f.title });
  const org = f.organization ? h("input", { value: initial.organization ?? "", placeholder: f.organization }) : null;
  const start = f.dates ? h("input", { value: initial.startDate ?? "", placeholder: "Début (ex. 09/2022)" }) : null;
  const end = f.dates ? h("input", { value: initial.endDate ?? "", placeholder: "Fin (ex. Présent)" }) : null;
  const desc = f.description
    ? f.long ? h("textarea", { value: initial.description ?? "", rows: 3, placeholder: f.description }) : h("input", { value: initial.description ?? "", placeholder: f.description })
    : null;
  const nodes: HTMLElement[] = [title, ...(org ? [org] : []), ...(start && end ? [h("div", { className: "row" }, start, end)] : []), ...(desc ? [desc] : [])];
  const get = (): EntrySuggestion => ({
    title: title.value, organization: org?.value ?? "", startDate: start?.value ?? "", endDate: end?.value ?? "", description: desc?.value ?? "",
  });
  return { nodes, get };
}

// ---------- R18: proposals the user validates ----------

function suggestionsPanel(s: Suggestions, profile: Profile, existing: Entry[], onSaved: (msg: string) => void, heading = "Propositions tirées du CV") {
  const msg = h("div", { className: "msg" });
  const root = h("div", { className: "proposals" }, h("h3", { textContent: heading }));
  const same = (a: string, b: string) => a.replace(/[\s.-]/g, "").toLowerCase() === b.replace(/[\s.-]/g, "").toLowerCase();

  const fields: { key: ProfileKey | "summary"; box: HTMLInputElement; input: HTMLInputElement | HTMLTextAreaElement }[] = [];
  const labels: (readonly [ProfileKey | "summary", string])[] = [...PROFILE_FIELDS, ["summary", "Profil (résumé)"] as const];
  for (const [key, label] of labels) {
    const value = s.profile[key];
    if (!value) continue;
    const current = profile[key];
    if (current && same(current, value)) continue; // already in the profile (maybe formatted differently)
    // Never pre-tick a value that would replace something the user already entered.
    const box = h("input", { type: "checkbox", checked: !current });
    const input = key === "summary" ? h("textarea", { value, rows: 4 }) : h("input", { value });
    fields.push({ key, box, input });
    root.append(h("label", { className: "check" }, box, `${label}${current ? ` (actuel : ${current.slice(0, 40)}${current.length > 40 ? "…" : ""})` : ""}`), input);
  }

  const entries: { kind: EntryKind; box: HTMLInputElement; get: () => EntrySuggestion }[] = [];
  for (const cfg of KINDS) {
    const list = cfg.suggestions(s);
    if (!list.length) continue;
    root.append(h("h4", { textContent: cfg.title }));
    for (const e of list) {
      const box = h("input", { type: "checkbox", checked: true });
      const { nodes, get } = entryInputs(cfg, e);
      entries.push({ kind: cfg.kind, box, get });
      root.append(h("div", { className: "entry" }, h("label", { className: "check" }, box, cfg.line(e)), ...nodes));
    }
  }

  if (!fields.length && !entries.length) {
    root.append(h("p", { textContent: "Aucune information reconnue (CV scanné ou sans sections classiques). Saisissez-les à la main ci-dessous." }));
    return root;
  }
  // R18: re-importing a CV would duplicate every entry, so offer to replace the existing ones of the same lists.
  const kindsProposed = new Set(entries.map((e) => e.kind));
  const existingCount = existing.filter((e) => kindsProposed.has(e.kind)).length;
  const replace = h("input", { type: "checkbox", checked: true });
  if (existingCount > 0) {
    root.append(h("label", { className: "check" }, replace, `Remplacer les entrées existantes (${existingCount} actuellement)`));
  }
  root.append(
    h("p", { className: "hint", textContent: "Rien n'est enregistré tant que vous n'avez pas validé. Corrigez les champs ou décochez ce que vous ne voulez pas." }),
    h("button", {
      className: "primary", textContent: "Enregistrer la sélection",
      onclick: async () => {
        const chosenFields = fields.filter((f) => f.box.checked && f.input.value.trim());
        const chosen = entries.filter((x) => x.box.checked).map((x) => ({ kind: x.kind, ...x.get() })).filter((x) => x.title.trim());
        try {
          if (chosenFields.length) await api("/profile", "PUT", Object.fromEntries(chosenFields.map((f) => [f.key, f.input.value.trim()])));
          if (chosen.length) await api("/entries/import", "POST", { entries: chosen, replace: existingCount > 0 && replace.checked });
          onSaved(`Enregistré : ${chosenFields.length} champ(s) du profil, ${chosen.length} entrée(s).`);
        } catch (e) { say(msg, describeError(e), "err"); }
      },
    }),
    msg,
  );
  return root;
}

// ---------- R17 + R19: current CV, import, generation ----------

export async function cvView(profile: Profile, ai: AiStatus, refresh: (msg?: string) => Promise<void>) {
  const msg = h("div", { className: "msg" });
  const proposals = h("div");
  const aiBox = h("div");
  let cv: CvMeta | null = null;
  const existing = await api<Entry[]>("/entries");
  try { cv = await api<CvMeta>("/cv"); } catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }

  const current = cv
    ? h("div", {}, h("span", { textContent: `CV courant : ${cv.filename} (${Math.max(1, Math.round(cv.size / 1024))} Ko)` }),
        h("button", { textContent: "Télécharger", onclick: () => downloadFrom("/cv/file").then((n) => say(msg, `« ${n} » enregistré dans Téléchargements.`, "ok"), (e) => say(msg, describeError(e), "err")) }))
    : h("p", { textContent: "Aucun CV enregistré." });

  const file = h("input", { type: "file", accept: "application/pdf,.pdf" });
  const importButton = h("button", {
    textContent: cv ? "Remplacer le CV (PDF)" : "Importer un CV (PDF)",
    onclick: async () => {
      const f = file.files?.[0];
      if (!f) return say(msg, "Choisissez d'abord un fichier PDF.", "warn");
      if (f.size > MAX_CV_BYTES) return say(msg, "Fichier trop gros (5 Mo maximum).", "err");
      say(msg, "Analyse du CV…");
      try {
        const { suggestions, warnings } = await uploadCv(f);
        const notes = (warnings ?? []).map((w) => WARNING_TEXT[w]);
        if (notes.length) say(msg, `CV enregistré, mais : ${notes.join(" ")}`, "warn");
        else say(msg, "CV enregistré. Vérifiez les propositions ci-dessous.", "ok");
        proposals.replaceChildren(suggestionsPanel(suggestions, profile, existing, (m) => void refresh(m)));
        showAiButton();
      } catch (e) { say(msg, describeError(e), "err"); }
    },
  });

  // R47: the AI reads the whole stored CV. Never automatic, and the user is told what is sent.
  function showAiButton() {
    if (!aiUsable(ai)) { aiBox.replaceChildren(); return; }
    aiBox.replaceChildren(
      h("p", { className: "hint", textContent: "Le CV est mal lu (sections manquantes, CV sur plusieurs colonnes) ? L'IA peut le relire. Attention : le texte complet du CV, coordonnées comprises, est envoyé à la passerelle IA." }),
      h("button", {
        textContent: "Améliorer avec l'IA",
        onclick: async () => {
          say(msg, "Analyse du CV par l'IA…");
          try {
            const { suggestions } = await api<{ suggestions: Suggestions }>("/cv/analyze-ai", "POST");
            say(msg, "Propositions de l'IA : chaque valeur a été retrouvée dans votre CV. Vérifiez-les.", "ok");
            proposals.replaceChildren(suggestionsPanel(suggestions, profile, existing, (m) => void refresh(m), "Propositions de l'IA"));
          } catch (e) { say(msg, aiErrorMessage(e), "err"); }
        },
      }),
    );
  }
  if (cv) showAiButton();

  const generate = h("div", {},
    h("button", { textContent: "Générer un CV (PDF)", onclick: () => downloadFrom("/cv/generate").then((n) => say(msg, `« ${n} » enregistré dans Téléchargements.`, "ok"), (e) => say(msg, describeError(e), "err")) }),
    h("button", {
      textContent: "Générer et définir comme CV courant",
      onclick: async () => {
        try { await api("/cv/generate", "POST"); await refresh("CV généré et défini comme CV courant."); } catch (e) { say(msg, describeError(e), "err"); }
      },
    }));

  return [
    h("h2", { textContent: "CV" }), current,
    h("label", { textContent: "Fichier PDF (5 Mo maximum)" }), file, importButton, proposals, aiBox,
    h("h3", { textContent: "Générer depuis le profil" }),
    h("p", { className: "hint", textContent: "Utilise le profil et les listes ci-dessous. Enregistrez-les d'abord." }), generate, msg,
  ];
}

// ---------- R16: the lists behind the CV ----------

/** One collapsible list (experiences, projects, skills...). */
export async function entriesView(cfg: KindConfig) {
  const list = h("ul", { className: "entries" });
  const msg = h("div", { className: "msg" });
  const count = h("span");
  let items: Entry[] = [];

  const reload = async () => {
    items = (await api<Entry[]>("/entries")).filter((e) => e.kind === cfg.kind);
    count.textContent = ` (${items.length})`;
    list.replaceChildren(...items.map(row));
    if (!items.length) list.append(h("li", { textContent: "Aucune entrée." }));
  };
  const move = async (i: number, delta: number) => {
    const ids = items.map((e) => e.id);
    [ids[i], ids[i + delta]] = [ids[i + delta], ids[i]];
    try { await api("/entries/order", "PUT", { kind: cfg.kind, ids }); await reload(); } catch (e) { say(msg, describeError(e), "err"); }
  };

  function form(initial: Partial<Entry>, onSave: (body: EntrySuggestion) => Promise<void>, onCancel?: () => void) {
    const { nodes, get } = entryInputs(cfg, initial);
    const fail = h("div", { className: "msg err" });
    const save = h("button", {
      className: "primary", textContent: "Enregistrer",
      onclick: async () => {
        fail.textContent = "";
        const body = get();
        if (!body.title.trim()) { fail.textContent = "Le premier champ est obligatoire."; return; }
        try { await onSave(body); } catch (err) { fail.textContent = describeError(err); }
      },
    });
    return h("div", { className: "entry" }, ...nodes, save, ...(onCancel ? [h("button", { textContent: "Annuler", onclick: onCancel })] : []), fail);
  }

  function row(entry: Entry, i: number) {
    const li = h("li", { className: "entry-row" });
    const show = () => {
      li.replaceChildren(
        h("span", { className: "title", title: entry.description ?? "", textContent: cfg.line(entry) }),
        h("button", { textContent: "↑", title: "Monter", disabled: i === 0, onclick: () => move(i, -1) }),
        h("button", { textContent: "↓", title: "Descendre", disabled: i === items.length - 1, onclick: () => move(i, 1) }),
        h("button", { textContent: "Modifier", onclick: edit }),
        h("button", { textContent: "Supprimer", onclick: async () => { await api(`/entries/${entry.id}`, "DELETE"); await reload(); } }),
      );
    };
    const edit = () => li.replaceChildren(form(entry, async (body) => { await api(`/entries/${entry.id}`, "PUT", body); await reload(); }, show));
    show();
    return li;
  }

  await reload();
  const add = h("div");
  const addButton = h("button", { textContent: cfg.add, onclick: () => add.replaceChildren(form({}, async (body) => { await api("/entries", "POST", { kind: cfg.kind, ...body }); add.replaceChildren(addButton); await reload(); }, () => add.replaceChildren(addButton))) });
  add.append(addButton);
  return h("details", { className: "list", open: cfg.open }, h("summary", {}, cfg.title, count), list, add, msg);
}
