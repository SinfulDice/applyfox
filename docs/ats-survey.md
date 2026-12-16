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
| Breezy (Blenderbox) | 1 | nom complet, e-mail, téléphone | adresse, lettre, questions ouvertes | bon |
| SmartRecruiters | 3 | rien | tout | **non vérifié** : le formulaire (« Easy apply ») est protégé par un captcha anti-robot (DataDome) et construit en composants web (7 racines shadow DOM, `fill.ts` ne les parcourt pas) |
| Join | 1 | rien | — | **non vérifié** : la page de l'offre n'a aucun champ, le formulaire s'ouvre après un clic |
| Pinpoint | 1 | — | — | **non vérifié** : l'offre était fermée |
| HelloWork | 1 | formulaire de candidature rempli et CV adapté à l'offre (constat de Pierre-Antoine, connecté, 2026-12-16) | non détaillé : pas de capture de la popup | **vérifié à la main**, sans le détail champ par champ. Sans compte, « Postuler » renvoie à la connexion : impossible à rejouer en automatique |

Troisième passe (2026-12-16, soir) : Lever (+2 sites : 8 champs remplis chacun), Greenhouse hébergé (+ Cloudflare : 9), Ashby (+ OpenAI : 3, Linear : 4), Workable (+ Mindera : 5) fonctionnent ; **Greenhouse intégré dans le site de l'entreprise (Datadog, MongoDB) : 0 champ**, le formulaire est dans une iframe d'une autre origine (`job-boards.greenhouse.io/embed/job_app`), hors de portée de l'injection actuelle ; Recruitee (bunq) et Pinpoint : le formulaire s'ouvre après un clic, non vérifiés ; Rippling : accès refusé (403).

Bilan : 12 ATS visités (35 pages), identité remplie sur 8 ATS et 19 sites. Identité remplie sur 8 : Lever, Workable (2 sites), Greenhouse (4 sites), Teamtailor, Personio, Ashby (2 sites), Breezy en automatique, et HelloWork à la main. Non vérifiés : SmartRecruiters (captcha, shadow DOM), Join (clic nécessaire), Pinpoint (offre fermée). Le contrôle ne couvre pas la pièce jointe du CV (R24) ni les listes déroulantes personnalisées (React-select : champs « sans nom »).

## Campagne élargie (2026-12-16, soir) : 39 ATS visités
Pages trouvées par recherche sur le domaine de l'ATS (offres ouvertes), chargées dans Firefox headless, faux profil. Quand le formulaire ne s'affiche qu'après « Postuler », le test suit ce lien (navigation, rien n'est envoyé). Total : 39 ATS visités, **19 avec le formulaire de candidature rempli** (8 de la première série + 11 nouveaux).

**Fonctionnent (identité remplie sur le formulaire de candidature)**
| ATS | Page testée | Remplis |
|---|---|---|
| Jobvite | https://jobs.jobvite.com/snainternational/job/o7VNAfw9/apply | prénom, nom, e-mail, téléphone |
| Homerun | https://kyutai.homerun.co/technical-staff/en/apply?&step=1 | prénom, nom, e-mail, LinkedIn, site |
| Manatal | https://careers-page.com/eks/job/636Y694W/apply | nom complet, e-mail, téléphone |
| Paylocity | https://recruiting.paylocity.com/Recruiting/Jobs/Apply/4654444 | prénom, nom, e-mail, téléphone, ville, LinkedIn |
| JobAffinity (France) | https://jobaffinity.fr/apply/3cp0041qqc1ecpe7ti | prénom, nom, e-mail, téléphone, ville |
| JobScore | https://careers.jobscore.com/apply_flow/standard_applications/apply?job_id=bJyeHy7vjerlQ3TKZDmJyz | prénom, nom, e-mail, ville, LinkedIn, site |
| CareerPlug | https://ladybirdtaco.careerplug.com/jobs/1411087/apps/new | prénom, nom, e-mail, téléphone, ville |
| Recruiterflow | https://recruiterflow.com/recruitingfromscratch/jobs/3581 | prénom, nom, e-mail, téléphone, ville, LinkedIn, disponibilité |
| TalentLyft | https://inetec.talentlyft.com/jobs/field-service-associate-cjcw | prénom, nom, e-mail, téléphone |
| Jobsoid | https://alpha-space.jobsoid.com/j/137091/document-processing-clerk | prénom, nom, e-mail, téléphone |
| Pinpoint | https://workwithus.pinpointhq.com/en/postings/6fc547ee-7139-41eb-92c8-add28d89e8c5/applications/new | prénom, nom, e-mail, téléphone, LinkedIn |

**Ne fonctionnent pas, ou non vérifiés (20)**
| Cause | ATS |
|---|---|
| Compte obligatoire avant le formulaire | Workday, Cornerstone, Avature, UKG (UltiPro), Taleo (seul le formulaire d'inscription se remplit) |
| Accès bloqué par le site | iCIMS (erreur), SmartRecruiters (captcha) |
| Page sans formulaire visible (application JavaScript ou clic sur un bouton) | BambooHR, JazzHR, Freshteam, Jobylon, Paycor, Flatchr, Join, Recruitee, Occupop, ReachMee, Softgarden |
| Formulaire dans une iframe d'une autre origine | Comeet (et Greenhouse intégré dans un site d'entreprise) |
| Champs sans étiquette lisible | Gem : 8 champs, aucun reconnu (étiquettes non reliées aux champs) |

Rippling a refusé l'accès (403) : non compté.

## Pistes d'amélioration (par ordre de rapport utilité / risque)
0. **Champs sans étiquette liée** (Gem) : retrouver le texte du champ par le voisinage (texte précédent, `aria-label`, `placeholder`).
1. **Pays** : demandé sur tous les Greenhouse, sur Workable et sur le profil HelloWork, absent du profil. Demande une colonne `users.country` (migration 0005), le champ dans les options et le mot-clé `pays|country` dans `fill.ts`.
2. **Compte « à compléter » trop gonflé** : les listes déroulantes React (Greenhouse, Ashby) laissent des champs « sans nom » qui doublent chaque question (18 non reconnus sur GitLab, dont la moitié). Les ignorer rendrait le compteur honnête. Risque faible.
3. **Formulaires dans une iframe** (sites carrières qui intègrent Greenhouse, Lever…) : `executeScript` n'injecte que dans la page principale ; il faudrait `allFrames` et la permission de chaque origine d'iframe (R27).
4. **Shadow DOM** (SmartRecruiters, certains ATS en composants web) : `fill.ts` ne parcourt pas les `shadowRoot`.
5. **Adresse** (Breezy) : ne pas la prendre pour la ville sans autre indice (risque d'écrire une rue dans un champ ville).

## Limites constatées
- **Questions ouvertes et listes personnalisées** : jamais remplies sans R25 (mémoire par site) ou R46 (IA).
- **Pays, code postal, titre (« headline »)** : absents du profil, donc jamais remplis.
- **HelloWork** : le formulaire n'est visible qu'une fois connecté. Les pages « Mon profil » (expériences, formations, compétences, langues) ne sont pas prises en charge : leurs champs se remplissent depuis les listes du CV, que « Remplir » ne connaît pas ; sur « Ajouter une expérience », « Intitulé du poste » et « Date de début » seraient confondus avec le poste recherché et la disponibilité.
