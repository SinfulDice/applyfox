# Configuration : clé API Anthropic (Claude)

Statut : **préparation**. Les fonctions IA ne sont pas encore codées ; ce document dit où mettre la clé et ce qu'elle implique.

## Où mettre la clé
1. Obtenir une clé sur la console Anthropic (`console.anthropic.com`, Compte → API keys). Elle commence par `sk-ant-`.
2. L'écrire **dans `.env`** à la racine du projet (fichier non suivi par git), sur une ligne :
   ```
   ANTHROPIC_API_KEY=sk-ant-...
   ```
3. Ajouter la même variable, **sans valeur**, dans `.env.example` pour qu'un autre groupe sache qu'elle existe :
   ```
   # Optionnelle : active les fonctions IA (R41 et suivantes). Sans clé, le tri par mots-clés (R36) est utilisé.
   ANTHROPIC_API_KEY=
   ```
4. `docker compose up -d` : `compose.yaml` transmet la variable au service `api` (vide par défaut, la pile démarre sans clé).

## Règles à respecter (R5)
- La clé vit **uniquement côté serveur** : jamais dans l'extension, jamais dans le dépôt, jamais dans une réponse de l'API, jamais dans un log.
- L'extension ne parle qu'à notre API ; c'est l'API qui appelle Anthropic.
- Ne pas coller la clé dans une conversation, un ticket ou une capture d'écran. En cas de fuite : la révoquer dans la console, en créer une nouvelle.

## Ce qui part chez Anthropic (à savoir avant d'activer)
Le texte de l'offre (titre + texte de la page, 20 000 caractères au plus) et les **faits du CV utiles au tri** (intitulés, structures, dates, descriptions, compétences). Pas de coordonnées (email, téléphone, adresse, liens). L'envoi n'a lieu que si l'utilisateur a activé l'IA dans les options.

## Coût
Quelques centimes par CV adapté. Un plafond d'appels par jour et par utilisateur est prévu dans la SPEC proposée.

## Sans clé
Rien ne change : `/cv/tailor` continue de trier par mots-clés (R36-R37).
