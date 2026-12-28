-- Planet split on PROD (docs/game-design/planet-split.md), step 2 of README.md: with no server running.
-- Planet 1 (119, PvE, L1-L11) must exist already (1-planet1.sql). Planet 117 becomes planet 2 (PvP, L12+).
-- Server game engine config 3 (all of today's content) goes with planet 1; config 4 is new, for planet 2.
-- Ids as on PROD on 2026-12-27; every one is checked first, and nothing changes if one does not fit.
-- Rollback: restore the dump taken in step 1.

-- The column comes with the new image (Hibernate); here too, so the order does not matter. DDL, outside the transaction.
ALTER TABLE PLANET ADD COLUMN IF NOT EXISTS pvp bit(1) NOT NULL DEFAULT b'0';

DELIMITER //
CREATE OR REPLACE PROCEDURE planet_split_check()
BEGIN
  IF (SELECT COUNT(*) FROM PLANET WHERE id = 119) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'planet 119 missing: run 1-planet1.sql first'; END IF;
  IF (SELECT COUNT(*) FROM SERVER_GAME_ENGINE_CONFIG WHERE id = 3 AND planetEntity_id = 117) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'config 3 is not on planet 117 (already split?)'; END IF;
  IF (SELECT COUNT(*) FROM SERVER_GAME_ENGINE_CONFIG WHERE id = 4) <> 0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'config 4 exists already'; END IF;
  IF (SELECT COUNT(*) FROM GAME_UI_CONTEXT WHERE id = 91 AND planetEntity_id = 117) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'game ui context 91 not on 117'; END IF;
  IF (SELECT number FROM LEVEL WHERE id = 281) <> 12 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'level 281 is not L12'; END IF;
  IF (SELECT COUNT(*) FROM SERVER_START_REGION_CONFIG WHERE id IN (122, 134, 135) AND serverGameEngineId = 3) <> 3 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'start regions 122/134/135 not as expected'; END IF;
  IF (SELECT COUNT(*) FROM SERVER_GAME_ENGINE_BOT_CONFIG WHERE serverGameEngineId = 3
      AND botConfigId IN (1608,1609,1632,1633,1635,1640,1642,1647,1648,1650,1675,1676,1677)) <> 13 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'the 13 L12+ bots are not on config 3'; END IF;
END //
DELIMITER ;
CALL planet_split_check();
DROP PROCEDURE planet_split_check;

START TRANSACTION;

UPDATE PLANET SET internalName = 'Planet 2', pvp = b'1' WHERE id = 117;
UPDATE PLANET SET pvp = b'0' WHERE id = 119;

UPDATE SERVER_GAME_ENGINE_CONFIG SET planetEntity_id = 119 WHERE id = 3;
INSERT INTO SERVER_GAME_ENGINE_CONFIG (id, internalName, planetEntity_id) VALUES (4, 'Server planet 2', 117);

-- New players start on planet 1; from L12 the game ui context is planet 2
UPDATE GAME_UI_CONTEXT SET planetEntity_id = 119 WHERE id = 91;
INSERT INTO GAME_UI_CONTEXT (detailedTracking, gameEngineMode, internalName, minimalLevel_id, planetEntity_id)
SELECT detailedTracking, gameEngineMode, 'Planet 2', 281, 117 FROM GAME_UI_CONTEXT WHERE id = 91;

-- Quests from L12 run on planet 2
UPDATE SERVER_LEVEL_QUEST slq JOIN LEVEL l ON l.id = slq.minimalLevel_id
SET slq.serverGameEngineConfig = 4
WHERE slq.serverGameEngineConfig = 3 AND l.number >= 12;

-- Start regions: L12 lands in a copy of "Phase 2 region 1" until the landing coast replaces it (step 5); L14+ move
INSERT INTO SERVER_START_REGION_CONFIG (internalName, minimalLevel_id, serverGameEngineId, noBaseViewPositionX, noBaseViewPositionY,
                                        startRegion_id, findFreePosition, positionMaxItems, positionRadius)
SELECT 'Planet 2 L12 (until the landing coast)', 281, 4, noBaseViewPositionX, noBaseViewPositionY,
       startRegion_id, findFreePosition, positionMaxItems, positionRadius
FROM SERVER_START_REGION_CONFIG WHERE id = 122;
UPDATE SERVER_START_REGION_CONFIG SET serverGameEngineId = 4 WHERE id IN (134, 135);

-- Resources and boxes: planet 2 gets copies of all (the regions are shared place configs); planet 1 keeps the ones inside it
INSERT INTO SERVER_RESOURCE_REGION_CONFIG (count, internalName, minDistanceToItems, region_id, resourceItemType_id, serverGameEngineId, evenlyDistributed)
SELECT count, internalName, minDistanceToItems, region_id, resourceItemType_id, 4, evenlyDistributed
FROM SERVER_RESOURCE_REGION_CONFIG WHERE serverGameEngineId = 3;
INSERT INTO SERVER_BOX_REGION_CONFIG (count, internalName, maxInterval, minDistanceToItems, minInterval, boxItemTypeId_id, region_id, serverGameEngineId)
SELECT count, internalName, maxInterval, minDistanceToItems, minInterval, boxItemTypeId_id, region_id, 4
FROM SERVER_BOX_REGION_CONFIG WHERE serverGameEngineId = 3;
DELETE FROM SERVER_RESOURCE_REGION_CONFIG WHERE serverGameEngineId = 3 AND id IN (300, 301, 302);
DELETE FROM SERVER_BOX_REGION_CONFIG WHERE serverGameEngineId = 3 AND id = 39;

-- Bots of L13+ content (outside planet 1) go to planet 2. Water 1-4, cells, Uplink and Spire camps stay with
-- planet 1; planet 2 gets its own Uplink and Spire camps in step 4 (copy-bots.mjs).
UPDATE SERVER_GAME_ENGINE_BOT_CONFIG SET serverGameEngineId = 4
WHERE serverGameEngineId = 3 AND botConfigId IN (1608,1609,1632,1633,1635,1640,1642,1647,1648,1650,1675,1676,1677);

COMMIT;

SELECT id, internalName, planetEntity_id FROM SERVER_GAME_ENGINE_CONFIG;
SELECT id, internalName, pvp FROM PLANET WHERE id IN (117, 119);
