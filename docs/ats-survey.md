# Essai sur de vrais sites de candidature (2026-12-16)

But : voir jusqu'où va R20 (« Remplir ») hors des pages de test. Méthode : `extension/e2e/live.e2e.test.ts`, Firefox headless, **faux profil** (Test Applyfox), aucune connexion, **aucune soumission** (R26). On charge la page, on lance `runFill` et on note les champs remplis et non reconnus.

Rejouer une page :
```
cd extension
LIVE_URL="<url du formulaire>" LIVE_WAIT=12000 LIVE_LOG=/tmp/live.log LIVE_SHOT=/tmp/live.png \
  npx vitest run --config vitest.e2e.config.ts e2e/live.e2e.test.ts
```
Les offres ferment : prendre une offre ouverte (API publique de l'ATS, ou la page carrières de l'entreprise).

## Résultats
| ATS | Pages | Remplis | Non reconnus | Verdict |
|---|---|---|---|---|
| Lever (Palantir) | 1 | nom complet, e-mail, téléphone, ville, LinkedIn, GitHub, portfolio | entreprise actuelle, questions ouvertes | bon |
| Workable (Blueground) | 1 | prénom, nom, e-mail, téléphone, ville | titre, code postal, pays, lettre, questions ouvertes | bon |
| Greenhouse (Anthropic, Discord, Figma) | 3 | prénom, nom, e-mail, téléphone, ville (2 sur 3), LinkedIn, site | pays (liste déroulante React), questions ouvertes, visa, diversité | bon pour l'identité ; les questions sont à la main (ou R46) |
| Teamtailor | 1 | prénom, nom, e-mail, téléphone, adresse (prise pour la ville) | questions ouvertes | bon |
| Personio | 1 | prénom, nom, e-mail, téléphone, LinkedIn, date de début | niveaux de langue, droit de travail | bon |
| Ashby (Ramp) | 1 | e-mail, téléphone, LinkedIn ; **« Legal Name » corrigé** pendant l'essai | questions ouvertes | bon après correction |
| SmartRecruiters | 2 | rien | tout | **non vérifié** : la page de l'offre n'expose aucun champ ; le formulaire s'ouvre dans une autre appli |
| HelloWork | 1 | formulaire de candidature rempli et CV adapté à l'offre (constat de Pierre-Antoine, connecté, 2026-12-16) | non détaillé : pas de capture de la popup | **vérifié à la main**, sans le détail champ par champ. Sans compte, « Postuler » renvoie à la connexion : impossible à rejouer en automatique |

Bilan : 8 ATS visités, 6 avec un vrai formulaire essayé en automatique (11 pages), HelloWork vérifié à la main, SmartRecruiters non vérifié. Le contrôle ne couvre pas la pièce jointe du CV (R24) ni les listes déroulantes personnalisées (React-select : champs « sans nom »).

## Limites constatées
- **Questions ouvertes et listes personnalisées** : jamais remplies sans R25 (mémoire par site) ou R46 (IA).
- **Pays, code postal, titre (« headline »)** : absents du profil, donc jamais remplis.
- **HelloWork** : le formulaire n'est visible qu'une fois connecté. Les pages « Mon profil » (expériences, formations, compétences, langues) ne sont pas prises en charge : leurs champs se remplissent depuis les listes du CV, que « Remplir » ne connaît pas ; sur « Ajouter une expérience », « Intitulé du poste » et « Date de début » seraient confondus avec le poste recherché et la disponibilité.
