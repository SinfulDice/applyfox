# Contraintes et clés étrangères (R10, R11)
**Idée** : la base refuse elle-même les données incohérentes, même si l'API a un bug.
- `UNIQUE` / index unique : `users_email_lower_uq` (index sur `lower(email)` → casse ignorée).
- `CHECK` : liste fermée de statuts (`applications_status_ck`), taille et type du CV, réponse non vide.
- `FOREIGN KEY` : `ON DELETE CASCADE` (supprimer l'utilisateur supprime tout ce qui lui appartient) ; `RESTRICT` pour `job_offers.company_id` (une entreprise avec des offres ne se supprime pas).
**Ici** : tout dans `api/src/db/schema.ts` (noms de contraintes explicites pour lire les erreurs) ; SQL généré dans `api/drizzle/0000_*.sql`.
**Lire une erreur** : code SQLSTATE `23505` unique, `23514` check, `23503` clé étrangère, `42501` droits ; le champ `constraint` donne le nom. Tests : `api/test/db/constraints.test.ts`. Procédure manuelle : `docs/verifications.md`.
