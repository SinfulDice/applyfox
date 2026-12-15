# Vérifications rejouables

Chaque contrainte est testée automatiquement (`cd api && npm test`, noms `test_R10_…`) et peut être enfreinte à la main :

```bash
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

## R11 — enfreindre chaque contrainte de R10
Prérequis : un utilisateur, une entreprise, une offre et une candidature existent (le test automatique les crée). Erreurs relevées sur la base réelle (PostgreSQL 17).

| Règle | Requête qui enfreint | Erreur | Contrainte |
|---|---|---|---|
| Email unique, sans casse | `INSERT INTO users(email,password_hash) VALUES ('verif@test.local','x');` alors que `Verif@Test.local` existe | `23505 duplicate key value violates unique constraint` | `users_email_lower_uq` |
| Statut fermé | `UPDATE applications SET status='hired';` | `23514 violates check constraint` | `applications_status_ck` |
| Type d'événement fermé | `INSERT INTO application_events(application_id,type) VALUES (<id>,'bogus');` | `23514` | `application_events_type_ck` |
| 1 correspondance par (user, domaine, sélecteur) | deux fois `INSERT INTO field_mappings(user_id,domain,selector,profile_key) VALUES (<u>,'a.com','#x','city');` | `23505` | `field_mappings_user_domain_selector_uq` |
| 1 candidature par (user, offre) | deuxième `INSERT INTO applications(user_id,job_offer_id) VALUES (<u>,<offre>);` | `23505` | `applications_user_offer_uq` |
| CV : PDF seulement | `INSERT INTO cvs(user_id,filename,mime_type,data) VALUES (<u>,'a.png','image/png','\x00');` | `23514` | `cvs_mime_type_ck` |
| CV : ≤ 5 Mo | même requête avec `application/pdf` et `decode(repeat('00',5242881),'hex')` | `23514` | `cvs_size_ck` |
| Clé étrangère | `INSERT INTO companies(user_id,name) VALUES (gen_random_uuid(),'Ghost');` | `23503 violates foreign key constraint` | `companies_user_fk` |
| `ON DELETE RESTRICT` | `DELETE FROM companies WHERE id=<entreprise avec offre>;` | `23503 … is still referenced from table "job_offers"` | `job_offers_company_fk` |
| Réponse vide (sert R29) | `INSERT INTO application_answers(application_id,field_key,value) VALUES (<a>,'k','  ');` | `23514` | `application_answers_value_not_blank_ck` |
| `ON DELETE CASCADE` | `DELETE FROM users WHERE id=<u>;` → ses entreprises, offres, candidatures, réponses, événements, sessions disparaissent | succès | `*_user_fk`, `application_*_fk` |

Les autres unicités (`companies_user_name_lower_uq`, `job_offers_user_url_uq`, `cvs_user_uq`, `user_answers_user_key_uq`, `application_answers_application_key_uq`) sont couvertes par les mêmes tests.

Point d'attention : supprimer un utilisateur supprime à la fois ses entreprises et ses offres alors que l'FK offre→entreprise est `RESTRICT`. Ça passe aujourd'hui (ordre de déclenchement des FK de PostgreSQL) ; le test `test_R10_delete_user_deletes_all_their_data` garde ce comportement.

## R4 — droits d'`api_user`
`cd api && npm test` : `test_R4_*` (INSERT/SELECT/UPDATE/DELETE passent ; `DROP TABLE`, `CREATE TABLE`, `TRUNCATE`, `ALTER TABLE` → `42501 permission denied`). À la main :
```bash
docker compose exec db sh -c 'PGPASSWORD="$API_DB_PASSWORD" psql -U api_user -d "$POSTGRES_DB" -c "DROP TABLE users"'
# ERROR:  must be owner of table users
```

## R1, R2, R5 — déploiement
`./scripts/check-deploy.sh` : lance la pile, vérifie les migrations, supprime puis recrée le conteneur `db` en retrouvant la donnée, vérifie que `.env` n'est pas suivi.
