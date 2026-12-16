# Brouillon automatique et upsert (R50–R52)
**Problème** : un formulaire de candidature a souvent 2 ou 3 pages. « Remplir » est lancé sur chacune. Sans précaution, chaque page créerait sa propre candidature.

**Solution** : « Remplir » enregistre un brouillon (`applications.status = 'draft'`) et le rejoue sans jamais le dupliquer. Tout se joue dans la base, pas dans l'extension.
- `UNIQUE (user_id, job_offer_id)` sur `applications` : une seule candidature par offre. `UNIQUE (application_id, field_key)` sur `application_answers` : une seule réponse par champ.
- **Upsert** (`INSERT … ON CONFLICT … DO UPDATE`, `api/src/routes/applications.ts`, `saveAnswers`) : si le champ existe déjà, sa valeur est remplacée ; sinon la ligne est ajoutée. Les pages 1, 2 et 3 s'additionnent.
- `PUT /applications/draft` est **idempotent** : le rejouer ne change rien de plus. Réponse `201` la première fois, `200` ensuite.
- Une candidature déjà postulée n'est jamais touchée par un brouillon (le statut renvoyé suffit).

**« J'ai postulé » (R52)** : s'il existe un brouillon pour cette offre, `POST /applications` le promeut (`draft` → `applied`) dans la même transaction que le reste (titre et entreprise corrigés, réponses complétées, événement `applied`, CV adapté). Postuler une seconde fois donne `409` (R30). Une erreur au milieu annule tout, le brouillon reste tel qu'il était (`test_R52_a_failure_while_promoting_keeps_the_draft_as_it_was`).

**Côté extension (R51)** : quelle offre pour la page 2 ? L'URL change d'une page à l'autre. L'extension garde, par site et 2 heures, l'entreprise, le poste et l'URL de la candidature en cours (`extension/src/memory.ts`). Le bouton « Autre offre » la fait oublier.

Tests : `test_R50_…`, `test_R52_…` (`api/test/api.test.ts`) et `test_R51_…` (`extension/test/memory.test.ts`).
