# applyfox

Extension Firefox qui remplit les formulaires de candidature à partir du profil enregistré (API Fastify + PostgreSQL). Elle ne soumet jamais un formulaire.

Schéma relationnel : [docs/schema-relationnel.md](docs/schema-relationnel.md) (explications : [schema-de-la-base](docs/explications/schema-de-la-base.md)) · Spécification : [docs/SPEC.md](docs/SPEC.md) · État : [docs/CURRENTS.md](docs/CURRENTS.md) · Vérifications : [docs/verifications.md](docs/verifications.md)

## Démarrer la base (Docker requis)
```bash
cp .env.example .env        # puis remplacer les deux mots de passe
docker compose up -d --build
```
`db` démarre PostgreSQL ; `migrate` applique les migrations (`api/drizzle/*.sql`) avec le rôle propriétaire puis s'arrête. Les données sont dans le volume `pgdata` : `docker compose down` les garde, `down -v` les efface.

Le rôle `api_user` est créé **à la première création du volume** seulement. Après un changement de `API_DB_PASSWORD` : `docker compose down -v`.

## Tests
```bash
cd api && npm ci && npm test      # contraintes, droits d'api_user, API, CV (R16–R19)
# hors Docker, les tests de CV lancent `pdftotext` : sudo apt install poppler-utils
./scripts/check-deploy.sh         # Compose, persistance, secrets (R1, R2, R5)
```

## IA (optionnelle)
Sans clé, tout fonctionne par mots-clés. Avec une passerelle compatible OpenAI : `AI_API_KEY`, `AI_MODEL` (et `AI_BASE_URL`) dans `.env`, puis cocher « Utiliser l'IA » dans les options. Détails : [docs/config/ai-gateway.md](docs/config/ai-gateway.md).

## L'API
Lancée par `docker compose up -d` sur `http://127.0.0.1:3000` (`/health`). Elle lit les CV importés avec `pdftotext` (poppler, installé dans l'image) : voir [CV : import et génération](docs/explications/cv-import-et-generation.md).

## L'extension
```bash
cd extension && npm ci
npm run lint     # build + web-ext lint
npm run run      # ouvre Firefox avec l'extension (pile Docker lancée)
npm test         # logique de remplissage (jsdom)
npm run e2e      # vrai Firefox headless (geckodriver), pile Docker lancée
```
Ou, dans Firefox : `about:debugging` → Ce Firefox → Charger un module complémentaire temporaire → `extension/dist/manifest.json` (après `npm run build`). Créer un compte dans la page d'options, puis ouvrir une page de candidature et cliquer sur « Remplir ». L'extension ne soumet jamais le formulaire.

Démo de la transaction : `./scripts/demo-transaction.sh`.
