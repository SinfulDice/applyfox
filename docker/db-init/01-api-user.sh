#!/bin/sh
# Runs once, on first creation of the data volume (docker-entrypoint-initdb.d).
# Creates api_user: DML on application tables only, no DDL (R4).
set -eu

psql -v ON_ERROR_STOP=1 -v pw="$API_DB_PASSWORD" -v owner="$POSTGRES_USER" -v db="$POSTGRES_DB" \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'EOSQL'
CREATE ROLE api_user LOGIN PASSWORD :'pw' NOSUPERUSER NOCREATEDB NOCREATEROLE;

REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO api_user;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO api_user;

-- Tables are created later by migrations (owner role): grant on future tables.
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO api_user;
EOSQL
