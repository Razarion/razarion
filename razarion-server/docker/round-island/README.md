# Round island: rollout on PROD

Planet 1 (PvE, L1 to L11) becomes one round island: planet 120 takes the place of planet 119. Planet 2 stays as it is.
Rehearsed on 2026-12-29 on a copy of the PROD dump of the same day.

What players notice: bases on planet 1 are gone, everybody below L12 starts a new base on the island. Level and
crystals stay. L6 to L11 start their level again, because the quests changed levels (`3-migrate-players.sql`).

## Order

1. Generate the planet from PROD's 119:
   `node razarion-ai-content/scripts/planet1-island.mjs --out <dir> --planet 120 --source 119`
2. `k8s/templates/razarion-server-deployment.yaml`: `RAZARION_PLANET_PATHS` is `120:,117:/planet2`. Commit.
3. With `ISLAND_SQL_DIR=<dir>` and the admin in `RAZARION_ADMIN_USER` / `RAZARION_ADMIN_PASSWORD`:
   `k8s/scripts/deploy.ps1 -WhenEmpty -BeforeRollout razarion-server/docker/round-island/switch.sh`
   It builds, waits until nobody is online, then `switch.sh` backs up the database in the pod and switches (seconds),
   and the rollout follows at once. The last lines of the switch show four numbers: the first three must be 0.
4. Copy `/tmp/before_island.sql.gz` out of the pod, in checked parts (`kubectl cp` broke off on 2026-12-29).
5. Check: `Starting planet 120`, a new player, a player of L6 to L11, the way to planet 2 at L12.

The start regions 121 and 122 are rewritten to the island by `planet1-island-config.mjs`, with the owner's consent for
this rollout.

## Way back

Scale both deployments to 0, restore the dump, deploy the previous commit. What players did since the switch is lost.
Planet 119 and its backup of the bases stay in the database, nothing deletes them.
