# Transactions (R28–R31)
**Idée** : plusieurs écritures qui doivent réussir **toutes ensemble ou pas du tout** (atomicité). « J'ai postulé » écrit entreprise, offre, candidature, réponses, événement : sans transaction, une panne à la 12ᵉ réponse laisserait une candidature à moitié enregistrée.
**Ici** : `db.transaction(async (tx) => { … })` dans `api/src/routes/applications.ts` (POST `/applications`). Toutes les requêtes utilisent `tx`, pas `db`. Si une promesse lève une erreur, Drizzle envoie `ROLLBACK`, sinon `COMMIT`.
**Doublon (R30)** : la contrainte `applications_user_offer_uq` lève `23505` → le gestionnaire d'erreurs de `api/src/app.ts` répond `409` ; l'entreprise créée juste avant est annulée aussi.
**Changement de statut (R31)** : `UPDATE applications` + `INSERT application_events` dans une même transaction (PATCH `/applications/:id/status`).
**Démo** : `scripts/demo-transaction.sh`. **Test** : `test_R29_…` dans `api/test/api.test.ts`.
**Piège** : Drizzle enrobe l'erreur PostgreSQL ; le code SQLSTATE est dans `err.cause.code`.
