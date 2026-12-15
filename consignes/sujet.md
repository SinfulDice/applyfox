# Extension Chrome/Firefox et BDD — v2

Source : [Notion, Geoffroy Ladrat](https://app.notion.com/p/gl-conseil/Extension-Chrome-Firefox-et-BDD-v2-4356f6c0f74181218800fc87d65daf7d) — B3 DEV, Sup de Vinci, 2026/2027. Copie du 2026-12-15.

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

### 2. Les transactions

Développez la fonctionnalité qui nécessite plusieurs écritures. Regroupez-les dans une transaction et expliquez pourquoi elles doivent toutes réussir ensemble. Provoquez une erreur après la première écriture et vérifiez qu'aucune des modifications n'a été conservée.

Exemple : et si l'enregistrement du 12ᵉ onglet échoue ?
