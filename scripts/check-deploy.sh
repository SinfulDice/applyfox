#!/usr/bin/env bash
# Replayable checks for R1, R2, R5. Run from anywhere: ./scripts/check-deploy.sh
set -uo pipefail
cd "$(dirname "$0")/.."
fail=0
run() { if "$1"; then echo "PASS $1"; else echo "FAIL $1"; fail=1; fi; }
psql_owner() { docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA -v ON_ERROR_STOP=1' ; }

test_R1_compose_up_starts_db_and_runs_migrations() {
  docker compose up -d --build >/dev/null 2>&1 || return 1
  for _ in $(seq 1 60); do
    [ "$(docker compose ps -a --format '{{.Service}} {{.State}} {{.ExitCode}}' | grep -c -E '^(db running 0|migrate exited 0)$')" = 2 ] && break
    sleep 1
  done
  [ "$(echo "SELECT count(*) FROM pg_tables WHERE schemaname='public'" | psql_owner)" -ge 10 ] || return 1
  for _ in $(seq 1 30); do curl -fsS http://127.0.0.1:3000/health >/dev/null 2>&1 && return 0; sleep 1; done
  return 1
}

test_R2_data_survives_db_container_removal() {
  echo "INSERT INTO users(email,password_hash) VALUES ('r2@check.local','x') ON CONFLICT DO NOTHING" | psql_owner >/dev/null || return 1
  docker compose rm -sf db >/dev/null 2>&1 || return 1
  docker compose up -d >/dev/null 2>&1 || return 1
  for _ in $(seq 1 60); do echo "SELECT 1" | psql_owner >/dev/null 2>&1 && break; sleep 1; done
  for _ in $(seq 1 30); do curl -fsS http://127.0.0.1:3000/health >/dev/null 2>&1 && break; sleep 1; done
  [ "$(echo "SELECT count(*) FROM users WHERE email='r2@check.local'" | psql_owner)" = 1 ] || return 1
  echo "DELETE FROM users WHERE email='r2@check.local'" | psql_owner >/dev/null
}

test_R5_secrets_are_not_in_the_repo() {
  git check-ignore -q .env || return 1
  [ -z "$(git ls-files .env)" ] || return 1
  git ls-files --error-unmatch .env.example >/dev/null 2>&1 || return 1
  # compose.yaml must reference variables only, never a literal password
  ! grep -E 'PASSWORD[A-Z_]*:[[:space:]]+[^$[:space:]]' compose.yaml
}

run test_R1_compose_up_starts_db_and_runs_migrations
run test_R2_data_survives_db_container_removal
run test_R5_secrets_are_not_in_the_repo
exit $fail
