-- Tips of the two island quests of level 15: 445 (3 Teslas, "(Bot2) Water back") and 446 (10 units or
-- buildings on the island) (2026-12-15). Needs the client of the same commit; run after l14-lake-south.sql.
--
-- Both had no tip. The two players who reached them on PROD on 09.12. had no Badger on the island: they
-- drove around on the mainland, switched between the quests and left.
--
-- ATTACK with the Badger, no group (the level allows one). The place is the island: the server ignores it
-- for SYNC_ITEM_KILLED (QuestService.createAbstractComparison), a kill counts from anywhere. The tip reads
-- it: a Badger on the island attacks; without one there the tip leads through factory, transporter, the
-- water off the shore and the landing first (tip-decision.ts crossingStep).
--
-- The outline is traced from the planet 117 heightmap with the lake moved south (land at or above 0 m,
-- widened by 4 m, simplified to 3 m). A change of the island's shore needs a new one.
--
-- An active quest keeps its old tip until the server restarts or the quest is activated again.
--
-- Stops (error 1242) when a quest is not the expected one or has a place already.
--
-- Rollback: UPDATE QUEST SET tipString = NULL, tipActorItemType_id = NULL, tipGroup = NULL WHERE id IN (445, 446);
--           UPDATE QUEST_COMPARISON SET placeConfig_id = NULL for both, then delete the two places and their polygons.

START TRANSACTION;

SET @badger = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = 'Badger');
SET @cmp445 = (SELECT cc.comparisonConfig_id FROM QUEST q JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id
               WHERE q.id = 445 AND cc.conditionTrigger = 'SYNC_ITEM_KILLED');
SET @cmp446 = (SELECT cc.comparisonConfig_id FROM QUEST q JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id
               WHERE q.id = 446 AND cc.conditionTrigger = 'SYNC_ITEM_KILLED');
SET @stop = @badger IS NULL OR @cmp445 IS NULL OR @cmp446 IS NULL
    OR EXISTS (SELECT 1 FROM QUEST_COMPARISON WHERE id IN (@cmp445, @cmp446) AND placeConfig_id IS NOT NULL);
SET @guard = (SELECT 1 FROM DUAL WHERE @stop UNION ALL SELECT 2 FROM DUAL WHERE @stop);

-- One place per quest: the place belongs to its comparison and goes with it.
INSERT INTO PLACE_CONFIG (x, y, radius, internalName) VALUES (NULL, NULL, NULL, 'Quest L15 3 Teslas: the island (tip only)');
SET @island = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG (x, y, radius, internalName) VALUES (NULL, NULL, NULL, 'Quest L15 10 on the island: the island (tip only)');
SET @island446 = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn) VALUES
(@island, 605, 1209, 0),
(@island, 631, 1209, 1),
(@island, 691, 1229, 2),
(@island, 737, 1229, 3),
(@island, 771, 1223, 4),
(@island, 799, 1225, 5),
(@island, 821, 1243, 6),
(@island, 831, 1263, 7),
(@island, 845, 1273, 8),
(@island, 861, 1277, 9),
(@island, 913, 1277, 10),
(@island, 935, 1285, 11),
(@island, 977, 1335, 12),
(@island, 1007, 1355, 13),
(@island, 1017, 1377, 14),
(@island, 997, 1523, 15),
(@island, 993, 1535, 16),
(@island, 979, 1551, 17),
(@island, 965, 1559, 18),
(@island, 885, 1583, 19),
(@island, 809, 1633, 20),
(@island, 769, 1649, 21),
(@island, 721, 1651, 22),
(@island, 687, 1641, 23),
(@island, 651, 1641, 24),
(@island, 619, 1649, 25),
(@island, 565, 1667, 26),
(@island, 535, 1669, 27),
(@island, 517, 1659, 28),
(@island, 503, 1639, 29),
(@island, 489, 1631, 30),
(@island, 429, 1631, 31),
(@island, 387, 1619, 32),
(@island, 355, 1593, 33),
(@island, 297, 1573, 34),
(@island, 279, 1555, 35),
(@island, 259, 1489, 36),
(@island, 217, 1447, 37),
(@island, 217, 1425, 38),
(@island, 235, 1389, 39),
(@island, 287, 1319, 40),
(@island, 341, 1271, 41),
(@island, 387, 1249, 42),
(@island, 433, 1235, 43),
(@island, 507, 1237, 44);
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
SELECT @island446, x, y, orderColumn FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = @island;

UPDATE QUEST_COMPARISON SET placeConfig_id = @island WHERE id = @cmp445;
UPDATE QUEST_COMPARISON SET placeConfig_id = @island446 WHERE id = @cmp446;
UPDATE QUEST SET tipString = 'ATTACK', tipActorItemType_id = @badger, tipGroup = 0 WHERE id IN (445, 446);

COMMIT;

SELECT q.id, q.internalName, q.tipString, t.internalName AS actor, q.tipGroup + 0 AS grp, cmp.placeConfig_id,
       (SELECT COUNT(*) FROM PLACE_CONFIG_POSITION_POLYGON p WHERE p.OWNER_ID = cmp.placeConfig_id) AS corners
FROM QUEST q JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id
    JOIN QUEST_COMPARISON cmp ON cmp.id = cc.comparisonConfig_id
    LEFT JOIN BASE_ITEM_TYPE t ON t.id = q.tipActorItemType_id WHERE q.id IN (445, 446);
