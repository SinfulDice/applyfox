# Oral du jeudi 17/12/2026 (15 h–17 h)

Source : `consignes/sujet.md` (copie complète du Notion, 2026-12-16 ; la copie du 15/12 s'arrêtait aux transactions). Pas de durée par élève dans le sujet.

## Déroulé demandé par le sujet (« Présentation orale »)
1. **Démonstration complète à partir d'une action de l'utilisateur** : par exemple « Remplir » puis « J'ai postulé » sur une offre HelloWork. Dérouler le chemin : extension → API (Fastify, Zod) → PostgreSQL.
2. **Architecture** (extension, API, base, Docker Compose) et **modèle relationnel** : `docs/explications/schema-de-la-base.md` (diagramme à montrer).
3. **Persistance, sécurité, intégrité** : les 5 démos du tableau ci-dessous.
4. **Tests, brièvement** : au moins un test par règle de la SPEC, avec le numéro de la règle dans le nom (`test_R12_…`), écrits avant le code ; on ne change pas le résultat attendu pour faire passer le code. Exemple « dans le bon ordre » du sujet : nos tests vérifient les valeurs et l'ordre (positions des entrées du CV, contenu des réponses), pas seulement un nombre de lignes.
5. **Méthode de travail avec l'IA** : SPEC numérotée validée avant le code (`docs/SPEC.md`), état et tâches dans `docs/CURRENTS.md`, consignes à l'agent dans `AGENTS.md` et `CLAUDE.md` : un nouvel agent reprend sans lire les conversations.
6. **Réponses aux imprévus** (« événements aléatoires ») : à compléter par Pierre-Antoine, je ne les connais pas.
7. **« Chacun doit pouvoir expliquer l'ensemble des choix »** : relire les fiches de `docs/explications/` (pourquoi PostgreSQL, Drizzle, argon2id, transaction pour R28, rôle `api_user`…).

## Livrables du sujet : état
| Livrable | État |
|---|---|
| Code, tests, Compose, scripts d'init de la BDD | présents (`api/`, `extension/`, `compose.yaml`, `docker/db-init/`) |
| Schéma relationnel | `docs/schema-relationnel.md` (colonnes, clés, contraintes, généré depuis la base réelle) et `docs/explications/schema-de-la-base.md` (rôle des tables) ; liés depuis le README |
| README (configuration, lancement, installation de l'extension, tests, configuration sans secrets) | présent ; **`.env.example` : ajouter les trois lignes IA** |
| Documents de travail avec l'IA | `docs/SPEC.md`, `docs/CURRENTS.md`, `AGENTS.md`, `docs/verifications.md` |

## Ce qu'on te demandera de montrer, dans l'ordre du sujet
| # | Critère du sujet | Démo | Où |
|---|---|---|---|
| 1 | Données retrouvées après suppression du conteneur PostgreSQL | Enregistrer un profil depuis l'extension, puis `docker compose rm -sf db && docker compose up -d`, recharger l'extension | R1, R2 : `./scripts/check-deploy.sh` fait la même chose |
| 2 | Compte dédié à l'API, droits limités | `docker compose exec db sh -c 'PGPASSWORD="$API_DB_PASSWORD" psql -U api_user -d "$POSTGRES_DB" -c "SELECT count(*) FROM users"'` (passe), puis le même avec `DROP TABLE users` (refusé : `must be owner of table users`) | R4, `docs/config/`, `docker/db-init/01-api-user.sh` |
| 3 | API sécurisée sans passer par l'extension | `curl -i localhost:3000/profile` → 401 ; `curl -i -X POST localhost:3000/auth/register -H 'content-type: application/json' -d '{"email":"x","password":"1"}'` → 400 ; une ressource d'un autre utilisateur → 404 | R6–R9, `docs/explications/api-securite.md` |
| 4 | Contraintes et clés étrangères | Reprendre une ligne du tableau de `docs/verifications.md` (R11), par exemple `UPDATE applications SET status='hired';` → `applications_status_ck` | R10, R11, `docs/explications/contraintes-et-cles-etrangeres.md` |
| 5 | Transaction avec erreur après la première écriture | `./scripts/demo-transaction.sh` : 12 réponses dont la 12ᵉ vide, refus `400`, 0 ligne conservée | R28, R29, `docs/explications/transactions.md` |

Schéma de la base (13 tables) : `docs/explications/schema-de-la-base.md`. Chaque notion utilisée a une fiche dans `docs/explications/`.

## Démo de l'extension (le cœur du projet)
1. `cd extension && npm run run` (Firefox avec l'extension, pile Docker lancée).
2. Options : profil, CV importé, propositions à valider (R18, avertissements R48).
3. Ouvrir une offre de la liste ci-dessous → icône → « Remplir » (autoriser le site) → bordures vertes/orange, compteur.
4. « Adapter mon CV » sur une offre HelloWork → PDF.
5. « J'ai postulé » → enregistrement transactionnel (R28), statut modifiable.
**Ne jamais cliquer sur « Envoyer » / « Submit »** sur ces vraies offres (R26 : l'extension ne soumet jamais, toi non plus pendant la démo).

## ATS qui fonctionnent : pages de test (vérifiées le 2026-12-16, réponse 200)
Les offres ferment : si un lien est mort, la fiche `docs/ats-survey.md` donne la méthode pour en retrouver une.

| ATS | Lien de l'offre (formulaire) | Ce qui se remplit |
|---|---|---|
| HelloWork | https://www.hellowork.com/fr-fr/emplois/86336944.html (connecté, bouton « Postuler ») | formulaire de candidature + CV adapté (vérifié à la main) |
| Lever | https://jobs.lever.co/palantir/6ed76ce8-4156-4b60-b120-403538bd66cd/apply · https://jobs.lever.co/gohighlevel/2dc54e0c-7a0b-420f-9f36-1a0d91a92c92/apply · https://jobs.lever.co/jumpcloud/af1484dc-9751-4da2-9536-38e34bf6e588/apply | nom complet, e-mail, téléphone, ville, LinkedIn, GitHub, portfolio |
| Greenhouse | https://job-boards.greenhouse.io/anthropic/jobs/5456619008 · https://job-boards.greenhouse.io/discord/jobs/8945798002 · https://job-boards.greenhouse.io/figma/jobs/6280374004 · https://job-boards.greenhouse.io/gitlab/jobs/8955474002 · https://boards.greenhouse.io/cloudflare/jobs/8420352 | prénom, nom, e-mail, téléphone, ville, LinkedIn, site |
| Workable | https://apply.workable.com/blueground/j/DF694D45CA/apply/ · https://apply.workable.com/huggingface/j/2F83B48969/apply/ · https://apply.workable.com/j/360FFD7151/apply | prénom, nom, e-mail, téléphone, ville, liens |
| Ashby | https://jobs.ashbyhq.com/ramp/34413f8d-26bf-4bbc-8ade-eb309a0e2245/application · https://jobs.ashbyhq.com/notion/939da8ac-3f55-4e23-8b13-ed4867a8f4e0/application · https://jobs.ashbyhq.com/openai/8fb1615c-34bf-47c4-a1d1-b7b2f836bbd3/application · https://jobs.ashbyhq.com/linear/d3bc1ced-3ce4-4086-a050-555055dbb1ff/application | nom, e-mail, téléphone, LinkedIn |
| Teamtailor | https://career.teamtailor.com/jobs/8845258-sales-development-representative-north-america/applications/new | prénom, nom, e-mail, téléphone, adresse |
| Personio | https://personio.jobs.personio.de/job/2919702/apply?display=en | prénom, nom, e-mail, téléphone, LinkedIn, date de début |
| Breezy | https://blenderbox.breezy.hr/p/11b55c4e2019-python-technical-architect/apply | nom complet, e-mail, téléphone |

### Autres ATS vérifiés (identité remplie) : 11 de plus
Jobvite https://jobs.jobvite.com/snainternational/job/o7VNAfw9/apply · Homerun https://kyutai.homerun.co/technical-staff/en/apply?&step=1 · Manatal https://careers-page.com/eks/job/636Y694W/apply · Paylocity https://recruiting.paylocity.com/Recruiting/Jobs/Apply/4654444 · JobAffinity (France) https://jobaffinity.fr/apply/3cp0041qqc1ecpe7ti · JobScore https://careers.jobscore.com/apply_flow/standard_applications/apply?job_id=bJyeHy7vjerlQ3TKZDmJyz · CareerPlug https://ladybirdtaco.careerplug.com/jobs/1411087/apps/new · Recruiterflow https://recruiterflow.com/recruitingfromscratch/jobs/3581 · TalentLyft https://inetec.talentlyft.com/jobs/field-service-associate-cjcw · Jobsoid https://alpha-space.jobsoid.com/j/137091/document-processing-clerk · Pinpoint https://workwithus.pinpointhq.com/en/postings/6fc547ee-7139-41eb-92c8-add28d89e8c5/applications/new

**Bilan à annoncer : 39 ATS visités, 19 vérifiés** (8 ATS de la première série + ces 11). Détail des 20 autres dans `docs/ats-survey.md` : compte obligatoire (Workday, Cornerstone, Avature, UKG, Taleo), accès bloqué (iCIMS, SmartRecruiters), page sans formulaire visible (11 ATS), iframe (Comeet), étiquettes non reliées (Gem).

## Ce qu'il faut dire honnêtement
- **Non vérifiés** : SmartRecruiters (captcha anti-robot et composants web), Join, Pinpoint et Recruitee (formulaire après un clic), Rippling (accès refusé).
- **Limite connue qui échoue** : Greenhouse intégré dans le site de l'entreprise (Datadog, MongoDB) : le formulaire est dans une iframe d'une autre origine, l'extension n'y entre pas (0 champ). Piste : injecter aussi dans les iframes, avec la permission de leur origine.
- **Jamais remplis** : questions ouvertes, listes déroulantes personnalisées, pays (absent du profil) ; l'IA optionnelle (R46) et la mémoire par site (R25) répondent à une partie.
- **Pistes** : pays, compteur « à compléter », iframes, shadow DOM : `docs/ats-survey.md`.
- Extraction du CV par règles : limites connues (scans, titres de sections inventés, dates exotiques) ; l'utilisateur valide toujours, des avertissements s'affichent (R48) ; l'IA optionnelle (R47) améliore.

## Avant de partir
- [ ] `docker compose up -d` : `curl localhost:3000/health` répond 200.
- [ ] `cd api && npm test`, `cd extension && npm test` : verts.
- [ ] Compte créé dans les options, CV importé et validé.
- [ ] `.env.example` complété (`AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`) : README fonctionnel pour « un autre groupe ».
- [ ] Un test de `README.md` sur un dossier propre (`git clone` ailleurs, `cp .env.example .env`).
