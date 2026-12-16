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
- **R18** À l'import, l'API extrait le texte du PDF avec `pdftotext` (poppler, installé dans l'image Docker) puis, par règles : l'email, le téléphone, la ville (ligne « Ville : … », « Localisation : … », « Adresse : … », ou code postal suivi d'une ville dans les premières lignes), les liens LinkedIn/GitHub (ou un site personnel à défaut), le nom probable, le texte de profil, et les listes de R16 : expériences, formations, projets, compétences, langues, centres d'intérêt (sections repérées par leur titre : « Expérience(s) », « Formation(s) », « Projets », « Compétences », « Langues », « Centres d'intérêt », « Profil »…, chaque entrée avec ses champs). La page d'options affiche ces propositions dans des champs modifiables, chaque entrée pouvant être décochée ; **rien n'est enregistré dans le profil sans validation de l'utilisateur**. Si des expériences ou formations existent déjà, une case « Remplacer les entrées existantes » (cochée par défaut) permet de ne pas créer de doublons : à la validation, les entrées existantes du même type que celles validées sont supprimées et remplacées, dans la même transaction. Case décochée : les entrées validées sont ajoutées à la suite.
- **R18b** Un PDF sans texte (scan) ou sans section reconnue donne des propositions vides, sans erreur : l'utilisateur saisit à la main (R16). Un fichier qui n'est pas un PDF lisible est refusé (`400`) et l'ancien CV est conservé.
- **R48** Avertissements d'import. La réponse de `PUT /cv` contient aussi `warnings`, une liste de codes : `no_text` (le PDF n'a aucun texte : scan), `nothing_found` (du texte, mais ni expérience, ni formation, ni projet, ni compétence reconnus) `entries_truncated` (30 entrées atteintes dans une liste : les suivantes sont ignorées) et, quand quelque chose a été lu (jamais en même temps que `nothing_found`), `no_name` (ni prénom ni nom trouvés) et `no_experience` (aucune expérience reconnue alors qu'une ligne courte du CV parle d'expérience ou de stage : un titre de section n'a sans doute pas été reconnu). Liste vide si tout va bien. L'extension les affiche en clair sous le message d'import ; les propositions restent à valider (R18).
- **R19** L'utilisateur génère un CV PDF à partir de son profil et des listes de R16 (modèle fixe à deux colonnes, `pdfkit`, sans IA) : en-tête avec nom, titre et contacts ; colonne principale : profil, expériences, projets, formation ; colonne latérale : compétences, langues, centres d'intérêt. Une section vide n'est pas affichée. Le CV tient sur une page quand c'est possible (tailles réduites jusqu'à 76 %). Il peut être téléchargé ou défini comme CV courant (il remplace alors l'ancien, R17). Sans prénom ni nom dans le profil, la génération est refusée (`400`).

### CV adapté à l'offre (sans IA)
- **R35** Sur une page d'offre, le bouton « Adapter mon CV » de la popup lit les titres candidats de la page (jusqu'à 3 `h1`, le premier `h2`, `og:title`, le titre de la page) et le texte visible de la page (20 000 caractères maximum) et les envoie à l'API. Le texte de l'offre n'est jamais stocké. Comme pour « Remplir », l'accès au site est demandé (R27).
- **R36** `POST /cv/tailor` compare les mots de l'offre à ceux de chaque entrée du CV (intitulé, structure, description ; pour une compétence : catégorie et liste). Les mots sont mis en minuscules, sans accents, le « s » final est ignoré, 3 lettres minimum (sauf `ia`, `ai`, `ui`, `ux`, `go`, et les mots avec `#` ou `+` comme `c#`, `c++`), « front-end », « back-end » et « full stack » lus comme un seul mot (`frontend`, `backend`, `fullstack`), hors mots vides français et anglais et mots génériques d'offre (« poste », « équipe », « mission », « page », « code »…). Le score d'une entrée est le nombre de mots distincts de l'offre qu'elle contient. La route n'écrit rien en base et renvoie la proposition : ordre, entrées retenues ou retirées, mots trouvés, titre proposé, et `lowMatch` (vrai si aucune entrée n'a un score d'au moins 2).
- **R37** Sélection et ordre : les expériences, formations, langues et centres d'intérêt sont toujours tous gardés, dans leur ordre ; les projets sont limités aux 3 meilleurs scores, les plus pertinents d'abord (égalité : ordre d'origine) ; les catégories de compétences sont triées par score décroissant (égalité : ordre d'origine), aucune n'est retirée. Le titre sous le nom est préinscrit avec l'intitulé de l'offre : parmi les titres candidats, découpés aux « - », « – », « — », « | » et « · », celui qui contient le plus de mots de poste (« developer », « ingénieur », « manager »… ; les mots de contrat comme « stage » ou « alternance » comptent moitié moins), marques « H/F » ou « F/H » retirées, 80 caractères maximum ; il est modifiable ; s'il est vide, le titre du profil est utilisé.
- **R38** La popup montre ce qui est retenu, retiré et mis en avant, avec les mots trouvés ; elle avertit quand `lowMatch` est vrai (aucune entrée autre qu'une langue ou un centre d'intérêt n'a un score d'au moins 2 : une langue ou un loisir qui « correspond » ne prouve pas que l'offre convient). Le message dit que **l'offre correspond peu au profil** quand le tri vient de l'IA, et que **le tri est peu fiable** quand il vient des mots-clés ; l'utilisateur peut décocher des entrées et corriger le titre. Rien n'est généré avant son clic. `POST /cv/tailored` génère le PDF à partir de la sélection validée (ids dans l'ordre choisi) ; un id qui n'appartient pas à l'utilisateur donne `404` et rien n'est généré.
- **R39** Le CV adapté est joint au champ fichier de la page (R24) à la place du CV courant, pour cette page seulement : le CV courant n'est pas modifié. Un fichier que l'utilisateur a lui-même choisi dans le champ n'est jamais remplacé. Il peut aussi être téléchargé. La dernière sélection adaptée est mémorisée pour le site (domaine) pendant 2 heures dans le stockage local de l'extension (sélection, titre et URL de l'offre ; jamais le texte de l'offre) : sur une autre page du même site, par exemple le formulaire de candidature, la popup propose « Joindre le CV adapté » sans refaire le tri, et « J'ai postulé » (R28) enregistre alors le titre et l'URL de l'offre ; un bouton « Oublier » efface la mémoire.
- **R40** « J'ai postulé » (R28) enregistre aussi le CV adapté envoyé, dans la table `application_cvs` (une ligne par candidature ; PDF seulement, 5 Mo maximum ; clé étrangère avec `ON DELETE CASCADE`), dans la même transaction que le reste : si une écriture échoue, plus rien n'est conservé. Le serveur régénère le PDF à partir de la sélection (le fichier n'est pas renvoyé par l'extension). `GET /applications/:id/cv` le renvoie ; `404` si la candidature n'est pas à l'utilisateur (R8) ou n'a pas de CV adapté. La popup indique, dans la liste des candidatures, celles qui ont un CV et permet de le télécharger.

### IA (passerelle externe, optionnelle)
- **R41** Quand l'IA est disponible (R43), `POST /cv/tailor` demande au modèle une note de 0 à 3 et une raison courte (120 caractères au plus) pour chaque entrée du CV. Cette note remplace le score par mots de R36 pour R37 (3 meilleurs projets, compétences triées, égalité : ordre d'origine). La réponse indique `source` (`ai` ou `keywords`) et, pour chaque entrée, `reason`. La réponse du modèle n'est acceptée que si elle note **chaque** entrée exactement une fois avec un entier de 0 à 3 ; un id inconnu est ignoré ; sinon c'est le repli (R44).
- **R42** `POST /cv/tailor/summary` (offre + ids de la sélection) renvoie un texte de « Profil » en français, à la première personne, de 400 caractères au plus et 2 phrases, écrit **uniquement** à partir des faits fournis (résumé du profil et entrées sélectionnées) : ni chiffre, ni durée, ni employeur, ni technologie, ni diplôme, ni qualité personnelle absents des faits. Il renvoie aussi `warnings` : les chiffres, noms propres et technologies du texte qui ne sont ni dans le CV ni dans l'offre. La popup l'affiche dans un champ modifiable après un clic sur « Proposer un résumé » (jamais automatiquement). Le texte validé part avec la sélection (`summary`, 600 caractères au plus) vers `POST /cv/tailored` et `POST /applications` (R38, R40) et remplace le résumé de **ce CV seulement** : le profil n'est pas modifié.
- **R43** Consentement et limites. L'IA est **désactivée par défaut** : une case « Utiliser l'IA » dans les options (`users.ai_enabled`) explique ce qui part (R41, R42, R45 : le texte de l'offre et les faits du CV ; R46 : des libellés de formulaire, et R54 : les clés (jamais les textes) des réponses types ; jamais nom, email, téléphone, ville ni liens, sauf R47, expliqué sur son bouton). `GET /ai/status` donne `{available, enabled, remaining, limit}`. **Aucun plafond par défaut** (décision du 2026-12-16 : l'instance n'a qu'un utilisateur, qui paie sa propre clé) : `remaining` et `limit` valent alors `null`. `AI_DAILY_LIMIT=N` (entier ≥ 1) remet un plafond de N appels par utilisateur et par jour UTC, tous appels IA confondus. Les appels sont comptés dans la table `ai_usage` dans les deux cas. La clé, l'URL et le modèle ne viennent que de l'environnement du serveur (R5) et ne sont jamais dans une réponse ni un log ; une erreur de la passerelle n'est jamais renvoyée telle quelle. Le texte de l'offre est une donnée non fiable : entouré de balises, le prompt interdit de suivre ses instructions ; le modèle n'a aucun outil et toute réponse est validée.
- **R44** Repli. Sans clé ni modèle, case décochée, plafond atteint, délai de 45 s dépassé, erreur de la passerelle (après une nouvelle tentative sur `429` et `5xx`) ou réponse invalide : R41 répond comme avant avec `source: "keywords"` et `aiNote` (`disabled`, `unavailable`, `quota` ou `invalid`) ; R42, R45, R46 et R47 répondent `503 ai_unavailable` (`429 ai_quota` si le plafond est atteint) et la popup garde son comportement sans IA, en l'indiquant en une ligne.
- **R45** Lecture de l'offre : `POST /ai/offer` (titres candidats + texte, 20 000 caractères au plus) renvoie `{company, jobTitle, location, contract}` (chaque valeur : texte de 120 caractères au plus ou `null`). La popup s'en sert pour préremplir « Entreprise » et « Poste » de « J'ai postulé » (R28) ; les champs restent modifiables et rien n'est enregistré avant le clic.
- **R46** Champs inconnus : `POST /ai/fields` reçoit au plus 40 champs `{id, label}` (libellé de 200 caractères au plus ; aucune donnée du profil) et renvoie `{matches: [{id, profileKey}]}` où `profileKey` est l'une des clés du profil (`firstName`, `lastName`, `fullName`, `email`, `phone`, `city`, `jobTitle`, `linkedinUrl`, `websiteUrl`, `availability`) ; toute autre valeur ou id inconnu est écarté. Le bouton « Deviner avec l'IA » de la popup remplit ces champs avec les valeurs du profil et mémorise le choix par site comme R25 ; il ne touche jamais aux champs exclus par R21 et ne soumet rien (R26).
- **R47** Analyse du CV par l'IA : après l'import, le bouton « Améliorer avec l'IA » (jamais automatique, avec l'avertissement que **le texte complet du CV, coordonnées comprises, est envoyé**) appelle `POST /cv/analyze-ai`, qui analyse le CV stocké (texte de `pdftotext`, 30 000 caractères au plus) et renvoie des propositions de même forme que R18 avec `source: "ai"`. Toute valeur proposée doit figurer dans le texte du CV (sans tenir compte des accents, de la casse ni des espaces), sinon elle est écartée. L'utilisateur valide comme pour R18 : rien n'est enregistré avant.

