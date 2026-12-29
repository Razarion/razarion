-- Nemesis (planet 117, server game engine config 4): the quests of L12 to L21 lead over the map like an "n": from the
-- landing coast up the west side to the lake, over the lake's north shore to the east, and down the east side.
-- See README.md. Run with no planet 2 server running, or restart it afterwards. Then 2-players.sql.
-- Runs once: every assumption is checked first, and nothing changes if one does not fit. Way back: restore the dump.

DELIMITER //
CREATE OR REPLACE PROCEDURE nemesis_n_check()
BEGIN
  IF (SELECT COUNT(*) FROM SERVER_GAME_ENGINE_CONFIG WHERE id = 4 AND planetEntity_id = 117) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'config 4 is not on planet 117'; END IF;
  IF (SELECT COUNT(*) FROM QUEST WHERE internalName LIKE 'Nemesis L%') <> 0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'already done: the new quests exist'; END IF;
  IF (SELECT COUNT(*) FROM LEVEL WHERE id BETWEEN 281 AND 290 AND number = id - 269) <> 10 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'levels 281 to 290 are not L12 to L21'; END IF;
  IF (SELECT COUNT(*) FROM SERVER_LEVEL_QUEST WHERE serverGameEngineConfig = 4 AND minimalLevel_id BETWEEN 281 AND 290) <> 10 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'config 4 does not have one quest list per level L12 to L21'; END IF;
  IF (SELECT COUNT(*) FROM SERVER_LEVEL_QUEST_ENTRY e JOIN SERVER_LEVEL_QUEST s ON s.id = e.serverLevelQuest WHERE s.serverGameEngineConfig = 4) <> 35 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'config 4 does not have the 35 quests of 2026-12-29'; END IF;
  IF (SELECT COUNT(*) FROM LEVEL_UNLOCK WHERE (id, level, baseItemType_id) IN ((6, 281, 3), (7, 283, 12), (10, 284, 8), (11, 285, 8), (13, 285, 23), (12, 286, 8))) <> 6 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'unlocks 6, 7, 10 to 13 are not as expected'; END IF;
  IF (SELECT COUNT(*) FROM SERVER_START_REGION_CONFIG WHERE serverGameEngineId = 4 AND (id, minimalLevel_id) IN ((134, 283), (135, 286), (137, 281))) <> 3 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'start regions 134, 135 and 137 are not as expected'; END IF;
  IF (SELECT COUNT(*) FROM BOT_CONFIG WHERE id = 1679 AND internalName = '(Bot2) Uplink camps (planet 2)') <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'bot 1679 is not the Uplink camps of planet 2'; END IF;
  IF (SELECT COUNT(*) FROM QUEST_CONDITION WHERE id = 470 AND conditionTrigger = 'SYNC_ITEM_CREATED' AND comparisonConfig_id = 470) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'quest 465 has another condition'; END IF;
END //
DELIMITER ;
CALL nemesis_n_check();
DROP PROCEDURE nemesis_n_check;

-- Before the transaction: DDL would end it. The column is new with the quests against other players; the server adds it, too.
ALTER TABLE QUEST_COMPARISON ADD COLUMN IF NOT EXISTS playersOnly BIT(1);
DELIMITER //
CREATE OR REPLACE PROCEDURE nemesis_n_quest(IN n VARCHAR(255), IN t VARCHAR(255), IN c INT, IN place INT, IN existing BIT, IN item INT, IN bot INT,
                                            IN tip VARCHAR(255), IN actor INT, IN grp BIT, IN money INT, IN crystals INT, OUT quest INT)
