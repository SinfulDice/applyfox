# Applyfox

## Contexte du projet

Extension Firefox qui remplit automatiquement les formulaires de candidature (HelloWork, puis sites carrières d'entreprises) à partir d'un profil enregistré. L'extension lit et écrit ses données via une API Node.js (Fastify, Drizzle, Zod) reliée à PostgreSQL, déployée avec Docker Compose.

- Projet de cours individuel : 3,5 jours de développement, oral le jeudi 17/12/2026 de 15 h à 17 h. Des événements aléatoires peuvent changer les priorités.
- Sujet : [`consignes/sujet.md`](consignes/sujet.md). Spécification : [`docs/SPEC.md`](docs/SPEC.md). État : [`docs/CURRENTS.md`](docs/CURRENTS.md).
- Contraintes durables : l'extension ne soumet jamais un formulaire ; secrets côté serveur uniquement (ni dans le dépôt, ni dans l'extension) ; l'API se connecte avec un rôle PostgreSQL sans droits DDL ; chaque critère du sujet a une vérification rejouable décrite dans `docs/`.
- Hors périmètre : LinkedIn (conditions d'utilisation) et la soumission automatique.

## Principes de conception

- Appliquer KISS, DRY et YAGNI avec discernement. Éviter la sur-ingénierie, les abstractions prématurées et les dépendances inutiles.
- Proposer des améliorations techniques, fonctionnelles ou visuelles aux spécifications lorsqu'elles apportent une valeur substantielle.

## Reprise du travail

- En début de session, vérifier l'état Git, consulter `docs/CURRENTS.md` s'il existe, puis lire la documentation pertinente pour la tâche. Signaler la présence de `docs/CURRENT.md` comme une erreur de déploiement.
- Inscrire dans la TODO les actions et validations à reprendre. Pour un bug à reprendre, indiquer le problème observé, le résultat attendu et le contrôle à effectuer. Un correctif simple, vérifié dans la foulée, peut tenir dans son commit.
- Une fois le contrôle passé, retirer l'entrée correspondante. Garder dans **Reprise** les résultats utiles à la suite et lier les preuves de recette qui méritent d'être conservées.
- S'appuyer sur le dépôt et sa documentation pour reprendre le travail, sans dépendre de l'historique des conversations.

## Contrôles techniques et mise en page

- Effectuer les contrôles techniques adaptés à la tâche, par exemple les contrôles de syntaxe, les tests fonctionnels, les vérifications d'API et de réponses HTTP ou la comparaison des fichiers servis avec ceux du dépôt.
- Le propriétaire du projet valide la mise en page. Cela inclut les mesures automatisées de disposition ou de débordement dans un navigateur, les essais à différentes résolutions et les captures d'écran destinées au contrôle visuel.

## Documentation

- Donner les commandes de démarrage dans le `README.md`. Décrire les procédures dans `docs/` et les configurations de services externes dans `docs/config/`. Créer un guide quand la procédure mérite une référence dédiée.
- Quand le comportement, une procédure ou l'état du travail évolue, mettre à jour le document de référence concerné. Lier cette référence depuis les autres documents qui en ont besoin.

## Git

- Le propriétaire du projet se charge de créer les dépôts local et distant.
- Après chaque étape cohérente et vérifiée, créer un commit au message explicite contenant uniquement les modifications de la tâche. Pousser le commit vers la branche distante suivie lorsqu'elle est configurée. Pour une tâche longue, pousser les étapes terminées au fur et à mesure.
- Si le push échoue, signaler la cause et ce qui reste à pousser. Ne jamais forcer un push.
