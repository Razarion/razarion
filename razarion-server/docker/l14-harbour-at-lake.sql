-- New quest in level 14: "L14 Harbour at the lake" - a dockyard at the island's lake, between 418 House and
-- 435 "6 Hydras" (2026-12-13). Run AFTER quest-498-island-lake.sql (this copies its lake) and
-- tips-435-444.sql, with the client of the same commit.
--
-- Level 15 sails from that lake to the island (498 load, 499 sail, 500 land), and the lake has no water way
-- to the northern sea (flood fill of the planet 117 heightmap of 13.12.). Of the players who passed 435 on
-- PROD 02.-13.12.2026 all but one had their dockyard on the northern sea - nothing told them that the next
-- level needs one at the lake. The tip of 435 already has one built there; as a quest of its own the player
-- sees the goal and why, before the hydras.
--
-- The quest is 386 again: SYNC_ITEM_POSITION, one Dockyard standing in the place (a strip along the outer shore of 498's lake),
-- whenever it was built - a player whose dockyard is there already passes at once. Tip BUILD with the
-- Builder: camera flight to the lake, place marker; the level allows one dockyard, so one on other water
-- is sold first (tip-decision.ts oldBuildings).
--
-- XP stays 120 in level 14: the new quest 10, 436 40 -> 30.
--
-- Players on the way: level 15 and up get the quest as passed (498 has the builder put one up at the lake
-- itself where none is). Level 14: XP is set so that the open quests add up to xp2LevelUp, as
-- phase2-unlock-rhythm.sql does; the active quest stays, and the server activates the new one after it,
-- as the first open quest of the level. On PROD at the time of writing (DB of 11.12.): 41 players on L14.
--
-- Stops (error 1242) when 498's lake is missing or the quest exists already; the client aborts and the open
-- transaction is rolled back.

START TRANSACTION;

SET @dockyard = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = 'Dockyard');
SET @builder = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = 'Builder');
SET @l14 = (SELECT id FROM LEVEL WHERE number = 14);
SET @slq14 = (SELECT id FROM SERVER_LEVEL_QUEST WHERE serverGameEngineConfig = 3 AND minimalLevel_id = @l14);
SET @lake498 = (SELECT cmp.placeConfig_id FROM QUEST q JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id
                JOIN QUEST_COMPARISON cmp ON cmp.id = cc.comparisonConfig_id WHERE q.id = 498);
SET @stop = @lake498 IS NULL OR @slq14 IS NULL
    OR EXISTS (SELECT 1 FROM QUEST WHERE internalName = 'L14 Harbour at the lake');
SET @guard = (SELECT 1 FROM DUAL WHERE @stop UNION ALL SELECT 2 FROM DUAL WHERE @stop);

