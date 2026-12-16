# État du projet

v1 fonctionnelle et testée : base, Compose, API, extension, CV (import, listes, génération, adaptation à l'offre) et IA optionnelle. Spécification validée (R1–R47). Références : [sujet](../consignes/sujet.md), [SPEC](SPEC.md), [consignes de travail](../AGENTS.md).

## Reprise

- Tests au 2026-12-16 : `api` 167, `extension` 40 + e2e Firefox 6, `check-deploy.sh` 3, `web-ext lint` sans erreur. Preuves rejouables : [verifications.md](verifications.md).
- Import du CV : correctifs et avertissements R48 (2026-12-16) ; essai sur 8 ATS réels : [ats-survey.md](ats-survey.md). Image `api` reconstruite.
- Pile : `docker compose up -d` (migrations 0000–0004). La base a été vidée le 2026-12-15 : recréer le compte dans les options, puis importer le CV.
- IA : passerelle `ai.chalumoid.fr`, modèle `Gemma-4-12b`, clé dans `.env` (jamais lue par Claude), 30 appels par jour. Fiches : [ia](explications/ia.md), [config](config/ai-gateway.md).
- Oral du 17/12 (15 h–17 h) : fiches dans `docs/explications/` (schéma de la base : [schema-de-la-base](explications/schema-de-la-base.md)) ; démos `./scripts/demo-transaction.sh` et `node scripts/live-ai-check.mjs`.
- La popup n'est pas automatisable (activeTab) : ce qui s'y passe se contrôle à la main.

## TODO

- [ ] Tester HelloWork à la main, connecté (le formulaire n'est pas visible sans compte) : voir [ats-survey.md](ats-survey.md#à-faire-à-la-main-pierre-antoine). Choisir l'ATS cible : Lever, Workable, Greenhouse, Teamtailor et Personio fonctionnent déjà.
- [ ] Ajouter à `.env.example` les trois lignes `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` (valeurs vides pour la clé et le modèle).

## VALIDATIONS

- [ ] Contrôles manuels dans Firefox (popup, options, CV, adaptation à l'offre, IA) : liste dans [verifications.md](verifications.md#extension--contrôles-manuels-pierre-antoine), mise en page incluse.
- [ ] Icône de l'extension (renard + formulaire coché, SVG + PNG 48/96) : validation visuelle.

## BUGS
Aucun connu.
