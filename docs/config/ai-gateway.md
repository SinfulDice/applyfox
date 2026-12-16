# Configuration : passerelle IA (`https://ai.chalumoid.fr/v1`)

Statut : **en service** (R41–R47). Voir [l'IA optionnelle](../explications/ia.md). Ce document dit où mettre la clé et ce que ça implique.

## Ce qu'on sait de la passerelle
- URL de base : `https://ai.chalumoid.fr/v1`. Elle ressemble à un proxy de modèles (en-tête `x-llm-proxy-overhead-duration-ms`), qui répond `401 Authorization header missing` sans clé.
- Routes vues : `/v1/models`, `/v1/chat/completions`, `/v1/messages` (toutes `401` sans clé). On utilisera `/v1/chat/completions`, le format le plus répandu, avec l'en-tête `Authorization: Bearer <clé>`.
- Les modèles disponibles (`Gemma-4-12b`, `Qwen4` le 2026-12-15) ne sont connus qu'avec la clé : `curl -H "Authorization: Bearer $AI_API_KEY" https://ai.chalumoid.fr/v1/models` (à lancer par toi ; la clé ne se colle pas dans une conversation).

## Variables (service `api`, via `.env`)
| Variable | Rôle | Défaut |
|---|---|---|
| `AI_API_KEY` | la clé de la passerelle | vide : IA désactivée |
| `AI_BASE_URL` | l'adresse de la passerelle | `https://ai.chalumoid.fr/v1` |
| `AI_MODEL` | le nom du modèle (une valeur de `/v1/models`) ; retenu : `Gemma-4-12b` | vide : IA désactivée |
| `AI_DAILY_LIMIT` | plafond d'appels IA par utilisateur et par jour (entier ≥ 1) ; absent ou vide : pas de plafond | aucun |

À ajouter dans `.env` (jamais dans le dépôt) :
```
AI_API_KEY=...
AI_MODEL=...
```
Et dans `.env.example`, sans valeur, pour qu'un autre groupe sache qu'elles existent :
```
# Optionnelles : active les fonctions IA. Sans clé, le tri par mots-clés (R36) est utilisé.
AI_BASE_URL=https://ai.chalumoid.fr/v1
AI_API_KEY=
AI_MODEL=
```
Puis `docker compose up -d` (la pile démarre aussi sans clé).

## Règles (R5)
- La clé reste **côté serveur** : pas dans l'extension, pas dans le dépôt, pas dans une réponse de l'API, pas dans un log.
- L'adresse de la passerelle vient seulement de la configuration serveur, jamais d'une requête de l'utilisateur.
- En cas de fuite de la clé : la révoquer côté passerelle et en créer une autre.

## Ce qui part vers la passerelle (à savoir avant d'activer)
Le texte de l'offre (titre + texte de la page, 20 000 caractères au plus) et les **faits du CV utiles au tri** (intitulés, structures, dates, descriptions, compétences), sans coordonnées. Ils partent chez la passerelle et chez le modèle qu'elle appelle. L'envoi n'a lieu que si l'utilisateur a activé l'IA dans les options.

## Sans clé
Rien ne change : `/cv/tailor` trie par mots-clés (R36-R37).
