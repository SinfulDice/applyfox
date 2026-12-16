# Vérifications rejouables

Chaque contrainte est testée automatiquement (`cd api && npm test`, noms `test_R10_…`) et peut être enfreinte à la main :

```bash
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

## R11 — enfreindre chaque contrainte de R10
Prérequis : un utilisateur, une entreprise, une offre et une candidature existent (le test automatique les crée). Erreurs relevées sur la base réelle (PostgreSQL 17).

| Règle | Requête qui enfreint | Erreur | Contrainte |
|---|---|---|---|
| Email unique, sans casse | `INSERT INTO users(email,password_hash) VALUES ('verif@test.local','x');` alors que `Verif@Test.local` existe | `23505 duplicate key value violates unique constraint` | `users_email_lower_uq` |
| Statut fermé | `UPDATE applications SET status='hired';` | `23514 violates check constraint` | `applications_status_ck` |
| Type d'événement fermé | `INSERT INTO application_events(application_id,type) VALUES (<id>,'bogus');` | `23514` | `application_events_type_ck` |
| 1 correspondance par (user, domaine, sélecteur) | deux fois `INSERT INTO field_mappings(user_id,domain,selector,profile_key) VALUES (<u>,'a.com','#x','city');` | `23505` | `field_mappings_user_domain_selector_uq` |
| 1 candidature par (user, offre) | deuxième `INSERT INTO applications(user_id,job_offer_id) VALUES (<u>,<offre>);` | `23505` | `applications_user_offer_uq` |
| CV : PDF seulement | `INSERT INTO cvs(user_id,filename,mime_type,data) VALUES (<u>,'a.png','image/png','\x00');` | `23514` | `cvs_mime_type_ck` |
| CV : ≤ 5 Mo | même requête avec `application/pdf` et `decode(repeat('00',5242881),'hex')` | `23514` | `cvs_size_ck` |
| Listes du CV : type fermé (experience, education, project, skill, language, interest) | `INSERT INTO cv_entries(user_id,kind,position,title) VALUES (<u>,'hobby',0,'x');` | `23514` | `cv_entries_kind_ck` |
| Résumé de profil ≤ 1 500 caractères | `UPDATE users SET summary = repeat('x',1501) WHERE id=<u>;` | `23514` | `users_summary_len_ck` |
| Expérience/formation : intitulé non vide | même requête avec `kind='experience'` et `title='  '` | `23514` | `cv_entries_title_not_blank_ck` |
| Expérience/formation : position ≥ 0 | même requête avec `position=-1` | `23514` | `cv_entries_position_ck` |
| CV envoyé : PDF seulement | `INSERT INTO application_cvs(application_id,filename,mime_type,data) VALUES (<a>,'a.png','image/png','\x00');` | `23514` | `application_cvs_mime_type_ck` |
| CV envoyé : ≤ 5 Mo | même requête avec `application/pdf` et `decode(repeat('00',5242881),'hex')` | `23514` | `application_cvs_size_ck` |
| Un CV envoyé par candidature | deux fois `INSERT INTO application_cvs(application_id,filename,mime_type,data) VALUES (<a>,'a.pdf','application/pdf','\x00');` | `23505` | `application_cvs_application_uq` |
| CV envoyé : suppression en cascade | `DELETE FROM applications WHERE id=<a>;` → sa ligne `application_cvs` disparaît | succès | `application_cvs_application_fk` |
| Clé étrangère | `INSERT INTO companies(user_id,name) VALUES (gen_random_uuid(),'Ghost');` | `23503 violates foreign key constraint` | `companies_user_fk` |
| `ON DELETE RESTRICT` | `DELETE FROM companies WHERE id=<entreprise avec offre>;` | `23503 … is still referenced from table "job_offers"` | `job_offers_company_fk` |
| Réponse vide (sert R29) | `INSERT INTO application_answers(application_id,field_key,value) VALUES (<a>,'k','  ');` | `23514` | `application_answers_value_not_blank_ck` |
| `ON DELETE CASCADE` | `DELETE FROM users WHERE id=<u>;` → ses entreprises, offres, candidatures, réponses, événements, sessions disparaissent | succès | `*_user_fk`, `application_*_fk` |

Les autres unicités (`companies_user_name_lower_uq`, `job_offers_user_url_uq`, `cvs_user_uq`, `user_answers_user_key_uq`, `application_answers_application_key_uq`) sont couvertes par les mêmes tests.

Point d'attention : supprimer un utilisateur supprime à la fois ses entreprises et ses offres alors que l'FK offre→entreprise est `RESTRICT`. Ça passe aujourd'hui (ordre de déclenchement des FK de PostgreSQL) ; le test `test_R10_delete_user_deletes_all_their_data` garde ce comportement.

## R4 — droits d'`api_user`
`cd api && npm test` : `test_R4_*` (INSERT/SELECT/UPDATE/DELETE passent ; `DROP TABLE`, `CREATE TABLE`, `TRUNCATE`, `ALTER TABLE` → `42501 permission denied`). À la main :
```bash
docker compose exec db sh -c 'PGPASSWORD="$API_DB_PASSWORD" psql -U api_user -d "$POSTGRES_DB" -c "DROP TABLE users"'
# ERROR:  must be owner of table users
```

## R1, R2, R5 — déploiement
`./scripts/check-deploy.sh` : lance la pile, vérifie les migrations, supprime puis recrée le conteneur `db` en retrouvant la donnée, vérifie que `.env` n'est pas suivi.

## R6–R9, R12–R15, R25, R28–R31 — API
`cd api && npm test` : `test_R6_…` à `test_R31_…` (`api/test/api.test.ts`, appels HTTP réels sur la base). À la main, sans l'extension :
```bash
curl -i localhost:3000/profile                                   # 401 (R7)
curl -i -X POST localhost:3000/auth/register -H 'content-type: application/json' -d '{"email":"x","password":"1"}'   # 400 (R6)
```

## R28–R29 — transaction (démo pour l'oral)
`./scripts/demo-transaction.sh` envoie une candidature de 12 réponses dont la 12ᵉ est vide, puis compte les lignes. Résultat obtenu :
```
POST /applications with 12 answers, the 12th blank:
{"error":"constraint_violation"}   400
companies|0   job_offers|0   applications|0   application_answers|0
```
Pourquoi ça marche : la réponse vide n'est pas refusée par Zod mais par le `CHECK application_answers_value_not_blank_ck`, donc **après** les écritures de l'entreprise, de l'offre, de la candidature et des 11 premières réponses. `db.transaction` (`api/src/routes/applications.ts`) annule tout. Voir `docs/explications/transactions.md`.

## R16–R19, R24 — CV : import, extraction, listes (expériences, formations, projets, compétences, langues, intérêts), génération
`cd api && npm test` : `api/test/cv.test.ts` (`test_R16_…` à `test_R19_…`, vrais PDF générés puis lus par `pdftotext`, appels HTTP sur la base). Prérequis hors Docker : `pdftotext` (`sudo apt install poppler-utils`) ; dans la pile Docker, poppler est installé par `api/Dockerfile`.
À la main, avec un jeton (`TOKEN` issu de `POST /auth/login`) et un PDF `cv.pdf` :
```bash
curl -s -X PUT "localhost:3000/cv?filename=cv.pdf" -H "authorization: Bearer $TOKEN" -H 'content-type: application/pdf' --data-binary @cv.pdf   # R17 + R18 : {cv, suggestions}
curl -s localhost:3000/entries -H "authorization: Bearer $TOKEN"                 # rien n'est enregistré tant que l'utilisateur n'a pas validé (R18)
curl -s localhost:3000/cv/generate -H "authorization: Bearer $TOKEN" -o genere.pdf   # R19 : télécharge
curl -i -X PUT localhost:3000/cv -H "authorization: Bearer $TOKEN" -H 'content-type: application/pdf' --data-binary 'pas un pdf'   # 400 invalid_pdf, l'ancien CV reste (R18b)
```
Réimport sans doublon : `POST /entries/import` avec `"replace": true` supprime les entrées du même type puis insère les nouvelles (test `test_R18_replace_…`, atomique et limité à l'utilisateur).
Dans la base : `SELECT filename, octet_length(data) FROM cvs;` (une seule ligne par utilisateur, R17) et `SELECT kind, position, title FROM cv_entries ORDER BY kind, position;` (R16).
Limite connue : l'extraction par règles (R18) lit bien les CV simples en texte avec des titres de section classiques ; sur des colonnes mélangées ou un scan, les propositions sont partielles ou vides (R18b), d'où la validation obligatoire. Le modèle PDF de R19 (deux colonnes : colonne principale profil/expériences/projets/formation, colonne latérale compétences/langues/centres d'intérêt, sections vides non dessinées ; en-tête avec contacts à droite, dates alignées à droite, puces ; tailles réduites jusqu à 76 % pour tenir sur une page quand c est possible) n utilise que les polices standard (Latin-1) : un emoji ou un caractère hors Latin-1 n'apparaît pas.
Côté extension : `test_R24_…` (`npm test`, jsdom) et `test_R24_cv_is_attached_with_datatransfer_…` (`npm run e2e`, vrai Firefox : `DataTransfer` réel, événement `change` reçu par la page). `test_R17_R18_R16_R19_…` (e2e) déroule la page d'options : import d'un PDF, propositions affichées sans rien enregistrer, le prénom existant n'est pas remplacé par défaut, validation, listes remplies, génération et CV courant.

## R50–R52 — brouillon automatique
`cd api && npm test` : `test_R50_replaying_the_draft_over_three_pages_creates_no_duplicate` (1 entreprise, 1 offre, 1 candidature, réponses fusionnées), `test_R50_a_blank_answer_…`, `test_R50_a_draft_never_changes_…`, `test_R52_posting_promotes_the_draft_…` (même `id`, un seul événement `applied`, second envoi `409`) et `test_R52_a_failure_while_promoting_…`. Extension : `test_R51_…` (`npm test`). À la main, sur la pile lancée : trois `PUT /applications/draft` avec la même URL, puis un `POST /applications` : une seule ligne dans `applications`, statut `applied` (essai du 2026-12-16 : `201`, `200`, `201`, puis `409`). Fiche : `docs/explications/brouillon-et-upsert.md`. Popup (à la main) : « Remplir » sur chaque page du formulaire, le bloc « Candidature en cours » reste le même ; rouvrir la popup après un clic sur la page montre « J'ai postulé » tout de suite.

## R35–R40 — CV adapté à l'offre
`cd api && npm test` : `api/test/tailor.test.ts` (`test_R36_…` à `test_R40_…`, appels HTTP sur la base, PDF relus avec `pdftotext`). `cd extension && npm test` : `test_R35_…` (lecture de l'offre) et `test_R39_…` (le CV adapté remplace le nôtre, jamais le fichier de l'utilisateur) ; `npm run e2e` : `test_R35_R39_…` dans un vrai Firefox.
À la main, avec un jeton :
```bash
curl -s -X POST localhost:3000/cv/tailor -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"title":"Développeur React H/F - Paris","text":"Vous maîtrisez React, TypeScript et Docker."}'   # R36-R37 : titre nettoyé, score, projets retenus, rien n'est écrit
curl -s -X POST localhost:3000/cv/tailored -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"entryIds":["<id>"],"jobTitle":"Développeur React"}' -o adapte.pdf                              # R38
```
Démo de la transaction R40 (pour l'oral) : `test_R40_if_storing_the_cv_fails_nothing_is_kept_…` remplace le générateur de PDF par un fichier de 5 Mo + 1 octet. L'API écrit l'entreprise, l'offre, la candidature, les réponses, l'événement, puis le CV : le `CHECK application_cvs_size_ck` refuse la dernière écriture et `db.transaction` annule tout (réponse `400 constraint_violation`, aucune ligne conservée). Voir `docs/explications/cv-adapte-a-l-offre.md`.
Sur de vraies offres (pages publiques, sans connexion, compte de test supprimé à la fin ; essai du 2026-12-15 sur 6 offres Scaleway : titres justes, « Senior Frontend Developer » met « Front-end » et le projet React en tête ; sur une offre hors sujet, quelques mots accidentels subsistent) : `OFFER_URLS=<url1>,<url2> OFFERS_CV=<cv.pdf> OFFERS_LOG=rapport.txt npm run e2e -- offers` (dans `extension/`) ouvre chaque offre dans Firefox, lit la page comme la popup, appelle `/cv/tailor` et écrit le rapport (titre, projets retenus, compétences triées, mots trouvés). La popup elle-même n'est pas automatisable.
Mémoire par site (R39) : `cd extension && npm test` (`test/memory.test.ts` : 2 heures, un seul CV par site, effacement, aucune donnée de l'offre). La ville (R18) : `test_R18_city_…` (« Ville : Bordeaux », « Adresse : …, 69003 Lyon », « 33000 BORDEAUX », pas de ville inventée).
Limites connues : le score compte des mots (un mot rare comme « Docker » est discriminant, « Python » dans toutes les offres l'est moins) ; d'où la validation obligatoire. Sur une page dont l'offre se charge après coup (application monopage) ou dans une iframe, seul le titre est lu : le résultat est alors pauvre.

## R41–R47 — IA optionnelle (passerelle externe)
`cd api && npm test` : `api/test/ai.test.ts` (`test_R41_…` à `test_R47_…`, faux fournisseur, aucun appel réseau) ; `cd extension && npm test` (`test/ai.test.ts`) et `npm run e2e` (`test_R43_R47_…` : la case IA est décochée par défaut, le bouton « Améliorer avec l'IA » n'apparaît qu'avec elle). Contraintes SQL de `ai_usage` : `test_R10_ai_usage_…`.
Ce qui est prouvé par les tests : rien n'est envoyé case décochée (`test_R43_switched_off_nothing_is_sent_…`) ; plafond respecté même en requêtes parallèles (`test_R43_parallel_requests_cannot_exceed_the_limit`) ; aucune coordonnée dans les requêtes (`test_R43_what_is_sent_never_contains_…`) ; ni la clé ni le message d'erreur de la passerelle ne sortent (`test_R43_the_key_and_the_gateway_error_never_reach_the_client_…`) ; chaque cause de repli donne le bon motif (`test_R44_…`) ; une entrée ou une valeur inventée est écartée (`test_R47_invented_entries_and_values_are_dropped`).
**Vérification réelle** (vraie passerelle, vraie API, offre publique Scaleway, CV inventé, compte supprimé à la fin) : `node scripts/live-ai-check.mjs` avec la pile lancée et `AI_API_KEY`/`AI_MODEL` dans `.env`. Résultat du 2026-12-15 avec `Gemma-4-12b` : R41 « Senior Frontend Developer », projet React noté 3 et projet mobile noté 0, avec une raison par entrée ; R42 résumé de 263 caractères, aucun avertissement ; R45 entreprise et poste justes ; R46 5 champs reconnus sur 6 (la question libre « Pourquoi nous rejoindre ? » correctement laissée vide) ; R47 CV relu à l'identique en 3 essais sur 3 (après correction d'un `null` que le modèle renvoie parfois).
Contrôle manuel à faire par Pierre-Antoine : activer l'IA dans les options, « Adapter mon CV » sur une vraie offre (raisons affichées, « Proposer un résumé »), « Deviner avec l'IA » sur un formulaire, « J'ai postulé » (entreprise et poste préremplis). Rappel : l'IA n'est pas testable dans la popup en automatique (activeTab).

## Extension — contrôles manuels (Pierre-Antoine)
Pile lancée, `cd extension && npm run run` (ouvre Firefox avec l'extension). Compte créé dans les options.
1. R34 : icône renard + formulaire coché visible dans la barre et la page des modules.
2. R20/R22 : sur une page de candidature, « Remplir » → bordures vertes/orange, compteur « X remplis, Y à compléter ».
3. R27 : au premier usage sur un site, Firefox demande l'accès à ce site ; refuser → rien n'est rempli.
4. R25 : choisir une donnée pour un champ orange ; relancer « Remplir » : il est rempli.
5. R26 : le formulaire n'est jamais envoyé.
6. R24 : sur un formulaire avec un champ « CV », « Remplir » joint le CV courant (message vert « CV … joint ») ; sans CV enregistré, message orange. Le fichier n'est pas envoyé : le formulaire n'est jamais soumis.
7. R17–R19 (page d'options) : importer un PDF, corriger/décocher les propositions, enregistrer ; réordonner (↑ ↓), modifier, supprimer une expérience ; « Générer un CV (PDF) » ouvre le sélecteur d'enregistrement ; vérifier la mise en page de la section CV.
8. R35–R40 : sur une page d'offre, « Adapter mon CV à l'offre » → la liste montre ce qui est retenu (3 projets au plus, les plus pertinents d'abord), les mots trouvés et le titre proposé ; décocher une entrée, « Joindre à la page » → message vert ; « J'ai postulé » → « Candidature et CV adapté enregistrés » ; dans la liste des candidatures, le bouton « CV » télécharge le CV envoyé ; un fichier choisi à la main dans le champ n'est jamais remplacé ; sur le formulaire (autre page du même site, dans les 2 heures), « CV adapté mémorisé » propose « Joindre le CV adapté », et « J'ai postulé » enregistre le titre et l'URL de l'offre ; « Oublier » efface la mémoire ; message orange « Correspondance faible » sur une offre hors sujet.
9. R28/R30/R31 : « J'ai postulé » enregistre ; un second clic → « Déjà enregistrée » ; changer un statut dans la liste.
Automatisé : `cd extension && npm test` (jsdom), `npm run lint` (`web-ext lint`, R32) et `npm run e2e` (vrai Firefox headless piloté par geckodriver, pile Docker lancée) :
- `test_R23_…` : sur une page React, l'état React suit les valeurs remplies et survit à un re-rendu ; bordures vertes/orange (R22) ; aucun `submit` (R26).
- `test_R14_R15_R32_…` : l'extension chargée dans Firefox ; page d'options : création de compte, profil enregistré, réponse type ajoutée, session retrouvée après rechargement (jeton dans `browser.storage.local`).
Sur un vrai site (public, sans connexion, profil factice, jamais d'envoi) : `LIVE_URL=<page> npm run e2e -- live` affiche les champs remplis / non reconnus et enregistre une capture. Essai du 2026-12-15 sur un formulaire Lever (Scaleway) : 8 champs remplis (nom complet, email, téléphone, ville, LinkedIn, GitHub, site) ; restent orange : « Current company », deux questions propres à l'entreprise, le choix de localisation. Le premier essai avait révélé « Full name » et « Current location » non reconnus : corrigé (`test_R21_full_name_and_location_labels_…`). HelloWork : le formulaire de candidature est derrière une connexion, donc non testé de mon côté.
Non automatisé : la popup (clic sur « Remplir », demande d'accès au site, « J'ai postulé ») : Firefox ne cache l'URL de l'onglet qu'avec `activeTab`, accordé par un vrai clic sur l'icône ; à contrôler à la main (liste ci-dessus).
