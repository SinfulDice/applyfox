# Schéma de la base (13 tables)
Ce que c'est : les tables PostgreSQL créées par les migrations `api/drizzle/0000` à `0004`. Le schéma Drizzle est dans `api/src/db/`. Tout part de `users` : chaque autre table y est reliée, directement ou non.

## Diagramme
```mermaid
erDiagram
  users ||--o{ sessions : "se connecte"
  users ||--o{ user_answers : "réponses types"
  users ||--o{ cv_entries : "lignes du CV"
  users ||--o| cvs : "PDF du CV (1 max)"
  users ||--o{ field_mappings : "sélecteur -> clé du profil"
  users ||--o{ ai_usage : "appels IA par jour"
  users ||--o{ companies : possède
  users ||--o{ job_offers : possède
  users ||--o{ applications : possède
  companies ||--o{ job_offers : "publie (restrict)"
  job_offers ||--o{ applications : "visée par"
  applications ||--o{ application_answers : "valeurs envoyées"
  applications ||--o{ application_events : "historique"
  applications ||--o| application_cvs : "CV généré (1 max)"
```
Légende : `||--o{` = un parent, plusieurs enfants ; `||--o|` = au plus un enfant.

## Rôle des tables
| Groupe | Table | Contenu |
|---|---|---|
| Profil | `users` | identité, contact, poste, liens, `summary` (≤ 1500 car.), `ai_enabled` (consentement IA, `false` par défaut) |
| | `sessions` | empreinte SHA-256 du jeton + expiration (voir `api-securite.md`) |
| | `user_answers` | réponses réutilisables, une par clé et par utilisateur |
| | `cv_entries` | expérience, formation, projet, compétence, langue, centre d'intérêt ; `position` donne l'ordre |
| | `cvs` | PDF importé (`bytea`, ≤ 5 Mo, MIME `application/pdf`), un par utilisateur |
| Suivi | `companies` | nom unique par utilisateur, sans tenir compte de la casse |
| | `job_offers` | titre + URL (unique par utilisateur), liée à une entreprise |
| | `applications` | une par (utilisateur, offre) ; statut `draft`, `applied`, `interview`, `offer`, `rejected`, `withdrawn` |
| | `application_events` | historique : type `applied` ou `status_changed` + date |
| | `application_answers` | valeur envoyée pour chaque `field_key` d'une candidature, non vide |
| | `application_cvs` | PDF généré pour une candidature précise (même limites que `cvs`) |
| Apprentissage | `field_mappings` | (utilisateur, domaine, sélecteur CSS) -> `profile_key` : l'extension retient comment remplir un site |
| IA | `ai_usage` | compteur `calls` par (utilisateur, jour) pour la limite quotidienne |

## Les règles que la base applique elle-même
- **Clés étrangères en `cascade`** : supprimer un utilisateur supprime tout ce qui lui appartient. Exception : `job_offers.company_id` est en `restrict`, donc une entreprise qui a encore des offres ne peut pas être supprimée.
- **`UNIQUE`** : un CV par utilisateur, une candidature par offre, un compteur IA par jour, un jeton de session unique.
- **`CHECK`** : statuts et types autorisés, valeurs non vides, taille et type MIME des PDF, `calls >= 0`.
- **Index sur `lower(...)`** : `users.email` et `companies.name` sont uniques sans tenir compte de la casse.
- **Rôle `api_user`** (`docker/db-init/01-api-user.sh`) : `SELECT/INSERT/UPDATE/DELETE` seulement, pas de DDL (R4). Voir `roles-postgresql.md`.

## Exemple : ce qui se passe quand on supprime un utilisateur
```sql
DELETE FROM users WHERE id = '...';
```
La suppression se propage : `sessions`, `cvs`, `cv_entries`, `user_answers`, `field_mappings`, `ai_usage`, `companies`, `job_offers`, `applications`, puis `application_answers`, `application_events` et `application_cvs`. Il ne reste aucune ligne orpheline. Le `restrict` de `job_offers.company_id` ne bloque pas ce cas : l'entreprise et ses offres appartiennent au même utilisateur et partent ensemble.

## Pour aller plus loin
- `contraintes-et-cles-etrangeres.md` : `CHECK`, `UNIQUE`, `cascade` / `restrict` en détail.
- `migrations-drizzle.md` : comment le schéma évolue sans DDL pour l'API.
- `transactions.md` : l'enregistrement d'une candidature écrit dans 5 tables d'un seul bloc.
