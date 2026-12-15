# État du projet

API, extension et CV (import, extraction, expériences/formations, génération, pièce jointe) faits. Spécification validée (R1–R34, R18 étendue et R18b ajoutée le 2026-12-15). Références : [sujet](../consignes/sujet.md), [SPEC](SPEC.md), [consignes de travail](../AGENTS.md).

## Reprise

- 2026-12-15 : choix validés : API Node.js + TypeScript (Fastify, Drizzle, Zod), extension TypeScript + esbuild, PostgreSQL et API dans Docker Compose.
- Fait : base, Compose (`db`, `migrate`, `api`), rôle `api_user`, API (R6–R9, R12–R15, R25, R28–R31), extension (R20–R23, R25–R27, R31–R34) avec popup et options. Tests : `api/` 40, `extension/` 13, `scripts/check-deploy.sh` 3 ; `web-ext lint` sans erreur. Preuves : [verifications.md](verifications.md).
- CV (R16–R19, R24) : listes élargies (projets, compétences, langues, intérêts, résumé), CV à deux colonnes, migration 0002. `api` 82 tests (dont `api/test/cv.test.ts`), `extension` 20 + e2e 4. Import PDF brut (`PUT /cv`), `pdftotext` dans l'image Docker, propositions validées par l'utilisateur, `cv_entries` (migration 0001), `pdfkit`, `DataTransfer` pour la pièce jointe. Fiche : [cv-import-et-generation](explications/cv-import-et-generation.md). Preuves : [verifications.md](verifications.md#r16r19-r24--cv--import-extraction-expériencesformations-génération).
- CV adapté à l'offre (R35–R40) : score par mots-clés, 3 projets au plus, titre nettoyé, validation dans la popup, CV envoyé conservé avec la candidature (`application_cvs`, migration 0003). `api` 118 tests, `extension` 34 + e2e 5 ; ville extraite du CV (R18) ; titre d'offre choisi parmi des candidats, avertissement de correspondance faible, mémoire du CV adapté 2 h par site (R39). Fiche : [cv-adapte-a-l-offre](explications/cv-adapte-a-l-offre.md). **Non testé dans la vraie popup** (activeTab) : contrôle manuel 8 de [verifications.md](verifications.md#extension--contrôles-manuels-pierre-antoine).
- IA optionnelle (R41–R47) via la passerelle `ai.chalumoid.fr`, modèle `Gemma-4-12b` : notes par entrée, résumé, lecture de l'offre, champs inconnus, relecture du CV ; consentement, plafond de 30 appels par jour, repli sur les mots-clés. Migration 0004. `api` 164 tests, `extension` 39 + e2e 6. Fiche : [ia](explications/ia.md) ; config : [ai-gateway](config/ai-gateway.md). **À contrôler à la main** dans la popup (voir verifications.md).
- Testé dans un vrai Firefox headless (`npm run e2e`, 2 tests) : remplissage React et page d'options. La popup n'est pas automatisable (activeTab) : voir « VALIDATIONS ».
- Tables au pluriel (`field_mappings`). La suppression d'un utilisateur cascade vers entreprises et offres malgré `RESTRICT` : gardé par un test.
- Réponse vide : refusée par le `CHECK` en base (pas par Zod) pour que R29 montre un vrai rollback.

## TODO

- [ ] Choisir l'ATS cible (v1 : fonctionne sur tout site après autorisation, mais HelloWork et l'ATS restent à tester à la main).

## VALIDATIONS

- [ ] IA : activer la case dans les options puis essayer sur une vraie offre : tri par l'IA et raisons, « Proposer un résumé » (relire les avertissements), « Deviner avec l'IA », entreprise et poste préremplis. Ajouter les trois lignes `AI_*` à `.env.example` (la règle du projet m'interdit d'y toucher).
- [ ] CV adapté à l'offre : contrôle manuel 8 (popup sur une vraie offre, lisibilité du panneau, qualité du tri). Essayer sur 2 ou 3 vraies offres et dire si le choix des projets est pertinent.
- [ ] CV : contrôles manuels 6 et 7 de [verifications.md](verifications.md#extension--contrôles-manuels-pierre-antoine) (pièce jointe sur un vrai formulaire, mise en page de la section CV des options, modèle du PDF généré). Essayer aussi l'import avec ton vrai CV : l'extraction par règles est approximative sur les mises en page à colonnes.
- [ ] Icône de l'extension (renard + formulaire coché, SVG + PNG 48/96) : validation visuelle par Pierre-Antoine.
- [ ] Contrôles manuels de l'extension dans Firefox : liste dans [verifications.md](verifications.md#extension--contrôles-manuels-pierre-antoine) (mise en page de la popup/options incluse).

## BUGS
