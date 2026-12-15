# Rôles PostgreSQL et droits minimaux (R3, R4)
**Deux rôles** : le propriétaire (`POSTGRES_USER`) crée les tables via les migrations ; `api_user` ne peut que lire/écrire les lignes.
**Ici** : `docker/db-init/01-api-user.sh` — `CREATE ROLE … LOGIN`, `REVOKE ALL … FROM PUBLIC` (personne n'a de droit par défaut), `GRANT CONNECT`, `GRANT USAGE ON SCHEMA`, puis `ALTER DEFAULT PRIVILEGES` : les tables créées plus tard par le propriétaire donnent automatiquement SELECT/INSERT/UPDATE/DELETE à `api_user`.
**Effet** : `DROP TABLE` → « must be owner » ; `CREATE TABLE` → « permission denied for schema public » (code `42501`). Tests : `api/test/db/api-role.test.ts`.
**Limite assumée** : l'image Postgres rend `POSTGRES_USER` superuser ; acceptable car seul `migrate` l'utilise.
