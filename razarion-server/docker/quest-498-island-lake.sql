-- Quest 498 "L15 Load the Badger" gets the island's lake as its region (2026-12-11): the load counts only into
-- a container lying on it, and the tip loads only there (needs the server and client of the same commit).
--
-- Why: Heron-33 (phone test, 2026-12-11) loaded the Badger into the transporter left from level 8, the nearest
-- one, on the sea off the noob island. That sea has no way to the lake quest 499 sails on (flood fill of the
-- planet 117 heightmap: two separate water bodies), so 499 could never pass; the tip kept pointing at the
-- wrong water and the player stopped there.
--
-- The region: convex hull of the water body holding 499's target (655/1325), from the planet 117 heightmap
-- (water = below -0.5 m), every corner pushed 6 units out from the middle, 42 corners. No other water lies
-- inside it; the island of quest 500 does, which does no harm.
--
-- Players with 499 active go back to 498 (completed entry and its 5 XP taken back): a Badger aboard a
-- container on the wrong water gets the tip to unload it. One on the right water passes 498 again at once.
-- Run BEFORE the deploy of the same commit: the restarted server reactivates the active quests from the DB
-- (ServerLevelQuestService.reactivatePersistedQuests). On PROD at the time of writing: one user (Heron-33).
--
-- Looks everything up by quest id, so it runs the same locally and on PROD. Rollback at the end.

START TRANSACTION;

SET @cmp = (SELECT cc.comparisonConfig_id FROM QUEST q JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id
            WHERE q.id = 498);

INSERT INTO PLACE_CONFIG (x, y, radius, internalName) VALUES (NULL, NULL, NULL, 'Quest 498: the island''s lake');
SET @lake = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
VALUES
       (@lake, 104, 1483, 0),
       (@lake, 108, 1462, 1),
       (@lake, 115, 1446, 2),
       (@lake, 125, 1429, 3),
       (@lake, 140, 1409, 4),
       (@lake, 159, 1385, 5),
       (@lake, 173, 1369, 6),
       (@lake, 188, 1351, 7),
       (@lake, 202, 1338, 8),
       (@lake, 217, 1327, 9),
       (@lake, 231, 1319, 10),
       (@lake, 245, 1313, 11),
       (@lake, 260, 1307, 12),
       (@lake, 506, 1241, 13),
       (@lake, 523, 1237, 14),
       (@lake, 556, 1235, 15),
       (@lake, 718, 1239, 16),
       (@lake, 855, 1267, 17),
       (@lake, 874, 1275, 18),
       (@lake, 1070, 1423, 19),
       (@lake, 1147, 1529, 20),
       (@lake, 1152, 1544, 21),
       (@lake, 1148, 1564, 22),
       (@lake, 1139, 1582, 23),
       (@lake, 1077, 1687, 24),
       (@lake, 1061, 1710, 25),
       (@lake, 1042, 1730, 26),
       (@lake, 941, 1817, 27),
       (@lake, 926, 1829, 28),
       (@lake, 910, 1839, 29),
       (@lake, 893, 1848, 30),
       (@lake, 876, 1855, 31),
       (@lake, 861, 1860, 32),
       (@lake, 845, 1865, 33),
       (@lake, 825, 1868, 34),
       (@lake, 657, 1855, 35),
       (@lake, 499, 1837, 36),
       (@lake, 481, 1833, 37),
       (@lake, 230, 1745, 38),
       (@lake, 215, 1731, 39),
       (@lake, 146, 1624, 40),
       (@lake, 106, 1501, 41);
UPDATE QUEST_COMPARISON SET placeConfig_id = @lake WHERE id = @cmp;

-- Players stuck at 499 back to 498
UPDATE RAZARION_USER u
SET u.xp = GREATEST(0, u.xp - (SELECT xp FROM QUEST WHERE id = 498))
WHERE u.activeQuest_id = 499
  AND EXISTS (SELECT 1 FROM USER_COMPLETED_QUEST c WHERE c.`razarion-user` = u.id AND c.quest = 498);
DELETE c FROM USER_COMPLETED_QUEST c JOIN RAZARION_USER u ON u.id = c.`razarion-user`
WHERE u.activeQuest_id = 499 AND c.quest = 498;
UPDATE RAZARION_USER SET activeQuest_id = 498 WHERE activeQuest_id = 499;

SELECT q.id, cmp.placeConfig_id, (SELECT COUNT(*) FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = cmp.placeConfig_id) corners
FROM QUEST q JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id JOIN QUEST_COMPARISON cmp ON cmp.id = cc.comparisonConfig_id
WHERE q.id = 498;
SELECT id, userId, activeQuest_id, xp FROM RAZARION_USER WHERE activeQuest_id IN (498, 499);

COMMIT;

-- Rollback (before 2026-12-11): quest 498's comparison had no place:
--   SET @cmp = (SELECT cc.comparisonConfig_id FROM QUEST q JOIN QUEST_CONDITION cc ON cc.id = q.conditionConfigEntity_id WHERE q.id = 498);
--   SET @lake = (SELECT placeConfig_id FROM QUEST_COMPARISON WHERE id = @cmp);
--   UPDATE QUEST_COMPARISON SET placeConfig_id = NULL WHERE id = @cmp;
--   DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = @lake; DELETE FROM PLACE_CONFIG WHERE id = @lake;
-- The players moved back to 498 pass it again by loading; nothing to undo for them.
