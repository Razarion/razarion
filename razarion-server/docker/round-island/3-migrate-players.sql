-- Round island (planet 120), players of L1 to L11, 2026-12-29. After planet1-island.sql, planet1-island-switch.sql
-- and planet1-island-config.mjs --apply: it reads the new quest order from the database. Can run twice before
-- players are back; later it would throw L6-L11 players back to the start of their level.
--
-- Everybody keeps level and crystals. The bases stay behind with planet 119. L1 to L5 have the same quests as before
-- and carry on. The quests of L6 to L11 changed their levels: whoever had passed the Dockyard (386, L6 before, L10 now)
-- would miss its xp in L10. So L6 to L11 start their level again: the levels before it passed, this one and
-- everything after it open, xp 0.
START TRANSACTION;
CREATE TEMPORARY TABLE island_quest AS
  SELECT e.quest_id AS quest, l.number AS level FROM SERVER_LEVEL_QUEST_ENTRY e
  JOIN SERVER_LEVEL_QUEST s ON s.id = e.serverLevelQuest JOIN LEVEL l ON l.id = s.minimalLevel_id WHERE s.serverGameEngineConfig = 3;
CREATE TEMPORARY TABLE island_player AS
  SELECT u.id, l.number AS level FROM RAZARION_USER u JOIN LEVEL l ON l.id = u.level_id WHERE l.number BETWEEN 6 AND 11;

DELETE c FROM USER_COMPLETED_QUEST c JOIN island_player p ON p.id = c.`razarion-user` JOIN island_quest q ON q.quest = c.quest;
INSERT INTO USER_COMPLETED_QUEST (quest, `razarion-user`)
  SELECT q.quest, p.id FROM island_player p JOIN island_quest q ON q.level < p.level;
UPDATE RAZARION_USER u JOIN island_player p ON p.id = u.id SET u.xp = 0, u.activeQuest_id = NULL;

-- What the skipped levels would have given: +3 Vipers (unlock 2, L8) from L9, the House (unlock 4, L10) in L11,
-- and in L10 the crystal of the L9 box, which pays for the House.
INSERT INTO USER_UNLOCKED (levelUnlockEntity, `razarion-user`)
  SELECT 2, p.id FROM island_player p WHERE p.level >= 9 AND NOT EXISTS (SELECT 1 FROM USER_UNLOCKED x WHERE x.`razarion-user` = p.id AND x.levelUnlockEntity = 2);
INSERT INTO USER_UNLOCKED (levelUnlockEntity, `razarion-user`)
  SELECT 4, p.id FROM island_player p WHERE p.level = 11 AND NOT EXISTS (SELECT 1 FROM USER_UNLOCKED x WHERE x.`razarion-user` = p.id AND x.levelUnlockEntity = 4);
UPDATE RAZARION_USER u JOIN island_player p ON p.id = u.id SET u.crystals = 1 WHERE p.level = 10 AND u.crystals < 1;

-- Must all be 0: xp of a level not equal to xp2LevelUp, active quests that are not on the player's planet,
-- L6 to L11 players with a quest of their level passed
SELECT (SELECT COUNT(*) FROM (SELECT l.id FROM LEVEL l JOIN SERVER_LEVEL_QUEST s ON s.minimalLevel_id = l.id JOIN SERVER_LEVEL_QUEST_ENTRY e ON e.serverLevelQuest = s.id JOIN QUEST q ON q.id = e.quest_id
          WHERE s.serverGameEngineConfig = 3 GROUP BY l.id, l.xp2LevelUp HAVING SUM(q.xp) <> l.xp2LevelUp) a) AS wrong_xp,
       (SELECT COUNT(*) FROM RAZARION_USER u JOIN LEVEL l ON l.id = u.level_id WHERE l.number < 12 AND u.activeQuest_id IS NOT NULL AND u.activeQuest_id NOT IN (SELECT quest FROM island_quest)) AS lost_active,
       (SELECT COUNT(*) FROM USER_COMPLETED_QUEST c JOIN island_player p ON p.id = c.`razarion-user` JOIN island_quest q ON q.quest = c.quest WHERE q.level >= p.level) AS passed_too_early,
       (SELECT COUNT(*) FROM island_player) AS players;
COMMIT;
