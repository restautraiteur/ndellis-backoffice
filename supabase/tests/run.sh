#!/bin/sh
# Rejoue toutes les migrations sur une base PostgreSQL locale jetable, puis les scénarios de test
# (commandes, abonnements, zones de livraison, sécurité). Rien n'est envoyé à Supabase.
# Prérequis : PostgreSQL 15+ installé (ex. brew install postgresql@17). Usage : sh supabase/tests/run.sh
set -e
cd "$(dirname "$0")/.."
PGBIN="${PGBIN:-$(ls -d /opt/homebrew/opt/postgresql@1[5-9]/bin 2>/dev/null | tail -1)}"
DIR="$(mktemp -d)"; PORT="${PORT:-54339}"
"$PGBIN/initdb" -D "$DIR/data" -U postgres --auth=trust -E UTF8 --locale=C >/dev/null
"$PGBIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k '' -c listen_addresses=127.0.0.1 -c timezone=UTC" -l "$DIR/log" start >/dev/null
trap '"$PGBIN/pg_ctl" -D "$DIR/data" stop -m immediate >/dev/null; rm -rf "$DIR"' EXIT
sleep 2
P="$PGBIN/psql -h 127.0.0.1 -p $PORT -U postgres -d postgres -q -v ON_ERROR_STOP=1"
$P -f tests/stub-supabase.sql
for f in migrations/*.sql; do $P -f "$f" >/dev/null 2>&1 || { echo "Migration en échec : $f"; $P -f "$f"; exit 1; }; done
$P -f tests/commandes-abonnements-livraison.sql
