#!/bin/bash
# deploy.ps1 -WhenEmpty -BeforeRollout <this>: see remove-region-cleared.sql. Stops the rollout while a row still names the trigger.
set -e
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1
kubectl exec -i razarion-mariadb-0 -- sh -c 'mariadb -N -uroot -p"$MARIADB_ROOT_PASSWORD" razarion' < remove-region-cleared.sql | tail -1 | tr -d '\r' | {
  read -r left
  echo "rows still naming REGION_CLEARED: $left"
  [ "$left" = 0 ]
}
