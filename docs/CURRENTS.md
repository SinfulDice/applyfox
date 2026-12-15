# État du projet

Base de données prête (schéma, migrations, Compose, rôle `api_user`) ; pas encore d'API ni d'extension. Spécification validée (R1–R34). Références : [sujet](../consignes/sujet.md), [SPEC](SPEC.md), [consignes de travail](../AGENTS.md).

## Reprise

- 2026-12-15 : choix validés : API Node.js + TypeScript (Fastify, Drizzle, Zod), extension en TypeScript + esbuild, PostgreSQL et API dans Docker Compose. Cibles v1 : HelloWork + l'ATS le plus fréquent parmi les offres redirigées. CV : génération PDF depuis le profil et extraction du profil depuis un CV en v1.

- 2026-12-15 : R2–R5, R10 vérifiés (`api/test/db`, `scripts/check-deploy.sh`) ; R11 dans [verifications.md](verifications.md). Tables au pluriel (`field_mappings`). La suppression d'un utilisateur cascade vers entreprises et offres malgré `RESTRICT` : gardé par un test.

## TODO

- [ ] Choisir l'ATS cible en parcourant les offres HelloWork/Indeed qui redirigent vers un site externe.
- [ ] API Fastify (R6–R9, R12–R13) : ajouter le service `api` au compose avec l'URL d'`api_user` (R1 complet).
- [ ] Migration ultérieure : `experiences` / `educations` (R16).

## VALIDATIONS

- [ ] Icône de l'extension (renard + formulaire coché, SVG) : validation visuelle par Pierre-Antoine.

## BUGS

