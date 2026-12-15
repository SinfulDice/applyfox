# CV : import, extraction, génération, pièce jointe (R16–R19, R24)

## Import (R17)
`PUT /cv` reçoit le PDF **brut** (`content-type: application/pdf`) : pas de multipart, donc pas de dépendance en plus. Fastify refuse au-delà de 5 Mo (`413`) avant de garder le corps (`api/src/routes/cv.ts`, `bodyLimit`), et le `CHECK cvs_size_ck` le redit en base. Une seule ligne par utilisateur (`cvs_user_uq`) : l'import fait un `INSERT … ON CONFLICT DO UPDATE`, qui remplace l'ancien CV.

## Extraction (R18, R18b)
1. `api/src/cv/pdftotext.ts` lance `pdftotext` (poppler) : le PDF entre par `stdin`, le texte sort par `stdout`. Pas de fichier temporaire, aucune donnée de l'utilisateur dans la ligne de commande. Un PDF illisible → `400` ; un scan sans texte → texte vide.
2. `api/src/cv/extract.ts` (fonction pure, sans entrée/sortie) cherche par règles : email, téléphone, liens LinkedIn/GitHub, nom (une des 8 premières lignes qui ressemble à un nom), puis les **sections** par leur titre (« Expérience », « Formation »…). Dans une section, chaque ligne avec une date en début ou fin de ligne ouvre une entrée ; le texte restant donne l'intitulé et la structure, les lignes suivantes la description.
3. Ordre du texte : `pdftotext -raw` (ordre dans lequel le PDF dessine le texte) garde séparées les colonnes d'un CV à barre latérale ; le mode par défaut les mélange (les compétences devenaient des « expériences »). Si `-raw` ne trouve ni expérience ni formation, l'API retente avec le mode par défaut. Formats de dates reconnus : `2022 – 2024`, `09/2022 - Présent`, `Depuis septembre 2026 (en cours)`, `2026, 3 mois`, remarque entre parenthèses après la date (gardée dans la description) ; lignes « Titre » puis « Type — Structure | période ». Noms en capitales : `PIERRE-ANTOINE SUT` devient `Pierre-Antoine` / `Sut`.
4. Piège rencontré : `pdftotext` ne rend pas les lignes vides. Les entrées sont donc aussi séparées par leurs lignes de date, et le premier bloc décide si le CV écrit « titre puis date » ou « date puis titre ».
5. Rien n'est enregistré : l'API renvoie des **propositions** ; la page d'options (`extension/src/cv-ui.ts`) les affiche modifiables et décochables. Seul « Enregistrer la sélection » écrit (`PUT /profile` puis `POST /entries/import`, une transaction pour les entrées). Si des entrées existent déjà, la case « Remplacer les expériences et formations existantes » (cochée) envoie `replace: true` : l'API supprime les entrées du même type puis insère les nouvelles, dans la même transaction (pas de doublons en réimportant). Par défaut on ne coche pas une valeur qui remplacerait une donnée déjà saisie.

## Expériences et formations (R16)
Une table `cv_entries` avec `kind` (`CHECK` : `experience` ou `education`) et `position`. L'ordre se change par `PUT /entries/order` (liste complète des ids, sinon `400`), en transaction.

## Génération (R19)
`api/src/cv/generate.ts` dessine un modèle fixe avec `pdfkit` (en-tête, expériences, formations). `GET /cv/generate` télécharge ; `POST /cv/generate` remplace le CV courant. Test de bout en bout : le PDF généré est relu par l'extraction et redonne le nom, les dates et les intitulés.

## Pièce jointe (R24)
`extension/src/fill.ts` (`findCvField`, `attachCv`) : on choisit le champ fichier dont le label, le `name`, l'`id` ou le texte de son conteneur parle de « CV » (jamais « lettre », « photo »…), sinon l'unique champ fichier ; un champ qui refuse le PDF ou qui contient déjà un fichier est ignoré. Le fichier est mis dans `input.files` via `DataTransfer`, puis les événements `input` et `change` préviennent la page. Le CV est téléchargé par la popup (qui a l'accès à l'API) et transmis au script de page en `ArrayBuffer`. Rien n'est cliqué ni envoyé (R26).