-- The place: a strip along the lake's whole outer shore, from the water line 13 m out, as 1797 of 386 - the
-- whole lake would put the tip's place marker out on open water where the builder finds no valid spot. Not
-- around the island in the lake (498/499 sail there). Traced from the planet 117 heightmap of 13.12. (water
-- below 0 m, 2 m grid, simplified to 3 m): one polygon, the outer shore and the inner edge of the strip
-- joined by a cut - the even-odd inside test of Polygon2D and of the tip (tip-region.ts) reads it as a ring.
INSERT INTO PLACE_CONFIG (x, y, radius, internalName) VALUES (NULL, NULL, NULL, 'Quest L14 Harbour at the lake: outer shore of the island''s lake');
SET @lake = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn) VALUES
(@lake, 530, 1238, 0),
(@lake, 564, 1238, 1),
(@lake, 560, 1250, 2),
(@lake, 536, 1250, 3),
(@lake, 474, 1268, 4),
(@lake, 388, 1312, 5),
(@lake, 370, 1316, 6),
(@lake, 280, 1316, 7),
(@lake, 248, 1326, 8),
(@lake, 212, 1348, 9),
(@lake, 138, 1436, 10),
(@lake, 120, 1474, 11),
(@lake, 120, 1498, 12),
(@lake, 146, 1556, 13),
(@lake, 156, 1612, 14),
(@lake, 166, 1626, 15),
(@lake, 206, 1652, 16),
(@lake, 220, 1680, 17),
(@lake, 228, 1724, 18),
(@lake, 238, 1734, 19),
(@lake, 292, 1742, 20),
(@lake, 326, 1756, 21),
(@lake, 342, 1768, 22),
(@lake, 368, 1776, 23),
(@lake, 440, 1784, 24),
(@lake, 458, 1794, 25),
(@lake, 484, 1818, 26),
(@lake, 498, 1822, 27),
(@lake, 602, 1814, 28),
(@lake, 654, 1840, 29),
(@lake, 738, 1836, 30),
(@lake, 768, 1840, 31),
(@lake, 802, 1854, 32),
(@lake, 826, 1854, 33),
(@lake, 866, 1844, 34),
(@lake, 916, 1818, 35),
(@lake, 976, 1762, 36),
(@lake, 1032, 1720, 37),
(@lake, 1050, 1700, 38),
(@lake, 1098, 1616, 39),
(@lake, 1130, 1570, 40),
(@lake, 1136, 1538, 41),
(@lake, 1092, 1502, 42),
(@lake, 1072, 1448, 43),
(@lake, 1056, 1430, 44),
(@lake, 1006, 1408, 45),
(@lake, 962, 1366, 46),
(@lake, 900, 1344, 47),
(@lake, 888, 1332, 48),
(@lake, 872, 1294, 49),
(@lake, 858, 1282, 50),
(@lake, 842, 1278, 51),
(@lake, 770, 1278, 52),
(@lake, 720, 1254, 53),
(@lake, 700, 1254, 54),
(@lake, 638, 1268, 55),
(@lake, 610, 1268, 56),
(@lake, 560, 1250, 57),
(@lake, 564, 1238, 58),
(@lake, 614, 1256, 59),
(@lake, 648, 1254, 60),
(@lake, 696, 1242, 61),
(@lake, 724, 1242, 62),
(@lake, 774, 1266, 63),
(@lake, 846, 1266, 64),
(@lake, 862, 1270, 65),
(@lake, 882, 1286, 66),
(@lake, 898, 1324, 67),
(@lake, 908, 1334, 68),
(@lake, 970, 1356, 69),
(@lake, 1014, 1398, 70),
(@lake, 1064, 1420, 71),
(@lake, 1082, 1440, 72),
(@lake, 1102, 1494, 73),
(@lake, 1116, 1508, 74),
(@lake, 1138, 1520, 75),
(@lake, 1148, 1534, 76),
(@lake, 1150, 1548, 77),
(@lake, 1140, 1578, 78),
(@lake, 1108, 1624, 79),
(@lake, 1060, 1708, 80),
(@lake, 1040, 1730, 81),
(@lake, 984, 1772, 82),
(@lake, 924, 1828, 83),
(@lake, 890, 1848, 84),
(@lake, 830, 1866, 85),
(@lake, 798, 1866, 86),
(@lake, 744, 1848, 87),
(@lake, 650, 1852, 88),
(@lake, 598, 1826, 89),
(@lake, 494, 1834, 90),
(@lake, 476, 1828, 91),
(@lake, 436, 1796, 92),
(@lake, 364, 1788, 93),
(@lake, 338, 1780, 94),
(@lake, 318, 1766, 95),
(@lake, 288, 1754, 96),
(@lake, 234, 1746, 97),
(@lake, 216, 1728, 98),
(@lake, 208, 1684, 99),
(@lake, 196, 1660, 100),
(@lake, 158, 1636, 101),
(@lake, 144, 1616, 102),
(@lake, 134, 1560, 103),
(@lake, 108, 1502, 104),
(@lake, 108, 1470, 105),
(@lake, 128, 1428, 106),
(@lake, 204, 1338, 107),
(@lake, 244, 1314, 108),
(@lake, 276, 1304, 109),
(@lake, 366, 1304, 110),
(@lake, 384, 1300, 111),
(@lake, 470, 1256, 112);

