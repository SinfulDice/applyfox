# Extension Chrome/Firefox et BDD — v2

Source : [Notion, Geoffroy Ladrat](https://app.notion.com/p/gl-conseil/Extension-Chrome-Firefox-et-BDD-v2-4356f6c0f74181218800fc87d65daf7d) — B3 DEV, Sup de Vinci, 2026/2027. Copie complète du 2026-12-16 (la copie du 2026-12-15 s'arrêtait aux transactions : il manquait l'IA et les tests, les livrables et la présentation orale).

Travail individuel ou en binôme - 3 jours et demi de développement.
La dernière demi-journée sera consacrée aux finitions et aux oraux.
**Oral le jeudi 17/12/2026 de 15 h à 17 h.**
Des événements aléatoires peuvent survenir en cours de projet et vous amener à revoir vos priorités.

## Le sujet

Développez une extension Chrome ou Firefox que vous auriez envie d'utiliser au quotidien !

Le sujet est libre. Votre projet doit justifier l'utilisation d'une base de données relationnelle. Dès le départ, identifiez les données à modéliser et une fonctionnalité qui nécessitera plusieurs écritures dans une même transaction.

Votre extension passera par une API pour lire et écrire ses données dans PostgreSQL. Vous êtes libres de choisir le langage et les outils pour développer l'API.

## Déployer et sécuriser le projet

| À mettre en place | Comment le vérifier ? |
|---|---|
| Déployez PostgreSQL avec Docker Compose. Un autre groupe doit pouvoir lancer le projet sur sa machine en suivant votre README. | Enregistrez des données depuis l'extension. Supprimez puis recréez le conteneur PostgreSQL. Retrouvez-vous vos données dans l'extension ? |
| Créez un compte PostgreSQL dédié à l'API et limitez ses droits au strict nécessaire. Gardez les secrets côté serveur, hors du dépôt et de l'extension. | Avec ce compte, testez une opération autorisée et une opération interdite, par exemple la suppression d'une table. |
| Sécurisez l'API. Validez les données côté serveur, contrôlez les droits de l'utilisateur sur les données concernées et utilisez des requêtes paramétrées pour éviter les injections SQL (un ORM vous simplifiera la vie). | Appelez l'API sans passer par l'extension. Envoyez une donnée invalide ou tentez une action interdite. Vérifiez que l'API refuse la demande et que la base reste inchangée. |

## Garantir l'intégrité des données

### 1. Les contraintes et les clés étrangères

Définissez les contraintes et les clés étrangères adaptées à votre projet. Essayez d'enfreindre l'une de vos règles directement en SQL, sans passer par l'API. Vérifiez que PostgreSQL refuse l'écriture et identifiez la contrainte en cause.

Exemple : sauvegarder les onglets d'une session de navigation (y compris les formulaires en cours de saisie, la position du scroll, etc.)

| Ce que PostgreSQL doit refuser | Contrainte SQL |
|---|---|
| Enregistrer un onglet dont l'URL vaut `NULL` | `NOT NULL` sur `url` |
| Attribuer une position négative à un onglet | `CHECK (position >= 0)` |
| Rattacher un onglet à une session inexistante | `FOREIGN KEY (session_id) REFERENCES sessions(id)` |
| Donner la même position à deux onglets d'une même session | `UNIQUE (session_id, position)` |

### 2. Les transactions

Développez la fonctionnalité qui nécessite plusieurs écritures. Regroupez-les dans une transaction et expliquez pourquoi elles doivent toutes réussir ensemble. Provoquez une erreur après la première écriture et vérifiez qu'aucune des modifications n'a été conservée.

Exemple : et si l'enregistrement du 12ᵉ onglet échoue ? Vous sauvegardez vos 25 onglets pour les rouvrir plus tard, dans le bon ordre et avec les formulaires en cours de saisie. Si l'enregistrement s'arrête au 12ᵉ, que reste-t-il en base de cette nouvelle session ?

## Utilisation de l'IA et tests

**L'IA est autorisée (et encouragée).** Chacun doit maîtriser le périmètre fonctionnel et l'architecture du projet, y compris les parties réalisées par son binôme ou par l'IA.

Vous devez néanmoins mettre en place une véritable méthodologie de travail avec vos agents (SDD, par exemple). Consignez dans le dépôt les spécifications et les tâches à réaliser. Votre binôme ou un nouvel agent doit pouvoir reprendre le travail sans relire vos conversations.

Préparez vos tests automatisés à partir des spécifications avant de déléguer le développement. Vérifiez que le code proposé répond aux spécifications et relancez les tests après chaque modification. Si un test échoue, ne laissez pas l'agent modifier le résultat attendu pour faire passer son code.

Exemple : les 25 onglets s'ouvrent… dans le désordre ! Si votre test vérifie uniquement le nombre d'onglets, il passe. Comment vérifieriez-vous que chacun a retrouvé sa place ?

## Livrables attendus

Regroupez dans un dépôt Git les éléments suivants.

- [ ] Le code source de l'extension et de l'API, les tests automatisés, le fichier Docker Compose et les scripts d'initialisation de la BDD.
- [ ] Le schéma relationnel de votre base.
- [ ] Un README pour configurer et lancer le projet, installer l'extension et reproduire les tests, avec un exemple de configuration sans secrets.
- [ ] Vos documents de travail avec les agents IA, si vous en utilisez (spécifications, instructions, tâches…).

## Présentation orale

Préparez une démonstration complète de votre extension. À partir d'une action de l'utilisateur, présentez l'architecture du projet et votre modèle relationnel.

Montrez comment vous garantissez la persistance, la sécurité et l'intégrité des données. Présentez brièvement vos tests, votre méthode de travail avec l'IA si vous l'avez utilisée et vos réponses aux éventuels imprévus.

**Chacun doit pouvoir expliquer et justifier l'ensemble des choix du groupe.**
