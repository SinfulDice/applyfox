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
- Lancer : à définir
- Tests : à définir
- Build : à définir

## Pièges connus
- 
