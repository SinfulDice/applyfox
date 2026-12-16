import { ApiError, type AiStatus, api, clearToken, getToken, h, PROFILE_FIELDS, setToken } from "./api.js";
import { KINDS, cvView, entriesView } from "./cv-ui.js";

const app = document.getElementById("app")!;
type Profile = Record<string, string | null>;
type Answer = { id: string; key: string; text: string };

// R43: the AI is off until the user switches it on here, and says what is sent.
function aiView(ai: AiStatus, refresh: (msg?: string) => Promise<void>) {
  const msg = h("div", { className: "msg" });
  const box = h("input", { type: "checkbox", checked: ai.enabled, disabled: !ai.available });
  box.onchange = async () => {
    try { await api("/profile", "PUT", { aiEnabled: box.checked }); await refresh(box.checked ? "IA activée." : "IA désactivée."); }
    catch { box.checked = !box.checked; msg.className = "msg err"; msg.textContent = "Réglage non enregistré."; }
  };
  return [
    h("h2", { textContent: "Intelligence artificielle" }),
    h("p", { className: "hint", textContent: "Désactivée par défaut. Activée, elle aide à choisir ce qui va dans le CV adapté, rédige un résumé que vous corrigez, lit l'offre pour préremplir « J'ai postulé » et devine les champs que l'extension ne connaît pas. Sans elle, tout fonctionne par mots-clés." }),
    h("label", { className: "check" }, box, "Utiliser l'IA"),
    h("ul", { className: "hint plain" },
      h("li", { textContent: "Envoyé à la passerelle : le texte de l'offre et les faits de votre CV (intitulés, structures, descriptions), les libellés des champs d'un formulaire." }),
      h("li", { textContent: "Jamais envoyé : votre nom, email, téléphone, ville, liens. Une seule exception, que vous déclenchez vous-même : « Améliorer avec l'IA » envoie le texte complet du CV." })),
    h("p", { className: ai.available ? "hint" : "msg warn", textContent: ai.available ? (ai.limit === null ? "Aucun plafond d'appels." : `Appels restants aujourd'hui : ${ai.remaining} sur ${ai.limit}.`) : "L'IA n'est pas configurée sur ce serveur (clé absente)." }),
    msg,
  ];
}

const card = (id: string, ...children: Node[]) => h("section", { className: "card", id }, ...children);

function loginView(message = "") {
  const email = h("input", { type: "email", required: true, autocomplete: "email" });
  const password = h("input", { type: "password", required: true, minLength: 8, autocomplete: "current-password" });
  const msg = h("div", { className: "msg err", textContent: message });
  const submit = async (path: "/auth/login" | "/auth/register") => {
    msg.textContent = "";
    try {
      if (path === "/auth/register") await api(path, "POST", { email: email.value, password: password.value });
      const { token } = await api<{ token: string }>("/auth/login", "POST", { email: email.value, password: password.value });
      await setToken(token);
      await render();
    } catch (e) {
      msg.textContent = e instanceof ApiError && e.status === 409 ? "Cet email a déjà un compte."
        : e instanceof ApiError && e.status === 401 ? "Email ou mot de passe incorrect."
        : e instanceof ApiError && e.status === 400 ? "Email invalide ou mot de passe trop court (8 caractères minimum)."
        : "API injoignable : la pile Docker est-elle lancée ?";
    }
  };
  app.replaceChildren(h("section", { className: "card narrow" },
    h("h2", { textContent: "Connexion" }),
    h("label", { textContent: "Email" }), email,
    h("label", { textContent: "Mot de passe (8 caractères minimum)" }), password,
    h("button", { className: "primary", textContent: "Se connecter", onclick: () => submit("/auth/login") }),
    h("button", { textContent: "Créer un compte", onclick: () => submit("/auth/register") }),
    msg,
  ));
}

