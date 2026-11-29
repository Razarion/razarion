-- Level 9: radar and power plant (396) come right after the harvester (489), before harvesting (490).
--
--   before: 488 clear island · 395 factory · 489 harvester · 490 harvest · 396 radar+power plant · 400 vipers
--   after:  488 clear island · 395 factory · 489 harvester · 396 radar+power plant · 490 harvest · 400 vipers
--
-- Why: in 489 the factory makes the harvester (p50 12 s) and in 490 it drives out and harvests
-- (p50 25 s) - about 40 s with nothing for the player to do and the builder standing. Of 79 players
-- who left at 396 (PROD 2026-11-01..29), 30 had hidden the tab before 396 even started: the harvester
-- passed 490 for them on the server after they had gone. Now the builder places radar and power plant
-- while the harvester drives out on its own (AutoHarvestService), and 490, which asks for 1 Razarion,
-- passes with its next load.
--
-- Money: 490 brought nothing before 396 either, and building takes the money bit by bit; quest 488
-- pays 50 Razarion since quest-488-reward.sql.
-- Needs the client that leaves the camera to the build tip (OrderFollowService.showsHarvest), else
-- the camera follows the new harvester and breaks off the build tip's flight to region 122.
--
-- No migration: the server activates the first open quest of the level in this order and keeps an
-- active one; XP of the level unchanged (80). Same ids locally and on PROD. Warm-restart afterwards.
UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 3 WHERE quest_id = 396 AND serverLevelQuest = 25;
UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 4 WHERE quest_id = 490 AND serverLevelQuest = 25;
SELECT e.orderColumn, e.quest_id, q.internalName, q.xp, q.razarion FROM SERVER_LEVEL_QUEST_ENTRY e
JOIN QUEST q ON q.id = e.quest_id WHERE e.serverLevelQuest = 25 ORDER BY e.orderColumn;
