#!/bin/bash
# The switch of planet 1 to the round island, in one go (README.md). Runs with nobody online, right before the
# rollout: deploy.ps1 -WhenEmpty -BeforeRollout <this>. The old server stays up for the config over REST.
#   switch.sh <folder with planet1-island.sql and planet1-island-switch.sql> [docker container of a rehearsal DB]
# PROD: RAZARION_ADMIN_USER / RAZARION_ADMIN_PASSWORD. Rehearsal: RAZARION_BASE_URL, RAZARION_ADMIN, RAZARION_PASSWORD.
set -eo pipefail
export MSYS_NO_PATHCONV=1
HERE=$(cd "$(dirname "$0")" && pwd)
SQL_DIR=${1:-$ISLAND_SQL_DIR}
if [ -n "$2" ]; then
  DB_CONTAINER=$2; in_db() { docker exec -i "$DB_CONTAINER" sh -c "$1"; }
else
  in_db() { kubectl exec -i razarion-mariadb-0 -- sh -c "$1"; }
  export RAZARION_BASE_URL=https://www.razarion.com RAZARION_ADMIN=$RAZARION_ADMIN_USER RAZARION_PASSWORD=$RAZARION_ADMIN_PASSWORD
fi
ROOT='-uroot -p"$MARIADB_ROOT_PASSWORD$MYSQL_ROOT_PASSWORD" razarion'
step() { echo "$(date +%T) $1"; }

[ "$(in_db "mariadb $ROOT -N -e 'SELECT COUNT(*) FROM PLANET WHERE id = 120'" | tr -d '\r')" = 0 ] || { echo "planet 120 is there already"; exit 1; }
curl -sf -o /dev/null -X POST -H 'Content-Length: 0' -u "$RAZARION_ADMIN:$RAZARION_PASSWORD" "$RAZARION_BASE_URL/rest/user/auth" || { echo "admin login failed, nothing changed"; exit 1; }
for f in "$SQL_DIR/planet1-island.sql" "$SQL_DIR/planet1-island-switch.sql" "$HERE/3-migrate-players.sql"; do
  n=$(basename "$f"); in_db "cat > /tmp/$n" < "$f"
  [ "$(md5sum < "$f" | cut -d' ' -f1)" = "$(in_db "md5sum < /tmp/$n" | cut -d' ' -f1)" ] || { echo "$n arrived broken"; exit 1; }
done
step "files copied"
in_db "mariadb-dump $ROOT --single-transaction | gzip > /tmp/before_island.sql.gz && gzip -dc /tmp/before_island.sql.gz | tail -1 | grep 'Dump completed' && ls -l /tmp/before_island.sql.gz"
step "backup in the pod: /tmp/before_island.sql.gz"
in_db "mariadb $ROOT < /tmp/planet1-island.sql";        step "planet 120"
in_db "mariadb $ROOT < /tmp/planet1-island-switch.sql"; step "config 3 on planet 120"
node "$(cygpath -m "$HERE/../../../razarion-ai-content/scripts/planet1-island-config.mjs" 2>/dev/null || echo "$HERE/../../../razarion-ai-content/scripts/planet1-island-config.mjs")" --apply; step "bots, quests, regions"
in_db "mariadb $ROOT -t < /tmp/3-migrate-players.sql";  step "players"
