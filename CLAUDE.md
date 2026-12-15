# applyfox
Mode : prof
Cours : BDD (Geoffroy Ladrat) — oral : 2026-12-17, 15 h–17 h — seul
Extension Firefox qui remplit les formulaires de candidature à partir du profil enregistré, avec une API et PostgreSQL (Docker Compose).

@AGENTS.md

## Consignes
Le sujet est dans `consignes/sujet.md`. Il prime sur les règles du hub. En cas de conflit, suis les consignes et signale-le en une ligne.
`SPEC.md` est dans `docs/SPEC.md`.

## Particularités de ce projet
- `docs/CURRENTS.md` remplace `STATE.md` (modèle du cours) : /debut le lit, /fin le réécrit.
- **Push après chaque commit** (exception à la règle du hub, accordée pour ce projet seulement). Jamais de push forcé.
- L'extension ne soumet jamais un formulaire de candidature.
- Chaque notion du cours utilisée a sa fiche dans `docs/explications/` (pour l'oral).

## Stack
- Extension : Firefox Manifest V3, TypeScript, esbuild, `web-ext`.
- API : Node.js + TypeScript, Fastify, Drizzle (migrations SQL versionnées), Zod.
- Base : PostgreSQL dans Docker Compose (avec l'API). Rôle `api_user` sans droits DDL.

## Commandes
- Lancer : `cp .env.example .env` puis `docker compose up -d --build`
- Tests : `cd api && npm test` (base lancée) ; `./scripts/check-deploy.sh`
- Build : `cd api && npx tsc -p .` ; `cd extension && npm run build` (sortie `extension/dist/`)
- Extension : `cd extension && npm test && npm run lint` ; `npm run e2e` (Firefox headless, pile lancée)

## Pièges connus
- e2e : geckodriver télécharge son binaire dans `/tmp` au premier lancement ; les pages `moz-extension://` s'ouvrent via le contexte chrome (`MOZ_REMOTE_ALLOW_SYSTEM_ACCESS`).
- Le script `docker/db-init/` ne tourne qu'à la création du volume : changer `API_DB_PASSWORD` demande `docker compose down -v`.
- Tests API hors Docker : `pdftotext` requis (`sudo apt install poppler-utils`) ; `pdftotext` ne rend pas les lignes vides, l'extraction (`api/src/cv/extract.ts`) n'en dépend pas.
- Le téléchargement de PDF passe par `browser.downloads` (permission `downloads`) : pas de `.click()` dans `src/` (test R26).
- IA optionnelle : `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` dans `.env` (serveur seulement, R5) ; sans clé tout marche par mots-clés. Vérification réelle : `node scripts/live-ai-check.mjs`. Les tests IA n'appellent jamais le réseau (faux fournisseur).
- Ne pas lire `.env` ; les tests le chargent eux-mêmes. 
