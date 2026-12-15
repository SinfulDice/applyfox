# applyfox

Extension Firefox qui remplit les formulaires de candidature à partir du profil enregistré (API Fastify + PostgreSQL). Elle ne soumet jamais un formulaire.

Spécification : [docs/SPEC.md](docs/SPEC.md) · État : [docs/CURRENTS.md](docs/CURRENTS.md) · Vérifications : [docs/verifications.md](docs/verifications.md)

## Démarrer la base (Docker requis)
```bash
cp .env.example .env        # puis remplacer les deux mots de passe
docker compose up -d --build
```
`db` démarre PostgreSQL ; `migrate` applique les migrations (`api/drizzle/*.sql`) avec le rôle propriétaire puis s'arrête. Les données sont dans le volume `pgdata` : `docker compose down` les garde, `down -v` les efface.

Le rôle `api_user` est créé **à la première création du volume** seulement. Après un changement de `API_DB_PASSWORD` : `docker compose down -v`.

## Tests
```bash
cd api && npm ci && npm test      # contraintes (R10) et droits d'api_user (R4)
./scripts/check-deploy.sh         # Compose, persistance, secrets (R1, R2, R5)
```
L'API et l'extension arrivent dans les lots suivants.
