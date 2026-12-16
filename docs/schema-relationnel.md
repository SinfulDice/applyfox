# Schéma relationnel

Livrable du sujet : le schéma de la base PostgreSQL (13 tables), généré depuis la base réelle (`information_schema` et `pg_constraint`) le 2026-12-16 après les migrations 0000 à 0004 (`api/drizzle/`). Explications et rôle de chaque table : [schema-de-la-base](explications/schema-de-la-base.md).

```mermaid
erDiagram
  users ||--o{ sessions : "user_id"
  users ||--o{ user_answers : "user_id"
  users ||--o{ cv_entries : "user_id"
  users ||--o| cvs : "user_id"
  users ||--o{ field_mappings : "user_id"
  users ||--o{ ai_usage : "user_id"
  users ||--o{ companies : "user_id"
  companies ||--o{ job_offers : "company_id"
  users ||--o{ job_offers : "user_id"
  job_offers ||--o{ applications : "job_offer_id"
  users ||--o{ applications : "user_id"
  applications ||--o{ application_answers : "application_id"
  applications ||--o{ application_events : "application_id"
  applications ||--o| application_cvs : "application_id"
  users {
    uuid id PK
    text email
    text password_hash
    text first_name
    text last_name
    text phone
    text city
    text job_title
    text linkedin_url
    text website_url
    text availability
    timestamptz created_at
    text summary
    bool ai_enabled
  }
  sessions {
    uuid id PK
    uuid user_id FK
    text token_hash UK
    timestamptz expires_at
    timestamptz created_at
  }
  user_answers {
    uuid id PK
    uuid user_id FK,UK
    text key UK
    text text
  }
  cv_entries {
    uuid id PK
    uuid user_id FK
    text kind
    int position
    text title
    text organization
    text start_date
    text end_date
    text description
    timestamptz created_at
  }
  cvs {
    uuid id PK
    uuid user_id FK,UK
    text filename
    text mime_type
    bytea data
    timestamptz created_at
  }
  field_mappings {
    uuid id PK
    uuid user_id FK,UK
    text domain UK
    text selector UK
    text profile_key
  }
  ai_usage {
    uuid id PK
    uuid user_id FK,UK
    date day UK
    int calls
  }
  companies {
    uuid id PK
    uuid user_id FK
    text name
    timestamptz created_at
  }
  job_offers {
    uuid id PK
    uuid user_id FK,UK
    uuid company_id FK
    text title
    text url UK
    timestamptz created_at
  }
  applications {
    uuid id PK
    uuid user_id FK,UK
    uuid job_offer_id FK,UK
    text status
    timestamptz created_at
    timestamptz updated_at
  }
  application_answers {
    uuid id PK
    uuid application_id FK,UK
    text field_key UK
    text value
  }
  application_events {
    uuid id PK
    uuid application_id FK
    text type
    text status
    timestamptz created_at
  }
  application_cvs {
    uuid id PK
    uuid application_id FK,UK
    text filename
    text mime_type
    bytea data
    timestamptz created_at
  }
```

`PK` clé primaire, `FK` clé étrangère, `UK` colonne d'une contrainte `UNIQUE`. `||--o{` : un parent, plusieurs enfants ; `||--o|` : au plus un enfant.

## Contraintes (noms à citer à l'oral)