function profileView(profile: Profile) {
  const inputs = new Map<string, HTMLInputElement | HTMLTextAreaElement>();
  const msg = h("div", { className: "msg" });
  const form: HTMLElement[] = PROFILE_FIELDS.flatMap(([key, label]) => {
    const input = h("input", { value: profile[key] ?? "", type: key === "email" ? "email" : "text" });
    inputs.set(key, input);
    return [h("label", { textContent: label }), input];
  });
  // Short text shown at the top of the generated CV (R16); not used to fill forms.
  const summary = h("textarea", { value: profile.summary ?? "", rows: 4, maxLength: 1500, placeholder: "2-3 phrases : qui vous êtes et ce que vous cherchez" });
  inputs.set("summary", summary);
  form.push(h("label", { textContent: "Profil pour le CV (résumé, 1 500 caractères maximum)" }), summary);
  const save = h("button", {
    className: "primary", textContent: "Enregistrer le profil",
    onclick: async () => {
      const body = Object.fromEntries(Array.from(inputs, ([k, i]) => [k, i.value.trim() === "" ? null : i.value.trim()]));
      if (body.email === null) delete body.email; // email cannot be empty
      try { await api("/profile", "PUT", body); msg.className = "msg ok"; msg.textContent = "Profil enregistré."; }
      catch (e) { msg.className = "msg err"; msg.textContent = e instanceof ApiError && e.status === 409 ? "Cet email est déjà utilisé." : "Données invalides."; }
    },
  });
  return [h("h2", { textContent: "Profil" }), ...form, save, msg];
}

async function answersView() {
  const list = h("ul");
  const key = h("input", { placeholder: "Clé (ex. prétentions salariales)" });
  const text = h("input", { placeholder: "Réponse" });
  const msg = h("div", { className: "msg err" });
  const refresh = async () => {
    const answers = await api<Answer[]>("/answers");
    list.replaceChildren(...answers.map((a) => h("li", {}, h("span", { className: "title", textContent: `${a.key} : ${a.text}` }),
      h("button", { textContent: "Supprimer", onclick: async () => { await api(`/answers/${a.id}`, "DELETE"); await refresh(); } }))));
  };
  await refresh();
  const add = h("button", {
    textContent: "Ajouter",
    onclick: async () => {
      msg.textContent = "";
      try { await api("/answers", "POST", { key: key.value, text: text.value }); key.value = text.value = ""; await refresh(); }
      catch (e) { msg.textContent = e instanceof ApiError && e.status === 409 ? "Cette clé existe déjà." : "Clé et réponse obligatoires."; }
    },
  });
  return [h("h2", { textContent: "Réponses types" }), list, h("div", { className: "row" }, key, text), add, msg];
}

// `notice` is shown at the top after a save that reloads the page (CV proposals, generation).
async function render(notice = "") {
  if (!(await getToken())) return loginView();
  try {
    const logout = h("button", {
      textContent: "Se déconnecter",
      onclick: async () => { try { await api("/auth/logout", "POST"); } finally { await clearToken(); await render(); } },
    });
    const profileData = await api<Profile>("/profile");
    const ai = await api<AiStatus>("/ai/status");
    // One card per section; the ids are the targets of the navigation in the header.
    app.replaceChildren(
      ...(notice ? [h("div", { className: "msg ok", textContent: notice })] : []),
      card("profil", ...profileView(profileData)),
      card("ia", ...aiView(ai, render)),
      card("cv", ...(await cvView(profileData, ai, render))),
      card("listes", h("h2", { textContent: "Listes du CV" }), ...(await Promise.all(KINDS.map(entriesView)))),
      card("reponses", ...(await answersView())),
      card("compte", h("h2", { textContent: "Compte" }), logout),
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return loginView("Session expirée, reconnectez-vous.");
    app.replaceChildren(h("div", { className: "msg err", textContent: "API injoignable : lancez `docker compose up -d`." }));
  }
}

void render();
