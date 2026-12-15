# CV adapté à l'offre (R35–R40)

## Idée
Sans IA : on compte combien de mots de l'offre se retrouvent dans chaque entrée du CV, puis on trie et on retire seulement ce qui est secondaire. L'utilisateur valide avant que le PDF existe.

## Le score (R36) : `api/src/cv/tailor.ts`
- `wordsOf` met le texte en minuscules, enlève les accents, ignore le « s » final (`projets` = `projet`), garde `c#` et `c++`, lit `Node.js` comme `node`, enlève les mots vides (« le », « the »…) et les mots présents dans toutes les offres (« poste », « équipe », « alternance »…).
- Score d'une entrée = nombre de mots **distincts** de l'offre qu'elle contient. Exemple : offre « Django, python, flask », entrée « API Django — Python, Python, Docker » : score 2 (`django`, `python`).
- `POST /cv/tailor` ne fait que lire : aucune écriture, le texte de l'offre n'est pas gardé.

## Ce que les vraies offres ont montré
Test sur de vraies offres publiques (Lever) : le premier `h1` est souvent le nom de l'entreprise (« Scaleway »), le poste est dans un `h2` ou dans le titre de la page (« Scaleway - Senior Frontend Developer »). L'extension envoie donc **tous les titres candidats** (3 `h1`, premier `h2`, `og:title`, titre de la page) et l'API (`pickTitle`) les découpe aux « - » et « | » puis garde le morceau qui contient le plus de mots de poste. « front-end » était aussi coupé en « front » et « end » : « end » donnait de fausses correspondances, d'où la lecture `frontend` (comme `backend` et `fullstack`).

## La sélection (R37)
Expériences, formations, langues et centres d'intérêt : toujours tous, dans l'ordre. Projets : les 3 meilleurs scores (égalité : ordre d'origine). Compétences : triées par score, aucune retirée. Titre : `cleanTitle` retire « H/F » et ce qui suit « - », « – » ou « | » : « Alternance Développeur Full Stack H/F - Paris » → « Alternance Développeur Full Stack ».

## La validation (R38) et la génération
La popup affiche la proposition (cases à cocher, mots trouvés, titre modifiable). `POST /cv/tailored` reçoit **les ids choisis, dans l'ordre**, relit ces entrées **dans la base** (jamais le contenu envoyé par l'extension) et génère le PDF avec le même modèle que R19. Un id d'un autre utilisateur → `404` (R8), et rien n'est généré. Code partagé : `api/src/cv/service.ts`.

## La mémoire par site (R39) : `extension/src/memory.ts`
Sur Lever, Greenhouse et beaucoup de sites carrière, l'offre et le formulaire sont deux pages différentes. La popup se vide quand on change de page, donc la dernière sélection validée est gardée dans `browser.storage.local`, par site (`siteKey` : `jobs.lever.co` et `apply.lever.co` sont le même site), 2 heures. On y garde seulement la sélection, le titre et l'URL de l'offre, jamais le texte. Sur la page du formulaire, « Joindre le CV adapté » régénère le PDF depuis la sélection (R38) et l'attache ; « J'ai postulé » enregistre alors le titre et l'URL de l'**offre** (et non ceux du formulaire), ce qui évite aussi les doublons de R30.

## La pièce jointe (R39)
`attachCv` (`extension/src/fill.ts`) peut remplacer un fichier que **nous** avons joint avant (`WeakSet attachedByUs`), jamais un fichier choisi par l'utilisateur. Le CV courant (R17) n'est pas modifié.

## Garder le CV envoyé (R40)
`POST /applications` accepte `cv: { entryIds, jobTitle }`. Le serveur régénère le PDF, puis, dans **la même transaction** que l'entreprise, l'offre, la candidature, les réponses et l'événement, insère une ligne de `application_cvs` (clé étrangère `ON DELETE CASCADE`, `CHECK` PDF et 5 Mo, une ligne par candidature). Si une écriture échoue, tout est annulé. `GET /applications/:id/cv` le rend à son propriétaire seulement.
