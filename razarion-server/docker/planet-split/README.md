# Planet split: rollout on PROD

Done on PROD on 2026-12-28 (image 81ec7225d). The notes below include what went wrong on that day.

The concept is in `docs/game-design/planet-split.md`. After the rollout:

- **Planet 1** (id 119, PvE, L1 to L11) runs in pod `razarion-server` at `/`, with server game engine config 3.
- **Planet 2** (id 117, today's planet, PvP from L12) runs in pod `razarion-server-planet2` at `/planet2`, with config 4.

The whole order below was tested on 2026-12-27 on a fresh copy of the PROD dump of the same day: test container `dbsplit`, two local servers, and a headless run from a fresh guest through the L12 dialog onto the landing coast. Run it on one evening, with nobody online.

## 0. Before the evening

- The image with the planet split is built and pushed, as `deploy.ps1` does. Do not roll it out yet.
- Generate planet 1 from PROD's planet 117:
  ```
  mariadb -N -e "SELECT id, x, y FROM TERRAIN_OBJECT_POSITION WHERE planet = 117 AND x < 1280 AND y < 1280" > objects117.tsv
  node razarion-ai-content/scripts/planet1-cut.mjs --server https://www.razarion.com --objects objects117.tsv --out p1 --sql 119
  ```
  This gives `p1/planet1.sql` (1.8 MB). Look at `p1/planet1-preview.png`.

## 1. Stop and back up (nobody online)

```
kubectl scale deployment/razarion-server --replicas=0
```
- Take a MariaDB dump, then wait until the planet backup of 117 is written. The pod writes it on shutdown.
  Write the dump into the pod and copy it out. Streaming it through `kubectl exec ... > file` broke off after 1.7 MB on 2026-12-28:
  ```
  kubectl exec razarion-mariadb-0 -- sh -c 'mariadb-dump -uroot -p"$MARIADB_ROOT_PASSWORD" --single-transaction razarion | gzip > /tmp/before_split.sql.gz'
  kubectl cp razarion-mariadb-0:/tmp/before_split.sql.gz prod_before_planet_split.sql.gz   # then gzip -t, and the last line says "Dump completed"
  ```
- Count the L1 to L11 players with a base on 117. Their bases are left out of the restore in step 3 (ServerGameEngineControl.dropBasesOf), and they start again on planet 1 at their level:
  ```
  SELECT COUNT(*) FROM RAZARION_USER u JOIN LEVEL l ON l.id = u.level_id WHERE l.number < 12;
  ```

## 2. Database

```
mariadb razarion -e "ALTER TABLE PLANET ADD COLUMN IF NOT EXISTS pvp bit(1) NOT NULL DEFAULT b'0'"   # planet1.sql writes pvp
mariadb razarion < p1/planet1.sql                                   # planet 119 with objects, height map, minimap
mariadb razarion < razarion-server/docker/planet-split/2-planet-split.sql
```
`2-planet-split.sql` checks every id first and refuses to run twice. It makes these changes:
- 117 becomes "Planet 2" with pvp on;
- config 3 moves to planet 119;
- config 4 is new, on 117;
- quests from L12, start regions 134 and 135, copies of the resource and box regions, and the 13 bots of L13 and up go to config 4;
- L12 players land in a copy of "Phase 2 region 1" until step 5.

## 3. Both pods

```
k8s/scripts/deploy.ps1
```
Do not use `-WhenEmpty` here: the server is off, so the presence check gets no answer and waits until it gives up.
This applies the manifests:
- `razarion-server-planet2.yaml`: Service, BackendConfig with a `/planet2` health check, and PDB;
- the ingress rule `/planet2/*`;
- both deployments from the template.

Google needs 2 to 3 minutes for the new `/planet2/*` rule. Until then `/planet2/actuator/health/liveness` answers 404, and steps 4 and 5 must wait.

Check:
- the logs show `Starting planet 119 'Planet 1', pvp=false` and `Starting planet 117 'Planet 2', pvp=true`;
- on planet 2, `bases of players of another planet not restored` shows the count from step 1.

## 4. Uplink and Spire camps for planet 2

```
RAZARION_BASE_URL=https://www.razarion.com node razarion-server/docker/planet-split/copy-bots.mjs   # admin from RAZARION_ADMIN_USER/_PASSWORD, as deploy.ps1
mariadb razarion < razarion-server/docker/planet-split/4-after-bots.sql                            # quest 492 counts the copies: 2 rows
```

## 5. Landing coast on 117

The noob island is empty after step 3.

```
mariadb -N -e "SELECT id, x, y FROM TERRAIN_OBJECT_POSITION WHERE planet = 117 AND x < 1280 AND y < 480" > objects.tsv   # into the pod's /tmp, then kubectl cp, as the dump; compare the line count with COUNT(*)
node razarion-ai-content/scripts/planet2-south.mjs --server https://www.razarion.com/planet2 --planet 117 --config 4 --level 281 --objects objects.tsv --out p2
```
Then:
1. Upload `p2/planet2-heightmap.gz` and `p2/planet2-minimap.jpg` (as a data URL) to planet 117. Use `/planet2/rest/editor/planeteditor/updateCompressedHeightMap/117` and `.../updateMiniMapImage/117`.
2. Run `mariadb razarion < p2/planet2-south.sql`. It replaces the L12 start region and removes the "Phase 1 cell" resource regions and the objects on pads, bridges and new water.
3. Restart both pods:
   ```
   kubectl rollout restart deployment/razarion-server-planet2 deployment/razarion-server
   ```
4. Invalidate the CDN cache for `/*`. The height map of 117 has changed.

## 6. Smoke test

Use a fresh browser profile:
1. Start on planet 1. The HUD shows "Planet 1".
2. As admin, set the guest to L12 (`set-level-reset-quests/{userId}/281`).
3. The dialog appears. Take off.
4. Check that you are on planet 2, on the landing coast, the HUD shows "Planet 2 PVP" and the welcome note appears.
5. Check that chat written on one planet shows on the other within a few seconds.

## Switching PvP off without a deploy

```
UPDATE PLANET SET pvp = b'0' WHERE id = 117;
```
Then run `restart_planet_warm` with planet 2. Engine start logs `pvp=false`.

## Rollback

1. Scale both deployments to 0.
2. Restore the dump from step 1.
3. Run `kubectl delete -f k8s/razarion-server-planet2.yaml` and remove the `/planet2/*` rules from the ingress. This is the only `kubectl delete` here: someone has to run it by hand.
4. Deploy the previous image with the previous template.

## What stays on planet 1 only (first version)

- **The recorder** watches the game connection and the history feed of planet 1: the funnel L1 to L11. Planet 2 is measured by `pvp_report`, which reads the shared game history.
- **The director** films planet 1.
- **The editor tools** work through either server, because the database is shared. Restarts go to the server of the planet (`restart_bots`, `reload_static` and `restart_planet_warm` take `planet`).
