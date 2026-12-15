# Spécification — applyfox

À valider par Pierre-Antoine avant tout code. Chaque règle a au moins un test nommé `test_R<n>_...`. Une règle qui ne peut se vérifier qu'à l'œil (mise en page, icône) a sa procédure dans `docs/verifications.md`.

## Objectif

Postuler presque en un clic : l'extension Firefox remplit le formulaire de candidature à partir du profil et du CV enregistrés, l'utilisateur relit et envoie lui-même, puis enregistre la candidature d'un clic.

## v1

### Déploiement (critère « Docker Compose »)
- **R1** `docker compose up -d` lance PostgreSQL et l'API. Le README suffit à un autre groupe pour lancer le projet et charger l'extension.
- **R2** Les données sont dans un volume nommé : après `docker compose rm -sf db` puis `docker compose up -d`, les données saisies depuis l'extension sont toujours là.
- **R3** Le schéma est créé par des migrations Drizzle versionnées (`api/drizzle/*.sql`), appliquées avec un rôle propriétaire, jamais avec `api_user`.

### Compte PostgreSQL et secrets (critère « droits minimaux »)
- **R4** L'API se connecte avec le rôle `api_user`, créé par le script d'initialisation : `SELECT`, `INSERT`, `UPDATE`, `DELETE` sur les tables de l'application et rien d'autre. Avec ce rôle, un `INSERT` passe, un `DROP TABLE` ou un `CREATE TABLE` échoue.
- **R5** Les mots de passe PostgreSQL sont dans `.env` (non suivi, modèle `.env.example`). L'extension ne contient aucun secret : elle ne connaît que l'URL de l'API et le jeton de session de l'utilisateur.

### Sécurité de l'API (critère « API sécurisée »)
- **R6** Chaque corps, paramètre et query est validé par un schéma Zod. Une donnée invalide renvoie `400` et la base reste inchangée.
- **R7** Toute route hors inscription et connexion exige un jeton valide, sinon `401`.
- **R8** Un utilisateur ne peut ni lire ni modifier les données d'un autre : réponse `404`, base inchangée.
- **R9** Toutes les requêtes passent par Drizzle (requêtes paramétrées). Aucun SQL construit par concaténation de données utilisateur.

### Intégrité (critère « contraintes et clés étrangères »)
- **R10** Le schéma impose au minimum :
  - email d'utilisateur unique, sans tenir compte de la casse ;
  - statut de candidature dans une liste fermée (`CHECK`) : `draft`, `applied`, `interview`, `offer`, `rejected`, `withdrawn` ;
  - type d'événement dans une liste fermée (`CHECK`) ;
  - une seule correspondance par (utilisateur, domaine, sélecteur) dans `field_mapping` ;
  - une seule candidature par (utilisateur, offre) ;
  - CV : type MIME `application/pdf` et taille ≤ 5 Mo (`CHECK`) ;
  - clés étrangères partout ; suppression d'un utilisateur = suppression de ses données (`ON DELETE CASCADE`) ; une entreprise liée à des offres ne peut pas être supprimée (`ON DELETE RESTRICT`).
- **R11** `docs/verifications.md` donne, pour chaque contrainte de R10, une requête SQL qui l'enfreint, l'erreur PostgreSQL attendue et le nom de la contrainte.

### Compte utilisateur
- **R12** Inscription avec email et mot de passe (8 caractères minimum) ; le mot de passe est haché avec argon2id, jamais stocké en clair.
- **R13** La connexion renvoie un jeton de session aléatoire, stocké haché en base, valable 30 jours. La déconnexion le supprime. L'extension le garde dans `browser.storage.local`.

### Profil
- **R14** La page d'options permet de lire et modifier le profil : prénom, nom, email, téléphone, ville, titre recherché, LinkedIn, GitHub/site, disponibilité.
- **R15** Réponses types : l'utilisateur crée, modifie et supprime des paires (clé, texte), par exemple « prétentions salariales ». Une clé est unique par utilisateur.
- **R16** Listes ordonnées utilisées par la génération du CV : expériences et formations (intitulé, structure, dates, description), projets (intitulé, type, dates, description), compétences (catégorie + liste, ex. « Langages : Python, Go »), langues (langue + niveau) et centres d'intérêt. L'utilisateur saisit aussi un court texte de profil (résumé, 1 500 caractères maximum).

