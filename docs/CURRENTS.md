# État du projet

v1 fonctionnelle et testée : base, Compose, API, extension, CV (import, listes, génération, adaptation à l'offre), IA optionnelle, brouillon automatique. Spécification validée (R1–R52, R49 téléphone sans séparateurs). Références : [sujet](../consignes/sujet.md) (copie complète du 2026-12-16), [SPEC](SPEC.md), [consignes de travail](../AGENTS.md), [plan de l'oral](oral.md).

## Reprise

- Tests au 2026-12-16 : `api` 174, `extension` 48 + e2e Firefox 7 (dont un vrai téléchargement), `check-deploy.sh` 3, `web-ext lint` sans erreur. Preuves rejouables : [verifications.md](verifications.md). Image `api` reconstruite, pile lancée (`docker compose up -d`, migrations 0000–0004).
- Brouillon automatique R50–R52 : « Remplir » enregistre un brouillon sans doublon, « J'ai postulé » le promeut, la popup rouverte propose « J'ai postulé » tout de suite. Validé à la main le 2026-12-16. Fiche : [brouillon-et-upsert](explications/brouillon-et-upsert.md).
- ATS : 39 visités, 19 vérifiés (identité remplie), détail et liens dans [ats-survey.md](ats-survey.md) et [oral.md](oral.md). HelloWork vérifié à la main (formulaire rempli, CV adapté). Échecs connus : iframe (Comeet, Greenhouse intégré), champs sans étiquette (Gem), compte obligatoire (Workday…).
- Téléchargements : blob + sans boîte de dialogue (Firefox refuse `data:`) ; essayé à la main, ça marche.
- Import du CV : correctifs et avertissements R48. IA : passerelle `ai.chalumoid.fr`, modèle `Gemma-4-12b`, clé dans `.env` (jamais lue par Claude), 30 appels par jour. Fiches : [ia](explications/ia.md), [config](config/ai-gateway.md).
- `.env.example` complété par Pierre-Antoine (AI_BASE_URL, AI_API_KEY, AI_MODEL) ; Claude ne peut pas le lire (règle de refus).
- Oral du 17/12 (15 h–17 h) : déroulé du sujet et démos dans [oral.md](oral.md) ; fiches dans `docs/explications/` (schéma : [schema-de-la-base](explications/schema-de-la-base.md)).

## TODO

- [ ] Tester le README sur un clone propre (`git clone` ailleurs, `cp .env.example .env`, `docker compose up -d --build`) : le sujet le vérifie en premier.
- [ ] Corriger la 3ᵉ expérience dans les options (« Intérim » en titre, « Manutention et inventaire… » en description).
- [ ] Rejouer les 5 démos de [oral.md](oral.md) et vérifier que les liens ATS répondent encore.
- [ ] Après l'oral : pays dans le profil, compteur « à compléter » sans champs « sans nom », iframes, shadow DOM, champs sans étiquette liée, profil HelloWork depuis le CV ([ats-survey.md](ats-survey.md#pistes-damélioration-par-ordre-de-rapport-utilité--risque)).

## VALIDATIONS

- [ ] Icône de l'extension (renard + formulaire coché, SVG + PNG 48/96) : validation visuelle par Pierre-Antoine.

## BUGS
Aucun connu.
