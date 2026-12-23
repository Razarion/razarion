-- Phase 2: a box region of its own between the bases and the L10/L11 camps, so that the box quests
-- (Q413 in L11, Q424 in L13) find a box nearby.
--
-- Playtest 2026-12-23 (Comet-46): "Kiste war sehr weit weg". PROD since 2026-12-16: Q413 box picked
-- at a median of 311 m from the player's factory, 524 m for the 90th percentile. The only region box
-- source was "Phase 2 region 1": the whole region (1260 x 850 m), 3 boxes every 600 s that live
-- 300 s - half of the time not a single region box lay anywhere.
--
-- Not a box drop from the Uplink or the Spire: players would hunt the camps for boxes (user 2026-12-23).
--
-- Here: x 300-950 / y 400-600, over the middle of the island where new players have started since
-- 2026-12-23 (noob-spawn-middle-first.sql) and their phase-2 bases follow; it covers the middle of
-- the L10 Spire band (y 410-480) and the L11 Uplink band (y 480-570). Same box type as region 1
-- (1 crystal, ttl 300 s); 3 boxes every 300 s, so three lie there at all times, ~100 m apart.
-- "Phase 2 region 1" stays as it is.
--
-- Idempotent (by internalName). Takes effect on the next warm restart.
--
-- Rollback:
--   SET @r = (SELECT region_id FROM SERVER_BOX_REGION_CONFIG WHERE internalName = 'Phase 2 L11 boxes');
--   DELETE FROM SERVER_BOX_REGION_CONFIG WHERE internalName = 'Phase 2 L11 boxes';
--   DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = @r; DELETE FROM PLACE_CONFIG WHERE id = @r;

START TRANSACTION;

SET @exists = (SELECT COUNT(*) FROM SERVER_BOX_REGION_CONFIG WHERE internalName = 'Phase 2 L11 boxes');

INSERT INTO PLACE_CONFIG (x, y, radius, internalName)
SELECT NULL, NULL, NULL, 'Phase 2 L11 boxes' FROM DUAL WHERE @exists = 0;
SET @place = IF(@exists = 0, LAST_INSERT_ID(), NULL);

INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
SELECT @place, p.x, p.y, p.o FROM (
  SELECT 300 x, 400 y, 0 o UNION ALL SELECT 950, 400, 1 UNION ALL SELECT 950, 600, 2 UNION ALL SELECT 300, 600, 3
) p WHERE @place IS NOT NULL;

INSERT INTO SERVER_BOX_REGION_CONFIG (count, internalName, maxInterval, minDistanceToItems, minInterval,
                                      boxItemTypeId_id, region_id, serverGameEngineId)
SELECT 3, 'Phase 2 L11 boxes', 300, 1, 300, t.id, @place, 3
FROM BOX_ITEM_TYPE t WHERE t.internalName = 'Phase 2 region 1' AND @place IS NOT NULL;

-- Check: one region, 4 corners, box type 'Phase 2 region 1', 3 every 300 s.
SELECT b.id, b.internalName, b.count, b.minInterval, b.maxInterval, t.internalName box, t.ttl,
       (SELECT GROUP_CONCAT(CONCAT(x, '/', y) ORDER BY orderColumn) FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = b.region_id) polygon
FROM SERVER_BOX_REGION_CONFIG b JOIN BOX_ITEM_TYPE t ON t.id = b.boxItemTypeId_id
WHERE b.internalName = 'Phase 2 L11 boxes';

COMMIT;