BEGIN
  DECLARE cmp INT;
  DECLARE cond INT;
  INSERT INTO QUEST_COMPARISON (count, placeConfig_id, includeExisting) VALUES (c, place, existing);
  SET cmp = LAST_INSERT_ID();
  IF item IS NOT NULL THEN INSERT INTO QUEST_COMPARISON_BASE_ITEM (ComparisonConfigEntity_id, typeCount, baseItemTypeEntityId) VALUES (cmp, 1, item); END IF;
  IF bot IS NOT NULL THEN INSERT INTO QUEST_COMPARISON_BOT (comparisonConfig, botConfig) VALUES (cmp, bot); END IF;
  INSERT INTO QUEST_CONDITION (conditionTrigger, comparisonConfig_id) VALUES (t, cmp);
  SET cond = LAST_INSERT_ID();
  INSERT INTO QUEST (crystal, internalName, razarion, xp, conditionConfigEntity_id, tipString, tipActorItemType_id, tipGroup, switchable)
  VALUES (crystals, n, money, 0, cond, tip, actor, grp, b'1');
  SET quest = LAST_INSERT_ID();
END //
DELIMITER ;

START TRANSACTION;

-- ---------------------------------------------------------------------------------------------- 1. new camps
-- The north shore of the lake has no enemy today. A copy of the Uplink camps (1679), three of them.
INSERT INTO PLACE_CONFIG (internalName) VALUES ('Nemesis: north shore camps, region');
SET @north = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn) VALUES
  (@north, 600, 1800, 0), (@north, 920, 1800, 1), (@north, 920, 1870, 2), (@north, 600, 1870, 3);
INSERT INTO PLACE_CONFIG (x, y, radius) SELECT p.x, p.y, p.radius FROM PLACE_CONFIG p JOIN BOT_CONFIG b ON b.realm_id = p.id WHERE b.id = 1679;
SET @realm = LAST_INSERT_ID();
INSERT INTO BOT_CONFIG (actionDelay, autoAttack, auxiliaryId, internalName, maxActiveMs, maxInactiveMs, minActiveMs, minInactiveMs, name, npc,
                        realm_id, groundBabylonMaterialEntity_id, groundBoxHeight, groundBoxEnabled, noBoxDrop, campClearance, campCount, campMoveOn, type, campRegion_id)
SELECT actionDelay, autoAttack, auxiliaryId, '(Bot2) North shore camps (planet 2)', maxActiveMs, maxInactiveMs, minActiveMs, minInactiveMs, name, npc,
       @realm, groundBabylonMaterialEntity_id, groundBoxHeight, groundBoxEnabled, noBoxDrop, campClearance, 3, campMoveOn, type, @north
FROM BOT_CONFIG WHERE id = 1679;
SET @bot = LAST_INSERT_ID();
INSERT INTO SERVER_GAME_ENGINE_BOT_CONFIG (serverGameEngineId, botConfigId) VALUES (4, @bot);
INSERT INTO BOT_CONFIG_ENRAGEMENT_STATE_CONFIG (enrageUpKills, name, botConfig, internalName)
SELECT enrageUpKills, name, @bot, internalName FROM BOT_CONFIG_ENRAGEMENT_STATE_CONFIG WHERE botConfig = 1679;
SET @state = LAST_INSERT_ID();
-- The items with places of their own: Uplink in the middle, a Tesla on either side
INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 0, 18);
SET @uplink = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (-8, 0, 5);
SET @tesla1 = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (8, 0, 5);
SET @tesla2 = LAST_INSERT_ID();
INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, idleTtl, moveRealmIfIdle, noRebuild, noSpawn, rePopTime, baseItemTypeEntity_id, place_id,
                                 botEnragementStateConfig, internalName, spreadPlace_id, placeNearCenter)
SELECT i.angle, i.count, i.createDirectly, i.idleTtl, i.moveRealmIfIdle, i.noRebuild, i.noSpawn, i.rePopTime, i.baseItemTypeEntity_id,
       CASE WHEN i.baseItemTypeEntity_id = 30 THEN @uplink WHEN p.x < 0 THEN @tesla1 ELSE @tesla2 END,
       @state, i.internalName, NULL, i.placeNearCenter
FROM BOT_CONFIG_BOT_ITEM i JOIN PLACE_CONFIG p ON p.id = i.place_id
JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig WHERE e.botConfig = 1679;

