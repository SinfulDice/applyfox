# L'IA optionnelle (R41–R47)

## Principe
Une passerelle de modèles (`AI_BASE_URL`, API compatible OpenAI, route `/chat/completions`) aide à cinq choses. L'IA **choisit et reformule à partir des faits du CV, jamais elle n'en invente**, et l'utilisateur valide avant tout usage. Sans clé, case décochée, plafond atteint ou erreur : l'appli marche comme avant (tri par mots-clés, R44).

| Règle | Ce que fait l'IA | Où |
|---|---|---|
| R41 | note chaque entrée de 0 à 3 pour une offre (remplace le score par mots) | `POST /cv/tailor` |
| R42 | rédige 2 phrases de « Profil » à partir des faits ; `warnings` signale chiffres, noms propres, technos absents du CV et de l'offre | `POST /cv/tailor/summary` |
| R45 | lit l'offre : entreprise, poste, lieu, contrat | `POST /ai/offer` |
| R46 | devine quelle donnée du profil va dans un champ inconnu (elle ne voit que le libellé) | `POST /ai/fields` |
| R47 | relit tout le CV quand les règles le lisent mal ; chaque valeur doit se retrouver dans le texte | `POST /cv/analyze-ai` |

## Architecture (`api/src/ai/`)
- `client.ts` : le seul endroit qui parle à la passerelle. Clé, URL et modèle viennent de l'environnement serveur (R5). Une nouvelle tentative sur `429`, `5xx` ou erreur réseau, 45 s de délai, jamais le message d'erreur de la passerelle renvoyé.
- `service.ts` : `useAi` vérifie dans l'ordre serveur configuré, case de l'utilisateur, plafond. Le créneau est pris **de façon atomique** (`INSERT … ON CONFLICT DO UPDATE … WHERE calls < limite`), donc des requêtes parallèles ne dépassent pas le plafond. Tout échec devient une `AiRefusal` à raison fixe (`disabled`, `unavailable`, `quota`, `invalid`).
- `tasks.ts` : les prompts et surtout la **validation** de ce que le modèle répond.
- Le client est injectable (`buildApp(db, { ai })`) : les tests utilisent un faux fournisseur, aucun appel réseau.

## Garde-fous
- **Consentement** : désactivée par défaut (`users.ai_enabled`), avec la liste de ce qui part. Jamais envoyés : nom, email, téléphone, ville, liens (test `test_R43_what_is_sent_never_contains_…`). Seule exception, déclenchée par l'utilisateur : « Améliorer avec l'IA » (R47) envoie le texte complet du CV, et le dit.
- **Plafond** : 30 appels par jour et par utilisateur (`AI_DAILY_LIMIT`), table `ai_usage`.
- **Injection** : l'offre est une donnée non fiable, entourée de balises qu'elle ne peut pas fermer ; le modèle n'a aucun outil ; ids courts (`e1`, `e2`…) jamais les vrais ; un id inconnu est ignoré ; une réponse incomplète ou hors 0-3 est rejetée.
- **Anti-invention** : R41 et R47 valident chaque valeur ; R42 affiche des avertissements. Limite connue : une qualité inventée (« rigoureux ») n'est pas détectée automatiquement, d'où la relecture obligatoire et la consigne du prompt.
- **Robustesse** : un modèle n'est pas strict. Vu en réel : `"interests": null` dans 2 réponses sur 5, ce qui invalidait tout. R47 écarte maintenant ce qui est inutilisable et garde le reste.

## Quel modèle (test du 2026-12-15, données inventées)
Deux modèles proposés par la passerelle : `Gemma-4-12b` et `Qwen4`.

| | Gemma-4-12b | Qwen4 |
|---|---|---|
| JSON propre sans consigne de format | non (extractible) | oui |
| Justesse de l'ordre des entrées | 0,93 / 0,95 / 1,00 | 0,88 / 0,94 / 0,94 |
| Latence du résumé | 2,4 s | 24 s |
| Invention de chiffres, technos, noms | aucune | aucune (mais ajoute des qualités) |
| Fiabilité | un `429` du fournisseur amont sur 11 | 11 sur 11 |

Choix : `Gemma-4-12b` (rapide, prudent), changeable avec `AI_MODEL` sans toucher au code. Vérification de bout en bout : `node scripts/live-ai-check.mjs` (vraie offre publique, CV inventé, compte de test supprimé).