| Table | Type | Nom | Colonnes / règle |
|---|---|---|---|
| users | clé primaire | `users_pkey` | id |
| users | check | `users_summary_len_ck` | `((length(summary) <= 1500))` |
| sessions | clé étrangère | `sessions_user_fk` | user_id → users, ON DELETE CASCADE |
| sessions | clé primaire | `sessions_pkey` | id |
| sessions | unique | `sessions_token_hash_uq` | token_hash |
| user_answers | clé étrangère | `user_answers_user_fk` | user_id → users, ON DELETE CASCADE |
| user_answers | clé primaire | `user_answers_pkey` | id |
| user_answers | unique | `user_answers_user_key_uq` | user_id,key |
| cv_entries | clé étrangère | `cv_entries_user_fk` | user_id → users, ON DELETE CASCADE |
| cv_entries | clé primaire | `cv_entries_pkey` | id |
| cv_entries | check | `cv_entries_kind_ck` | `((kind = ANY (ARRAY['experience'::text, 'education'::text, 'project'::text, 'skill'::text, 'language'::text, 'interest'::text])))` |
| cv_entries | check | `cv_entries_position_ck` | `(("position" >= 0))` |
| cv_entries | check | `cv_entries_title_not_blank_ck` | `((length(btrim(title)) > 0))` |
| cvs | clé étrangère | `cvs_user_fk` | user_id → users, ON DELETE CASCADE |
| cvs | clé primaire | `cvs_pkey` | id |
| cvs | unique | `cvs_user_uq` | user_id |
| cvs | check | `cvs_mime_type_ck` | `((mime_type = 'application/pdf'::text))` |
| cvs | check | `cvs_size_ck` | `((octet_length(data) <= 5242880))` |
| field_mappings | clé étrangère | `field_mappings_user_fk` | user_id → users, ON DELETE CASCADE |
| field_mappings | clé primaire | `field_mappings_pkey` | id |
| field_mappings | unique | `field_mappings_user_domain_selector_uq` | user_id,domain,selector |
| ai_usage | clé étrangère | `ai_usage_user_fk` | user_id → users, ON DELETE CASCADE |
| ai_usage | clé primaire | `ai_usage_pkey` | id |
| ai_usage | unique | `ai_usage_user_day_uq` | user_id,day |
| ai_usage | check | `ai_usage_calls_ck` | `((calls >= 0))` |
| companies | clé étrangère | `companies_user_fk` | user_id → users, ON DELETE CASCADE |
| companies | clé primaire | `companies_pkey` | id |
| job_offers | clé étrangère | `job_offers_company_fk` | company_id → companies, ON DELETE RESTRICT |
| job_offers | clé étrangère | `job_offers_user_fk` | user_id → users, ON DELETE CASCADE |
| job_offers | clé primaire | `job_offers_pkey` | id |
| job_offers | unique | `job_offers_user_url_uq` | user_id,url |
| applications | clé étrangère | `applications_job_offer_fk` | job_offer_id → job_offers, ON DELETE CASCADE |
| applications | clé étrangère | `applications_user_fk` | user_id → users, ON DELETE CASCADE |
| applications | clé primaire | `applications_pkey` | id |
| applications | unique | `applications_user_offer_uq` | user_id,job_offer_id |
| applications | check | `applications_status_ck` | `((status = ANY (ARRAY['draft'::text, 'applied'::text, 'interview'::text, 'offer'::text, 'rejected'::text, 'withdrawn'::text])))` |
| application_answers | clé étrangère | `application_answers_application_fk` | application_id → applications, ON DELETE CASCADE |
| application_answers | clé primaire | `application_answers_pkey` | id |
| application_answers | unique | `application_answers_application_key_uq` | application_id,field_key |
| application_answers | check | `application_answers_value_not_blank_ck` | `((length(btrim(value)) > 0))` |
| application_events | clé étrangère | `application_events_application_fk` | application_id → applications, ON DELETE CASCADE |
| application_events | clé primaire | `application_events_pkey` | id |
| application_events | check | `application_events_type_ck` | `((type = ANY (ARRAY['applied'::text, 'status_changed'::text])))` |
| application_cvs | clé étrangère | `application_cvs_application_fk` | application_id → applications, ON DELETE CASCADE |
| application_cvs | clé primaire | `application_cvs_pkey` | id |
| application_cvs | unique | `application_cvs_application_uq` | application_id |
| application_cvs | check | `application_cvs_mime_type_ck` | `((mime_type = 'application/pdf'::text))` |
| application_cvs | check | `application_cvs_size_ck` | `((octet_length(data) <= 5242880))` |
| companies | unique (sans casse) | `companies_user_name_lower_uq` | `btree (user_id, lower(name))` |
| users | unique (sans casse) | `users_email_lower_uq` | `btree (lower(email))` |
