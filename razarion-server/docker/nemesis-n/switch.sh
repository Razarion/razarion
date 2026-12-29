#!/bin/bash
# Nemesis as an "n" on PROD, in one go (README.md): deploy.ps1 -WhenEmpty -BeforeRollout <this>.
# Stops the planet 2 server (it would write its players back over the change), backs up, runs both scripts and checks
# what they report. The rollout afterwards starts planet 2 again; if anything fails here, this script starts it.
#   switch.sh [docker container and database of a rehearsal]
set -eo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")"
DB=${2:-razarion}
if [ -n "$1" ]; then
  CONTAINER=$1; run() { docker exec -i "$CONTAINER" sh -c "$1"; }
else
  run() { kubectl exec -i razarion-mariadb-0 -- sh -c "$1"; }
  trap 'code=$?; if [ $code -ne 0 ]; then echo "FAILED - starting the old planet 2 server again"; kubectl scale deployment/razarion-server-planet2 --replicas=1; fi' EXIT
fi
CLIENT='-uroot -p"$MARIADB_ROOT_PASSWORD$MYSQL_ROOT_PASSWORD" '$DB
step() { echo "$(date +%T) $1"; }

for f in 1-quests.sql 2-players.sql; do
  run "cat > /tmp/$f" < $f
  [ "$(md5sum < $f | cut -d' ' -f1)" = "$(run "md5sum < /tmp/$f" < /dev/null | cut -d' ' -f1)" ] || { echo "$f arrived broken"; exit 1; }
done
step "files copied"
if [ -z "$1" ]; then
  kubectl scale deployment/razarion-server-planet2 --replicas=0
  kubectl wait --for=delete pod -l app=razarion-server-planet2 --timeout=120s
  step "planet 2 server stopped"
fi
run "mariadb-dump $CLIENT --single-transaction | gzip > /tmp/before_nemesis_n.sql.gz && gzip -dc /tmp/before_nemesis_n.sql.gz | tail -1 | grep 'Dump completed' && ls -l /tmp/before_nemesis_n.sql.gz" < /dev/null
step "backup in the pod: /tmp/before_nemesis_n.sql.gz"
q=$(run "mariadb -N $CLIENT < /tmp/1-quests.sql" < /dev/null | tail -1 | tr -d '\r' | tr '\t' ' ')
step "quests: $q"
[ "$q" = "45 0 0" ] || { echo "expected 45 0 0"; exit 1; }
p=$(run "mariadb -N $CLIENT < /tmp/2-players.sql" < /dev/null | tail -1 | tr -d '\r' | tr '\t' ' ')
step "players: $p"
case "$p" in "0 0 "*) ;; *) echo "expected 0 0 <players>"; exit 1;; esac