-- ---------------------------------------------------------------------------------------------- 2. new quests
-- Places. The two harbours are bands of water 28 m deep along a shore that units reach by land; the eastern one stays
-- clear of the bot fleet "Team ship" (from x 1598), the southern one of the Drainer's Teslas (to x 1483).
INSERT INTO PLACE_CONFIG (internalName) VALUES ('Quest Nemesis L15 Factory: the lake''s south shore');
SET @lake = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn) VALUES
  (@lake, 330, 830, 0), (@lake, 870, 830, 1), (@lake, 870, 920, 2), (@lake, 330, 920, 3);
INSERT INTO PLACE_CONFIG (internalName) VALUES ('Quest Nemesis L18 Dockyard: south shore of the north-east lake');
SET @east = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn) VALUES
  (@east, 1390, 1408, 0), (@east, 1400, 1404, 1), (@east, 1410, 1404, 2), (@east, 1420, 1420, 3), (@east, 1430, 1426, 4), (@east, 1440, 1426, 5),
  (@east, 1450, 1434, 6), (@east, 1460, 1446, 7), (@east, 1470, 1448, 8), (@east, 1480, 1438, 9), (@east, 1490, 1430, 10), (@east, 1500, 1428, 11),
  (@east, 1510, 1430, 12), (@east, 1520, 1432, 13), (@east, 1530, 1430, 14), (@east, 1540, 1428, 15), (@east, 1550, 1420, 16), (@east, 1560, 1416, 17),
  (@east, 1570, 1412, 18), (@east, 1570, 1440, 19), (@east, 1560, 1444, 20), (@east, 1550, 1448, 21), (@east, 1540, 1456, 22), (@east, 1530, 1458, 23),
  (@east, 1520, 1460, 24), (@east, 1510, 1458, 25), (@east, 1500, 1456, 26), (@east, 1490, 1458, 27), (@east, 1480, 1466, 28), (@east, 1470, 1476, 29),
  (@east, 1460, 1474, 30), (@east, 1450, 1462, 31), (@east, 1440, 1454, 32), (@east, 1430, 1454, 33), (@east, 1420, 1448, 34), (@east, 1410, 1432, 35),
  (@east, 1400, 1432, 36), (@east, 1390, 1436, 37);
INSERT INTO PLACE_CONFIG (internalName) VALUES ('Quest Nemesis L21 Dockyard: north shore of the south sea');
SET @south = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn) VALUES
  (@south, 1520, 914, 0), (@south, 1530, 898, 1), (@south, 1540, 896, 2), (@south, 1550, 908, 3), (@south, 1560, 922, 4), (@south, 1570, 926, 5),
  (@south, 1580, 930, 6), (@south, 1590, 934, 7), (@south, 1600, 938, 8), (@south, 1610, 938, 9), (@south, 1620, 940, 10), (@south, 1630, 938, 11),
  (@south, 1640, 938, 12), (@south, 1650, 936, 13), (@south, 1660, 920, 14), (@south, 1670, 914, 15), (@south, 1680, 910, 16), (@south, 1690, 900, 17),
  (@south, 1700, 898, 18), (@south, 1710, 898, 19), (@south, 1720, 896, 20), (@south, 1730, 896, 21), (@south, 1740, 890, 22), (@south, 1750, 880, 23),
  (@south, 1750, 852, 24), (@south, 1740, 862, 25), (@south, 1730, 868, 26), (@south, 1720, 868, 27), (@south, 1710, 870, 28), (@south, 1700, 870, 29),
  (@south, 1690, 872, 30), (@south, 1680, 882, 31), (@south, 1670, 886, 32), (@south, 1660, 892, 33), (@south, 1650, 908, 34), (@south, 1640, 910, 35),
  (@south, 1630, 910, 36), (@south, 1620, 912, 37), (@south, 1610, 910, 38), (@south, 1600, 910, 39), (@south, 1590, 906, 40), (@south, 1580, 902, 41),
  (@south, 1570, 898, 42), (@south, 1560, 894, 43), (@south, 1550, 880, 44), (@south, 1540, 868, 45), (@south, 1530, 870, 46), (@south, 1520, 886, 47);

