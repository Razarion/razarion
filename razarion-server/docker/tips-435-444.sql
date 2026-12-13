-- Tips for quest 435 "6 Hydras" (level 14) and quest 444 "Build Badger" (level 15), 2026-12-13.
-- Run with the client of the same commit (the unlock step is new there), before l14-harbour-at-lake.sql.
--
-- 435 had no tip and passed for 41 % (14 of 34, PROD 02.-13.12.2026). Most of the players who failed
-- built vipers (up to 74) and no dockyard. Of those who passed, all but one (Heron-33) had their
-- dockyard on the northern sea, which has no water way to the island's lake level 15 sails on (flood
-- fill of the planet 117 heightmap of 13.12.): quest 498 needs a transporter on that lake.
--
--   - Its place goes (was a 220 x 60 rectangle on that lake, id 15901, used by nothing else; the server
--     does not check a place for SYNC_ITEM_CREATED). The new quest before it, "L14 Harbour at the lake"
--     (l14-harbour-at-lake.sql), has the one dockyard the level allows put up at the lake; the hydras
--     come from that one, wherever it stands. A shore strip as region was tried first and dropped
--     (13.12., playtest): with the harbour quest before it, it added nothing the player could see.
--   - Tip FABRICATE with the Dockyard.
--
-- 444 had no tip and passed for 44 % (7 of 16 since November, median 431 min). The Badger has to be
-- unlocked with crystals first; on PROD 06.-13.12. those who passed unlocked and built it within half a
-- minute, those who failed never unlocked it. Tip FABRICATE with the Factory: while the Badger is locked
-- the tip points at the unlock button.
--
-- Looks everything up by quest id and internalName, so it runs the same locally and on PROD. The quests
-- are read from the DB on every activation: no restart needed; a quest already active keeps its old tip
-- until it is activated again.

START TRANSACTION;

SET @dockyard = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = 'Dockyard');
SET @factory = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = 'Factory');

SET @cmp435 = (SELECT cc.comparisonConfig_id FROM QUEST q JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id
               WHERE q.id = 435);
SET @oldPlace = (SELECT placeConfig_id FROM QUEST_COMPARISON WHERE id = @cmp435);


UPDATE QUEST_COMPARISON SET placeConfig_id = NULL WHERE id = @cmp435;
DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = @oldPlace;
DELETE FROM PLACE_CONFIG WHERE id = @oldPlace;

UPDATE QUEST SET tipString = 'FABRICATE', tipActorItemType_id = @dockyard, tipGroup = 0 WHERE id = 435;
UPDATE QUEST SET tipString = 'FABRICATE', tipActorItemType_id = @factory, tipGroup = 0 WHERE id = 444;

SELECT q.id, q.tipString, q.tipActorItemType_id, cmp.placeConfig_id, cmp.includeExisting + 0 AS includeExisting,
       (SELECT COUNT(*) FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = cmp.placeConfig_id) AS corners
FROM QUEST q JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id JOIN QUEST_COMPARISON cmp ON cmp.id = cc.comparisonConfig_id
WHERE q.id IN (435, 444);

COMMIT;

-- Rollback (before 2026-12-13): 435 had the rectangle 520/1245 - 740/1305 and no tip; 444 had no tip.
--   SET @cmp435 = (SELECT cc.comparisonConfig_id FROM QUEST q JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id WHERE q.id = 435);
--   INSERT INTO PLACE_CONFIG (x, y, radius, internalName) VALUES (NULL, NULL, NULL, NULL); SET @rect = LAST_INSERT_ID();
--   INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
--   VALUES (@rect, 520, 1245, 0), (@rect, 740, 1245, 1), (@rect, 740, 1305, 2), (@rect, 520, 1305, 3);
--   UPDATE QUEST_COMPARISON SET placeConfig_id = @rect WHERE id = @cmp435;
--   UPDATE QUEST SET tipString = NULL, tipActorItemType_id = NULL, tipGroup = NULL WHERE id IN (435, 444);
