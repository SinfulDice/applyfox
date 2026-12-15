# État du projet

Base de données prête (schéma, migrations, Compose, rôle `api_user`) ; pas encore d'API ni d'extension. Spécification validée (R1–R34). Références : [sujet](../consignes/sujet.md), [SPEC](SPEC.md), [consignes de travail](../AGENTS.md).

## Reprise

- 2026-12-15 : choix validés : API Node.js + TypeScript (Fastify, Drizzle, Zod), extension TypeScript + esbuild, PostgreSQL et API dans Docker Compose.
- Fait : base, Compose (`db`, `migrate`, `api`), rôle `api_user`, API (R6–R9, R12–R15, R25, R28–R31), extension (R20–R23, R25–R27, R31–R34) avec popup et options. Tests : `api/` 40, `extension/` 13, `scripts/check-deploy.sh` 3 ; `web-ext lint` sans erreur. Preuves : [verifications.md](verifications.md).
- Testé dans un vrai Firefox headless (`npm run e2e`, 2 tests) : remplissage React et page d'options. La popup n'est pas automatisable (activeTab) : voir « VALIDATIONS ».
- Tables au pluriel (`field_mappings`). La suppression d'un utilisateur cascade vers entreprises et offres malgré `RESTRICT` : gardé par un test.
- Réponse vide : refusée par le `CHECK` en base (pas par Zod) pour que R29 montre un vrai rollback.

## TODO

- [ ] Choisir l'ATS cible (v1 : fonctionne sur tout site après autorisation, mais HelloWork et l'ATS restent à tester à la main).
- [ ] R24 (joindre le CV au champ fichier) et R17–R19 (import CV, extraction, génération PDF) : non faits ; R16 (expériences/formations) : non fait. Passent en « Plus tard » si le temps manque.

## VALIDATIONS

- [ ] Icône de l'extension (renard + formulaire coché, SVG + PNG 48/96) : validation visuelle par Pierre-Antoine.
- [ ] Contrôles manuels de l'extension dans Firefox : liste dans [verifications.md](verifications.md#extension--contrôles-manuels-pierre-antoine) (mise en page de la popup/options incluse).

## BUGS