-- The quest
INSERT INTO QUEST_COMPARISON (count, time, placeConfig_id, includeExisting, startRegionId) VALUES (NULL, NULL, @lake, 0, NULL);
SET @cmp = LAST_INSERT_ID();
INSERT INTO QUEST_COMPARISON_BASE_ITEM (ComparisonConfigEntity_id, typeCount, baseItemTypeEntityId) VALUES (@cmp, 1, @dockyard);
INSERT INTO QUEST_CONDITION (conditionTrigger, comparisonConfig_id) VALUES ('SYNC_ITEM_POSITION', @cmp);
INSERT INTO QUEST (crystal, internalName, razarion, xp, conditionConfigEntity_id, tipString, tipActorItemType_id, tipGroup, switchable)
VALUES (0, 'L14 Harbour at the lake', 0, 10, LAST_INSERT_ID(), 'BUILD', @builder, 0, 1);
SET @quest = LAST_INSERT_ID();

-- Level 14: unlock, unlock, 418 House, the harbour, 435, 436, 437
SET @at = (SELECT orderColumn FROM SERVER_LEVEL_QUEST_ENTRY WHERE serverLevelQuest = @slq14 AND quest_id = 435);
UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = orderColumn + 1 WHERE serverLevelQuest = @slq14 AND orderColumn >= @at;
INSERT INTO SERVER_LEVEL_QUEST_ENTRY (orderColumn, quest_id, serverLevelQuest) VALUES (@at, @quest, @slq14);
UPDATE QUEST SET xp = 30 WHERE id = 436;

-- Players on the way
INSERT INTO USER_COMPLETED_QUEST (quest, `razarion-user`)
SELECT @quest, u.id FROM RAZARION_USER u JOIN LEVEL l ON l.id = u.level_id WHERE l.number >= 15;
UPDATE RAZARION_USER r JOIN LEVEL lv ON lv.id = r.level_id
SET r.xp = GREATEST(0, lv.xp2LevelUp - (
    SELECT IFNULL(SUM(q.xp), 0) FROM SERVER_LEVEL_QUEST_ENTRY e JOIN QUEST q ON q.id = e.quest_id
    WHERE e.serverLevelQuest = @slq14
      AND NOT EXISTS (SELECT 1 FROM USER_COMPLETED_QUEST c WHERE c.`razarion-user` = r.id AND c.quest = q.id)))
WHERE lv.number = 14;
SELECT ROW_COUNT() AS level14_players_xp_recalculated;

-- Check
SELECT e.orderColumn AS ord, q.id, q.internalName, q.xp, q.tipString, cmp.placeConfig_id,
       (SELECT COUNT(*) FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = cmp.placeConfig_id) AS corners
FROM SERVER_LEVEL_QUEST_ENTRY e JOIN QUEST q ON q.id = e.quest_id
    JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id JOIN QUEST_COMPARISON cmp ON cmp.id = cc.comparisonConfig_id
WHERE e.serverLevelQuest = @slq14 ORDER BY e.orderColumn;
SELECT SUM(q.xp) AS level14_xp, (SELECT xp2LevelUp FROM LEVEL WHERE id = @l14) AS xp2LevelUp
FROM SERVER_LEVEL_QUEST_ENTRY e JOIN QUEST q ON q.id = e.quest_id WHERE e.serverLevelQuest = @slq14;

COMMIT;

-- Rollback: take the quest out of level 14 and off the completed lists, 436 back to 40, then the same XP
-- recalculation for level 14.
--   SET @quest = (SELECT id FROM QUEST WHERE internalName = 'L14 Harbour at the lake');
--   SET @slq14 = (SELECT e.serverLevelQuest FROM SERVER_LEVEL_QUEST_ENTRY e WHERE e.quest_id = @quest);
--   SET @at = (SELECT orderColumn FROM SERVER_LEVEL_QUEST_ENTRY WHERE quest_id = @quest);
--   DELETE FROM SERVER_LEVEL_QUEST_ENTRY WHERE quest_id = @quest;
--   UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = orderColumn - 1 WHERE serverLevelQuest = @slq14 AND orderColumn > @at;
--   DELETE FROM USER_COMPLETED_QUEST WHERE quest = @quest; UPDATE RAZARION_USER SET activeQuest_id = NULL WHERE activeQuest_id = @quest;
--   UPDATE QUEST SET xp = 40 WHERE id = 436;