### Remplissage
- **R20** Sur une page de candidature HelloWork ou de l'ATS choisi, le bouton « Remplir » de la popup remplit les champs reconnus.
- **R21** Un champ est reconnu par ses attributs `autocomplete`, `label`, `name`, `id`, puis `placeholder`. Une correspondance enregistrée pour ce domaine (R25) est prioritaire.
- **R22** Les champs remplis sont entourés en vert, les champs non reconnus en orange ; la popup affiche « X remplis, Y à compléter ».
- **R23** Les champs gérés par React ou Vue reçoivent la valeur via le setter natif suivi des événements `input` et `change` : la valeur est conservée quand le formulaire se met à jour.
- **R24** S'il y a un champ fichier pour le CV, le CV courant y est joint (`DataTransfer`).
- **R25** Sur un champ non reconnu, l'utilisateur choisit la donnée du profil à y mettre ; ce choix est enregistré dans `field_mapping` (domaine, sélecteur) et réutilisé aux remplissages suivants.
- **R26** **L'extension ne soumet jamais un formulaire** : elle n'appelle ni `submit()`, ni `requestSubmit()`, ni `click()` sur un bouton, et ne déclenche aucun événement `submit`.
- **R49** Le téléphone est rempli sans espaces, points, tirets ni parenthèses (chiffres et `+` seulement) : `06 64 28 46 47` donne `0664284647`. Le profil enregistré n'est pas modifié. Raison : des formulaires (HelloWork) refusent les séparateurs.
- **R27** L'accès à un site est demandé à l'utilisateur au premier usage (`browser.permissions.request`), site par site.

