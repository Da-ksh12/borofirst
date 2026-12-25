#!/usr/bin/env bash
# Rebuild a throw-away local database from every migration, in order.
#   database/dev-apply.sh <dbname>            -> drop/create and apply ALL migrations
#   database/dev-apply.sh <dbname> <from_nnnn> -> apply only migrations >= from_nnnn to an existing db
set -u
DB="${1:-bf_dev}"; FROM="${2:-}"
export PGPASSWORD=borofirst
P=/f/tooling/pg/x/pgsql/bin/psql.exe
H="-h 127.0.0.1 -p 55432 -U postgres"
cd "$(dirname "$0")/migrations"
if [ -z "$FROM" ]; then
  $P $H -q -c "drop database if exists $DB;" -c "create database $DB;" >/dev/null 2>&1
fi
fail=0
for f in $(ls *.sql | sort); do
  n="${f%%_*}"
  if [ -n "$FROM" ] && [ "$n" \< "$FROM" ]; then continue; fi
  out=$($P $H -d "$DB" -v ON_ERROR_STOP=1 -q -f "$f" 2>&1)
  if [ $? -ne 0 ]; then
    fail=$((fail+1)); echo "FAIL $f"; echo "$out" | grep -E "ERROR|LINE|DETAIL|HINT" | head -6
  fi
done
echo "done, failures=$fail"
