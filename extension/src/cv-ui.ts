// Options page: CV import (R17-R18), experiences and educations (R16), CV generation (R19).
import {
  ApiError, PROFILE_FIELDS, api, apiFetch, h, uploadCv,
  type CvMeta, type Entry, type EntryKind, type EntrySuggestion, type ProfileKey, type Suggestions,
} from "./api.js";

type Profile = Record<string, string | null>;
const MAX_CV_BYTES = 5 * 1024 * 1024;

const say = (box: HTMLElement, text: string, cls = "") => { box.className = `msg ${cls}`; box.textContent = text; };

/** Saves a blob through the downloads API (a file chooser opens: the user picks where). */
async function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  try { await browser.downloads.download({ url, filename, saveAs: true }); } finally { setTimeout(() => URL.revokeObjectURL(url), 60_000); }
}
const filenameOf = (res: Response, fallback: string) =>
  decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallback);
const downloadFrom = async (path: string) => {
  const res = await apiFetch(path);
  await saveBlob(await res.blob(), filenameOf(res, "cv.pdf"));
};

const describeError = (e: unknown) =>
  e instanceof ApiError
    ? e.status === 413 ? "Fichier trop gros (5 Mo maximum)."
      : e.status === 400 ? "Ce fichier n'est pas un PDF lisible, ou le profil est incomplet (prénom ou nom manquant)."
      : e.status === 409 ? "Cet email est déjà utilisé par un autre compte."
      : "Erreur de l'API."
    : "API injoignable : la pile Docker est-elle lancée ?";

// ---------- R18: proposals the user validates ----------

function suggestionsPanel(s: Suggestions, profile: Profile, existingEntries: number, onSaved: (msg: string) => void) {
  const msg = h("div", { className: "msg" });
  const root = h("div", { className: "proposals" }, h("h3", { textContent: "Propositions tirées du CV" }));

  const fields: { key: ProfileKey; box: HTMLInputElement; input: HTMLInputElement }[] = [];
  for (const [key, label] of PROFILE_FIELDS) {
    const value = s.profile[key];
    if (!value) continue;
    const current = profile[key];
    const same = (a: string, b: string) => a.replace(/[\s.-]/g, "").toLowerCase() === b.replace(/[\s.-]/g, "").toLowerCase();
    if (current && same(current, value)) continue; // already in the profile (maybe formatted differently)
    // Never pre-tick a value that would replace something the user already entered.
    const box = h("input", { type: "checkbox", checked: !current });
    const input = h("input", { value });
    fields.push({ key, box, input });
    root.append(h("label", { className: "check" }, box, `${label}${current ? ` (actuel : ${current})` : ""}`), input);
  }

  const entries: { kind: EntryKind; box: HTMLInputElement; get: () => EntrySuggestion }[] = [];
  const entryEditor = (kind: EntryKind, e: EntrySuggestion) => {
    const box = h("input", { type: "checkbox", checked: true });
    const title = h("input", { value: e.title, placeholder: "Intitulé" });
    const org = h("input", { value: e.organization ?? "", placeholder: "Structure" });
    const start = h("input", { value: e.startDate ?? "", placeholder: "Début" });
    const end = h("input", { value: e.endDate ?? "", placeholder: "Fin" });
    const desc = h("textarea", { value: e.description ?? "", rows: 3, placeholder: "Description" });
    entries.push({ kind, box, get: () => ({ title: title.value, organization: org.value, startDate: start.value, endDate: end.value, description: desc.value }) });
    return h("div", { className: "entry" }, h("label", { className: "check" }, box, e.title), title, org, h("div", { className: "row" }, start, end), desc);
  };
  if (s.experiences.length) root.append(h("h4", { textContent: "Expériences" }), ...s.experiences.map((e) => entryEditor("experience", e)));
  if (s.educations.length) root.append(h("h4", { textContent: "Formations" }), ...s.educations.map((e) => entryEditor("education", e)));

  if (!fields.length && !entries.length) {
    root.append(h("p", { textContent: "Aucune information reconnue (CV scanné ou sans sections classiques). Saisissez-les à la main ci-dessous." }));
    return root;
  }
  // R18: re-importing a CV would duplicate every entry, so offer to replace the existing ones.
  const replace = h("input", { type: "checkbox", checked: true });
  if (entries.length && existingEntries > 0) {
    root.append(h("label", { className: "check" }, replace, `Remplacer les expériences et formations existantes (${existingEntries} actuellement)`));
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
          if (chosen.length) await api("/entries/import", "POST", { entries: chosen, replace: existingEntries > 0 && replace.checked });
          onSaved(`Enregistré : ${chosenFields.length} champ(s) du profil, ${chosen.length} entrée(s).`);
        } catch (e) { say(msg, describeError(e), "err"); }
      },
    }),
    msg,
  );
  return root;
}