### Enregistrer la candidature (critère « transaction »)
- **R52** « J'ai postulé » (R28), s'il existe un brouillon de cette offre (R50), le passe à `applied` au lieu de créer une autre candidature : mêmes écritures, dans la même transaction (statut, titre et entreprise corrigés par l'utilisateur, réponses complétées sans perdre celles du brouillon, CV adapté, événement `applied`). La popup n'a pas besoin des champs de la page : les réponses du brouillon restent.
- **R53** Import tolérant aux mises en page courantes (précise R18). L'extraction reconnaît aussi : (a) un nom écrit sur deux lignes consécutives (« Camille » puis « DURAND ») : sur les deux premières lignes du CV, si aucun des deux mots n'est un titre de section, un métier ou un nom de ville ou de pays courant ; plus bas (jusqu'à la ligne 8), si les deux mots figurent dans l'adresse e-mail ; (b) des titres de section en capitales avec un qualificatif devant (« RELATED EXPERIENCE », « ENGINEERING EXPERIENCE », « LANGUAGE SKILLS ») ; (c) des titres en lettres espacées, en entier ou en partie (« C O N TA C T », « PA R C O U R S A C A D É M I Q U E »), qui ouvrent toujours une section, même inconnue (rangée dans « autre »), pour ne pas déborder sur la section précédente. Les propositions restent à valider (R18).
- **R54** « Deviner avec l'IA » connaît aussi les réponses types (précise R46, R43). Pour `POST /ai/fields`, le serveur lit lui-même les **clés** (titres) des réponses types de l'utilisateur et les ajoute à la demande ; leur **texte** ne part jamais, pas plus que le profil. Le modèle peut renvoyer `answer:<clé>` pour un champ de question ouverte (« Pourquoi nous rejoindre ? ») ; une clé qui n'existe pas est écartée comme n'importe quelle valeur inconnue. La popup met alors le texte de cette réponse dans le champ. Quand rien n'est rempli, la popup dit pourquoi : aucune de ces données n'existe dans le profil ni dans les réponses types, ou la donnée trouvée est vide.
- **R28** Le bouton « J'ai postulé » enregistre en **une seule transaction** : l'entreprise (réutilisée si elle existe déjà, sinon créée), l'offre (titre, URL), la candidature (statut `applied`), une réponse par champ rempli et l'événement `applied`. Si une écriture échoue, plus rien n'est conservé.
- **R29** Démonstration de R28 : une candidature dont une des réponses enfreint une contrainte (par exemple la 12ᵉ réponse est vide) est refusée, et l'entreprise, l'offre et les 11 premières réponses n'existent pas en base. Procédure dans `docs/verifications.md`.
- **R30** Postuler deux fois à la même offre renvoie `409` et n'écrit rien. Un brouillon (R50) n'est pas une candidature postulée : la première fois que l'on postule, il est promu (R52) ; ensuite, `409`.
- **R50** Brouillon automatique. « Remplir » enregistre, en une seule transaction, une candidature au statut `draft` (entreprise réutilisée ou créée, offre réutilisée ou créée, réponses des champs remplis) par `PUT /applications/draft` (`{company, title, url, answers}`). Rejouer « Remplir », sur la même page ou sur les pages suivantes d'un formulaire, ne crée jamais de doublon : une entreprise, une offre et une candidature par (utilisateur, offre) ; chaque réponse est remplacée champ par champ (`field_key`) et les nouvelles s'ajoutent. Réponse `201` à la création, `200` ensuite, avec `{id, status}`. Si la candidature n'est plus un brouillon (déjà postulée…), rien n'est écrit et le statut actuel est renvoyé. Une réponse vide enfreint le `CHECK` : tout est annulé (`400`).
- **R51** Candidature en cours. L'extension mémorise par site (R39), pendant 2 heures, l'entreprise, le poste et l'URL de la candidature en cours : toutes les pages du formulaire s'y rattachent, même si leur URL diffère, et la popup l'affiche avec « J'ai postulé » dès son ouverture. Le bouton « Autre offre » l'oublie. Rien d'autre n'est mémorisé (jamais le texte de l'offre).
- **R31** La popup liste les 10 dernières candidatures avec leur statut. Changer un statut met à jour la candidature et ajoute un événement, dans une même transaction.

### Extension
- **R32** Firefox Manifest V3 ; `web-ext lint` ne renvoie aucune erreur.
- **R33** Interface en français.
- **R34** Icône personnalisée : renard stylisé + formulaire coché, en SVG avec PNG 48 et 96 px. Jamais l'icône par défaut. Validée à l'œil par Pierre-Antoine.

## Plus tard
- Sites carrières d'entreprises et autres ATS.
- Lettre de motivation par IA, brouillons de réponses aux questions ouvertes, traduction du CV, préparation d'entretien.
- Statistiques des candidatures (taux de réponse, délais).
- Version Chrome.
- Remplir le profil HelloWork (expériences, formations, compétences, langues) à partir des listes du CV.
- Ajout au portfolio.

## Hors périmètre
- LinkedIn (conditions d'utilisation).
- Indeed : iframe anti-bot et conditions d'utilisation qui limitent l'automatisation.
- Soumission automatique des formulaires.

## Ordre de réalisation proposé
1. Critères notés d'abord : R1–R13, R28–R30 (Docker, droits, sécurité, contraintes, transaction).
2. Profil et remplissage : R14–R15, R20–R27, R31–R34.
3. CV en dernier : R16–R19. Si le temps manque avant l'oral, ces règles passent en « Plus tard ».
