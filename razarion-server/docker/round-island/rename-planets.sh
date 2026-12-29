#!/bin/bash
# The names players see: deploy.ps1 -WhenEmpty -BeforeRollout <this>. The servers read them at the start.
set -e
MSYS_NO_PATHCONV=1 kubectl exec razarion-mariadb-0 -- sh -c 'mariadb -t -uroot -p"$MARIADB_ROOT_PASSWORD" razarion -e "
UPDATE PLANET SET internalName = \"Genesis\" WHERE id = 120;
UPDATE PLANET SET internalName = \"Nemesis\" WHERE id = 117;
SELECT id, internalName FROM PLANET;"'