-- item types: 1 Builder, 2 Harvester, 4 Factory, 8 Badger, 11 Dockyard
CALL nemesis_n_quest('Nemesis L12 Build a Factory', 'SYNC_ITEM_CREATED', NULL, NULL, b'1', 4, NULL, 'BUILD', 1, b'0', 0, 0, @q1);
CALL nemesis_n_quest('Nemesis L12 Build a Harvester', 'SYNC_ITEM_CREATED', NULL, NULL, b'1', 2, NULL, 'FABRICATE', 4, b'0', 0, 0, @q2);
CALL nemesis_n_quest('Nemesis L12 Harvest 10', 'HARVEST', 10, NULL, b'0', NULL, NULL, 'HARVEST', 2, b'0', 50, 1, @q3);
CALL nemesis_n_quest('Nemesis L15 Factory at the lake', 'SYNC_ITEM_POSITION', NULL, @lake, b'0', 4, NULL, 'BUILD', 1, b'0', 0, 0, @q4);
CALL nemesis_n_quest('Nemesis L17 Kill 3 on the north shore', 'SYNC_ITEM_KILLED', 3, NULL, b'0', NULL, @bot, 'ATTACK', 8, b'1', 0, 0, @q5);
CALL nemesis_n_quest('Nemesis L18 Dockyard at the north-east lake', 'SYNC_ITEM_POSITION', NULL, @east, b'0', 11, NULL, 'BUILD', 1, b'0', 0, 0, @q6);
CALL nemesis_n_quest('Nemesis L21 Dockyard at the south sea', 'SYNC_ITEM_POSITION', NULL, @south, b'0', 11, NULL, 'BUILD', 1, b'0', 0, 0, @q7);

-- Quests against other players, with Razarion as a reward. Bots count as well while no other base is at least 30 minutes
-- old, and after 10 minutes, so nobody hangs (AbstractBaseItemComparison). No tip: the quest marker shows the targets.
CALL nemesis_n_quest('Nemesis L14 Attack other players', 'SYNC_ITEM_KILLED', 2, NULL, b'0', NULL, NULL, NULL, NULL, b'0', 100, 0, @p14);
CALL nemesis_n_quest('Nemesis L17 Attack other players', 'SYNC_ITEM_KILLED', 3, NULL, b'0', NULL, NULL, NULL, NULL, b'0', 150, 0, @p17);
CALL nemesis_n_quest('Nemesis L19 Attack other players', 'SYNC_ITEM_KILLED', 5, NULL, b'0', NULL, NULL, NULL, NULL, b'0', 200, 0, @p19);
CALL nemesis_n_quest('Nemesis L21 Attack other players', 'SYNC_ITEM_KILLED', 8, NULL, b'0', NULL, NULL, NULL, NULL, b'0', 300, 0, @p21);
UPDATE QUEST_COMPARISON m JOIN QUEST_CONDITION c ON c.comparisonConfig_id = m.id JOIN QUEST q ON q.conditionConfigEntity_id = c.id
  SET m.playersOnly = b'1' WHERE q.id IN (@p14, @p17, @p19, @p21);

-- 465: Radar and Powerplant only (the Houses are quest 497), and what stands already counts: the level allows one of each
DELETE FROM QUEST_COMPARISON_BASE_ITEM WHERE ComparisonConfigEntity_id = 470 AND baseItemTypeEntityId = 23;
UPDATE QUEST_COMPARISON SET includeExisting = b'1' WHERE id = 470;