### CV
- **R17** L'utilisateur importe un CV PDF de 5 Mo maximum, stocké en `bytea` avec son nom et son type. Un nouvel import remplace l'ancien.
- **R18** À l'import, l'API extrait le texte du PDF avec `pdftotext` (poppler, installé dans l'image Docker) puis, par règles : l'email, le téléphone, les liens LinkedIn/GitHub, le nom probable, le texte de profil, et les listes de R16 : expériences, formations, projets, compétences, langues, centres d'intérêt (sections repérées par leur titre : « Expérience(s) », « Formation(s) », « Projets », « Compétences », « Langues », « Centres d'intérêt », « Profil »…, chaque entrée avec ses champs). La page d'options affiche ces propositions dans des champs modifiables, chaque entrée pouvant être décochée ; **rien n'est enregistré dans le profil sans validation de l'utilisateur**. Si des expériences ou formations existent déjà, une case « Remplacer les entrées existantes » (cochée par défaut) permet de ne pas créer de doublons : à la validation, les entrées existantes du même type que celles validées sont supprimées et remplacées, dans la même transaction. Case décochée : les entrées validées sont ajoutées à la suite.
- **R18b** Un PDF sans texte (scan) ou sans section reconnue donne des propositions vides, sans erreur : l'utilisateur saisit à la main (R16). Un fichier qui n'est pas un PDF lisible est refusé (`400`) et l'ancien CV est conservé.
- **R19** L'utilisateur génère un CV PDF à partir de son profil et des listes de R16 (modèle fixe à deux colonnes, `pdfkit`, sans IA) : en-tête avec nom, titre et contacts ; colonne principale : profil, expériences, projets, formation ; colonne latérale : compétences, langues, centres d'intérêt. Une section vide n'est pas affichée. Le CV tient sur une page quand c'est possible (tailles réduites jusqu'à 76 %). Il peut être téléchargé ou défini comme CV courant (il remplace alors l'ancien, R17). Sans prénom ni nom dans le profil, la génération est refusée (`400`).

### Remplissage
- **R20** Sur une page de candidature HelloWork ou de l'ATS choisi, le bouton « Remplir » de la popup remplit les champs reconnus.
- **R21** Un champ est reconnu par ses attributs `autocomplete`, `label`, `name`, `id`, puis `placeholder`. Une correspondance enregistrée pour ce domaine (R25) est prioritaire.
- **R22** Les champs remplis sont entourés en vert, les champs non reconnus en orange ; la popup affiche « X remplis, Y à compléter ».
- **R23** Les champs gérés par React ou Vue reçoivent la valeur via le setter natif suivi des événements `input` et `change` : la valeur est conservée quand le formulaire se met à jour.
- **R24** S'il y a un champ fichier pour le CV, le CV courant y est joint (`DataTransfer`).
- **R25** Sur un champ non reconnu, l'utilisateur choisit la donnée du profil à y mettre ; ce choix est enregistré dans `field_mapping` (domaine, sélecteur) et réutilisé aux remplissages suivants.
- **R26** **L'extension ne soumet jamais un formulaire** : elle n'appelle ni `submit()`, ni `requestSubmit()`, ni `click()` sur un bouton, et ne déclenche aucun événement `submit`.
- **R27** L'accès à un site est demandé à l'utilisateur au premier usage (`browser.permissions.request`), site par site.

### Enregistrer la candidature (critère « transaction »)
- **R28** Le bouton « J'ai postulé » enregistre en **une seule transaction** : l'entreprise (réutilisée si elle existe déjà, sinon créée), l'offre (titre, URL), la candidature (statut `applied`), une réponse par champ rempli et l'événement `applied`. Si une écriture échoue, plus rien n'est conservé.
- **R29** Démonstration de R28 : une candidature dont une des réponses enfreint une contrainte (par exemple la 12ᵉ réponse est vide) est refusée, et l'entreprise, l'offre et les 11 premières réponses n'existent pas en base. Procédure dans `docs/verifications.md`.
- **R30** Postuler deux fois à la même offre renvoie `409` et n'écrit rien.
- **R31** La popup liste les 10 dernières candidatures avec leur statut. Changer un statut met à jour la candidature et ajoute un événement, dans une même transaction.

### Extension
- **R32** Firefox Manifest V3 ; `web-ext lint` ne renvoie aucune erreur.
- **R33** Interface en français.
- **R34** Icône personnalisée : renard stylisé + formulaire coché, en SVG avec PNG 48 et 96 px. Jamais l'icône par défaut. Validée à l'œil par Pierre-Antoine.

## Plus tard
- Sites carrières d'entreprises et autres ATS.
- Adaptation du CV à l'offre par IA, puis lettre de motivation.
- Statistiques des candidatures (taux de réponse, délais).
- Version Chrome.
- Ajout au portfolio.

## Hors périmètre
- LinkedIn (conditions d'utilisation).
- Indeed : iframe anti-bot et conditions d'utilisation qui limitent l'automatisation.
- Soumission automatique des formulaires.

## Ordre de réalisation proposé
1. Critères notés d'abord : R1–R13, R28–R30 (Docker, droits, sécurité, contraintes, transaction).
2. Profil et remplissage : R14–R15, R20–R27, R31–R34.
3. CV en dernier : R16–R19. Si le temps manque avant l'oral, ces règles passent en « Plus tard ».
