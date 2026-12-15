#!/usr/bin/env bash
# R29 demo: the 12th answer is blank -> the API refuses and NOTHING is kept.
set -euo pipefail
API=${API:-http://127.0.0.1:3000}
EMAIL="demo-$(date +%s)@demo.local"; PW="password123"
json() { curl -s -X "$1" "$API$2" -H 'content-type: application/json' ${TOKEN:+-H "authorization: Bearer $TOKEN"} ${3:+-d "$3"} -w '\n%{http_code}'; }
q() { docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA' <<<"$1"; }

json POST /auth/register "{\"email\":\"$EMAIL\",\"password\":\"$PW\"}" >/dev/null
TOKEN=$(json POST /auth/login "{\"email\":\"$EMAIL\",\"password\":\"$PW\"}" | head -1 | sed 's/.*"token":"\([^"]*\)".*/\1/')
ANSWERS=$(for i in $(seq 1 11); do printf '{"fieldKey":"f%s","value":"v%s"},' $i $i; done)'{"fieldKey":"f12","value":"   "}'
echo "POST /applications with 12 answers, the 12th blank:"
json POST /applications "{\"company\":\"RollbackCorp\",\"title\":\"Dev\",\"url\":\"https://jobs.demo/$RANDOM\",\"answers\":[$ANSWERS]}" | tail -2
echo "Rows kept for this user (expected 0 everywhere):"
q "SELECT 'companies', count(*) FROM companies c JOIN users u ON u.id=c.user_id WHERE u.email='$EMAIL'
   UNION ALL SELECT 'job_offers', count(*) FROM job_offers o JOIN users u ON u.id=o.user_id WHERE u.email='$EMAIL'
   UNION ALL SELECT 'applications', count(*) FROM applications a JOIN users u ON u.id=a.user_id WHERE u.email='$EMAIL'
   UNION ALL SELECT 'application_answers', count(*) FROM application_answers w JOIN applications a ON a.id=w.application_id JOIN users u ON u.id=a.user_id WHERE u.email='$EMAIL'"
q "DELETE FROM users WHERE email='$EMAIL'" >/dev/null