-- ---------------------------------------------------------------------------------------------- 3. the order
CREATE TEMPORARY TABLE nemesis_plan (level INT, ord INT, quest INT, xp INT);
INSERT INTO nemesis_plan VALUES
  (12, 0, @q1, 30), (12, 1, @q2, 30), (12, 2, @q3, 60),
  (13, 0, 417, 20), (13, 1, 491, 40), (13, 2, 492, 60),
  (14, 0, 421, 20), (14, 1, 423, 50), (14, 2, 424, 30), (14, 3, @p14, 20),
  (15, 0, @q4, 20), (15, 1, 501, 20), (15, 2, 493, 10), (15, 3, 418, 20), (15, 4, 437, 25), (15, 5, 435, 30), (15, 6, 436, 35),
  (16, 0, 444, 30), (16, 1, 498, 5), (16, 2, 499, 5), (16, 3, 500, 10), (16, 4, 445, 60), (16, 5, 446, 50),
  (17, 0, 495, 10), (17, 1, 496, 10), (17, 2, 497, 20), (17, 3, 465, 20), (17, 4, 453, 30), (17, 5, @q5, 25), (17, 6, @p17, 20), (17, 7, 454, 25),
  (18, 0, 455, 15), (18, 1, @q6, 20), (18, 2, 456, 45), (18, 3, 458, 20), (18, 4, 462, 50),
  (19, 0, 461, 40), (19, 1, @p19, 30), (19, 2, 466, 90),
  (20, 0, 481, 50), (20, 1, 482, 110),
  (21, 0, 483, 50), (21, 1, @p21, 30), (21, 2, @q7, 30), (21, 3, 484, 90);
-- 494 (second unlock of the fleet level) drops out: there is one unlock in L15, it would pass by itself
DELETE e FROM SERVER_LEVEL_QUEST_ENTRY e JOIN SERVER_LEVEL_QUEST s ON s.id = e.serverLevelQuest WHERE s.serverGameEngineConfig = 4;
INSERT INTO SERVER_LEVEL_QUEST_ENTRY (orderColumn, quest_id, serverLevelQuest)
  SELECT p.ord, p.quest, s.id FROM nemesis_plan p JOIN LEVEL l ON l.number = p.level
  JOIN SERVER_LEVEL_QUEST s ON s.minimalLevel_id = l.id AND s.serverGameEngineConfig = 4 ORDER BY p.level, p.ord;
UPDATE QUEST q JOIN nemesis_plan p ON p.quest = q.id SET q.xp = p.xp;

-- ---------------------------------------------------------------------------------------------- 4. unlocks and limits
-- With their quests one level up: Viper +3, Hydra +3, Badger, Badger + House, Badger
UPDATE LEVEL_UNLOCK SET level = level + 1 WHERE id IN (6, 7, 10, 11, 12, 13);
-- A second Factory at the lake; one harbour and one Transporter for each of the three waters
UPDATE LEVEL_LIMITATION x JOIN LEVEL l ON l.id = x.LevelEntity_id SET x.itemTypeLimitation = 2 WHERE x.baseItemTypeEntityId = 4 AND l.number BETWEEN 15 AND 21;
UPDATE LEVEL_LIMITATION x JOIN LEVEL l ON l.id = x.LevelEntity_id SET x.itemTypeLimitation = IF(l.number = 21, 3, 2) WHERE x.baseItemTypeEntityId IN (11, 18) AND l.number BETWEEN 18 AND 21;