// ---------- R17 + R19: current CV, import, generation ----------

export async function cvView(profile: Profile, refresh: (msg?: string) => Promise<void>) {
  const msg = h("div", { className: "msg" });
  const proposals = h("div");
  let cv: CvMeta | null = null;
  const existingEntries = (await api<Entry[]>("/entries")).length;
  try { cv = await api<CvMeta>("/cv"); } catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }

  const current = cv
    ? h("div", {}, h("span", { textContent: `CV courant : ${cv.filename} (${Math.max(1, Math.round(cv.size / 1024))} Ko)` }),
        h("button", { textContent: "Télécharger", onclick: () => downloadFrom("/cv/file").catch((e) => say(msg, describeError(e), "err")) }))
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
        const { suggestions } = await uploadCv(f);
        say(msg, "CV enregistré. Vérifiez les propositions ci-dessous.", "ok");
        proposals.replaceChildren(suggestionsPanel(suggestions, profile, existingEntries, (m) => void refresh(m)));
      } catch (e) { say(msg, describeError(e), "err"); }
    },
  });

  const generate = h("div", {},
    h("button", { textContent: "Générer un CV (PDF)", onclick: () => downloadFrom("/cv/generate").catch((e) => say(msg, describeError(e), "err")) }),
    h("button", {
      textContent: "Générer et définir comme CV courant",
      onclick: async () => {
        try { await api("/cv/generate", "POST"); await refresh("CV généré et défini comme CV courant."); } catch (e) { say(msg, describeError(e), "err"); }
      },
    }));

  return [
    h("h2", { textContent: "CV" }), current,
    h("label", { textContent: "Fichier PDF (5 Mo maximum)" }), file, importButton, proposals,
    h("h3", { textContent: "Générer depuis le profil" }),
    h("p", { className: "hint", textContent: "Utilise le profil et les listes ci-dessous. Enregistrez-les d'abord." }), generate, msg,
  ];
}

// ---------- R16: experiences and educations ----------

export async function entriesView(kind: EntryKind, title: string, addLabel: string) {
  const list = h("ul", { className: "entries" });
  const msg = h("div", { className: "msg" });
  let items: Entry[] = [];

  const reload = async () => {
    items = (await api<Entry[]>("/entries")).filter((e) => e.kind === kind);
    list.replaceChildren(...items.map(row));
    if (!items.length) list.append(h("li", { textContent: "Aucune entrée." }));
  };
  const move = async (i: number, delta: number) => {
    const ids = items.map((e) => e.id);
    [ids[i], ids[i + delta]] = [ids[i + delta], ids[i]];
    try { await api("/entries/order", "PUT", { kind, ids }); await reload(); } catch (e) { say(msg, describeError(e), "err"); }
  };

  function form(initial: Partial<Entry>, onSave: (body: EntrySuggestion) => Promise<void>, onCancel?: () => void) {
    const t = h("input", { value: initial.title ?? "", placeholder: "Intitulé" });
    const o = h("input", { value: initial.organization ?? "", placeholder: "Structure" });
    const s = h("input", { value: initial.startDate ?? "", placeholder: "Début (ex. 09/2022)" });
    const e = h("input", { value: initial.endDate ?? "", placeholder: "Fin (ex. Présent)" });
    const d = h("textarea", { value: initial.description ?? "", rows: 3, placeholder: "Description" });
    const fail = h("div", { className: "msg err" });
    const save = h("button", {
      className: "primary", textContent: "Enregistrer",
      onclick: async () => {
        fail.textContent = "";
        if (!t.value.trim()) { fail.textContent = "L'intitulé est obligatoire."; return; }
        try { await onSave({ title: t.value, organization: o.value, startDate: s.value, endDate: e.value, description: d.value }); }
        catch (err) { fail.textContent = describeError(err); }
      },
    });
    return h("div", { className: "entry" }, t, o, h("div", { className: "row" }, s, e), d, save, ...(onCancel ? [h("button", { textContent: "Annuler", onclick: onCancel })] : []), fail);
  }

  function row(entry: Entry, i: number) {
    const li = h("li", { className: "entry-row" });
    const show = () => {
      const dates = [entry.startDate, entry.endDate].filter(Boolean).join(" – ");
      li.replaceChildren(
        h("span", { className: "title", title: entry.description ?? "", textContent: [entry.title, entry.organization, dates].filter(Boolean).join(" — ") }),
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
  const openForm = () => add.replaceChildren(form({}, async (body) => { await api("/entries", "POST", { kind, ...body }); add.replaceChildren(addButton); await reload(); }, () => add.replaceChildren(addButton)));
  const addButton = h("button", { textContent: addLabel, onclick: openForm });
  add.append(addButton);
  return [h("h2", { textContent: title }), list, add, msg];
}
