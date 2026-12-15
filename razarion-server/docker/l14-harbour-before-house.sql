-- L14: the harbour first, then the House (2026-12-15).
--
-- L14 was: 493 unlock House, 494 unlock Hydra, 418 build House, 501 harbour at the lake (Dockyard in
-- region 20387), 435 fabricate 6 Hydras, 436 kill 6 Hydras, 437 harvest. The House came before the
-- harbour, so the builder still stood at the base and the House went up there, not next to the
-- harbour. Now the builder is at the lake when the House comes:
--   501 harbour, 493 unlock House, 418 build House, 494 unlock Hydra, 435, 436, 437
-- Only the order changes, the quests stay as they are. A player in the middle of L14 keeps the active
-- quest and goes on with the first open one.
-- Afterwards: reloadStatic.
-- Rollback: orderColumn 493=0, 494=1, 418=2, 501=3, 435=4, 436=5, 437=6.

SET @l14 = (SELECT s.id FROM SERVER_LEVEL_QUEST s JOIN LEVEL l ON l.id = s.minimalLevel_id WHERE l.number = 14);

UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 0 WHERE serverLevelQuest = @l14 AND quest_id = 501;
UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 1 WHERE serverLevelQuest = @l14 AND quest_id = 493;
UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 2 WHERE serverLevelQuest = @l14 AND quest_id = 418;
UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 3 WHERE serverLevelQuest = @l14 AND quest_id = 494;
UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 4 WHERE serverLevelQuest = @l14 AND quest_id = 435;
UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 5 WHERE serverLevelQuest = @l14 AND quest_id = 436;
UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 6 WHERE serverLevelQuest = @l14 AND quest_id = 437;

-- Check
SELECT orderColumn, quest_id FROM SERVER_LEVEL_QUEST_ENTRY WHERE serverLevelQuest = @l14 ORDER BY orderColumn;