-- ---------------------------------------------------------------------------------------------- 5. start regions
UPDATE SERVER_START_REGION_CONFIG SET minimalLevel_id = 284 WHERE id = 134;
UPDATE SERVER_START_REGION_CONFIG SET minimalLevel_id = 287 WHERE id = 135;
-- 134 reaches the lake's south shore, and its hole is the lake (region 2 of ../p2-start-regions-lake.sql, never run on PROD)
SET @r2 = (SELECT startRegion_id FROM SERVER_START_REGION_CONFIG WHERE id = 134);
DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = @r2;
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn) VALUES
  (@r2, 0, 800, 0), (@r2, 1260, 800, 1), (@r2, 1260, 2100, 2), (@r2, 0, 2100, 3), (@r2, 0, 1480, 4), (@r2, 110, 1480, 5),
  (@r2, 110, 1512, 6), (@r2, 140, 1596, 7), (@r2, 190, 1596, 8), (@r2, 230, 1676, 9), (@r2, 280, 1684, 10), (@r2, 350, 1716, 11),
  (@r2, 410, 1720, 12), (@r2, 490, 1764, 13), (@r2, 590, 1756, 14), (@r2, 640, 1780, 15), (@r2, 730, 1776, 16), (@r2, 790, 1796, 17),
  (@r2, 870, 1788, 18), (@r2, 930, 1756, 19), (@r2, 1150, 1556, 20), (@r2, 1150, 1524, 21), (@r2, 1120, 1460, 22), (@r2, 1070, 1224, 23),
  (@r2, 1030, 1140, 24), (@r2, 970, 1068, 25), (@r2, 910, 1036, 26), (@r2, 870, 956, 27), (@r2, 790, 948, 28), (@r2, 720, 912, 29),
  (@r2, 620, 932, 30), (@r2, 570, 908, 31), (@r2, 520, 908, 32), (@r2, 480, 924, 33), (@r2, 370, 996, 34), (@r2, 280, 996, 35),
  (@r2, 240, 1012, 36), (@r2, 220, 1036, 37), (@r2, 200, 1088, 38), (@r2, 110, 1452, 39), (@r2, 110, 1480, 40), (@r2, 0, 1480, 41);
-- Start spots on the south shore, middle first, as on the landing coast: who starts here stands where L15 wants the Factory.
UPDATE SERVER_START_REGION_CONFIG SET findFreePosition = b'1', positionMaxItems = 2, positionRadius = 12 WHERE id = 134;
INSERT INTO SERVER_START_REGION_SPAWN_POSITION (OWNER_ID, x, y, orderColumn) VALUES
  (134, 575, 885, 0), (134, 530, 885, 1), (134, 575, 835, 2), (134, 530, 835, 3), (134, 620, 885, 4), (134, 620, 835, 5),
  (134, 485, 885, 6), (134, 485, 835, 7), (134, 665, 885, 8), (134, 440, 885, 9), (134, 700, 835, 10), (134, 710, 885, 11),
  (134, 395, 885, 12), (134, 745, 835, 13), (134, 755, 885, 14), (134, 350, 885, 15), (134, 800, 885, 16), (134, 820, 835, 17);
-- The landing coast (L12) has its three landing fields since the split, but findFreePosition was 0: nobody was sent to
-- them, everybody landed at random on the whole coast. Now on, and the middle field (x 640) fills up first.
UPDATE SERVER_START_REGION_CONFIG SET findFreePosition = b'1' WHERE id = 137;
UPDATE SERVER_START_REGION_SPAWN_POSITION SET orderColumn = orderColumn + 100 WHERE OWNER_ID = 137;
UPDATE SERVER_START_REGION_SPAWN_POSITION SET orderColumn = CASE WHEN orderColumn BETWEEN 106 AND 111 THEN orderColumn - 106
  WHEN orderColumn < 106 THEN orderColumn - 94 ELSE orderColumn - 100 END WHERE OWNER_ID = 137;

COMMIT;
DROP PROCEDURE nemesis_n_quest;

-- Must be 45 / 0 / 0
SELECT (SELECT COUNT(*) FROM SERVER_LEVEL_QUEST_ENTRY e JOIN SERVER_LEVEL_QUEST s ON s.id = e.serverLevelQuest WHERE s.serverGameEngineConfig = 4) AS quests,
       (SELECT COUNT(*) FROM (SELECT l.id FROM LEVEL l JOIN SERVER_LEVEL_QUEST s ON s.minimalLevel_id = l.id JOIN SERVER_LEVEL_QUEST_ENTRY e ON e.serverLevelQuest = s.id JOIN QUEST q ON q.id = e.quest_id
          WHERE s.serverGameEngineConfig = 4 GROUP BY l.id, l.xp2LevelUp HAVING SUM(q.xp) <> l.xp2LevelUp) a) AS wrong_xp,
       (SELECT COUNT(*) FROM nemesis_plan p LEFT JOIN QUEST q ON q.id = p.quest WHERE q.id IS NULL) AS missing;
