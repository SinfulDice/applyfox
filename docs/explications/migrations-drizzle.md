# Migrations Drizzle (R3)
**Ce que c'est** : on décrit le schéma en TypeScript (`api/src/db/schema.ts`) ; `drizzle-kit generate` écrit le SQL versionné dans `api/drizzle/`, `drizzle-kit migrate` l'applique et note dans la base ce qui est fait.
**Ici** : `api/drizzle.config.ts` lit `DATABASE_OWNER_URL` (rôle propriétaire). Le service `migrate` (`api/Dockerfile`) lance la commande une fois. L'API, elle, n'aura que l'URL d'`api_user`.
**Modifier le schéma** : éditer `schema.ts` → `cd api && npx drizzle-kit generate` → relire le SQL → `docker compose up -d --build`. Ne jamais éditer une migration déjà appliquée.
