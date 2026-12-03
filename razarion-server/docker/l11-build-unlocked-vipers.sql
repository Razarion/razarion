-- Level 11 asks for the vipers it unlocks: quest 419 "Build 9 Vipers" moves from level 12 into level 11,
-- right after the unlock (405) and before the fight at the Spires (412).
--
-- Before: L11 405 unlock (+3 vipers for 1 crystal) -> 412 kill 3 -> 413 pick up a box, and the three
-- vipers were only asked for a level later, after the House (L12 417 unlock -> 418 House -> 419 nine
-- vipers). PROD 2026-10-04..12-02: 405 95 %, 412 84 %, 413 80 %, 417 97 %, 418 94 %, 419 82 %.
-- After:  L11 405 unlock -> 419 nine vipers -> 412 kill 3 -> 413 box, 30 XP each (120);
--         L12 417 unlock -> 418 House, 60 XP each (120).
-- Nine vipers fit without a House: L11 allows 9 once unlocked, and builder, factory, harvester, radar,
-- powerplant and six vipers take 11 of the planet's 15 house space - 14 with three more. (The level-9
-- quest 400 once asked for 8 vipers where the level allowed 6 and nobody passed it - 419 only runs
-- after the unlock.) The fight of 412 gets nine vipers instead of six.
--
-- Players on the way: the next quest is the first open one of all levels up to the player's
-- (minimalLevel, orderColumn), so 419 comes up by itself for everybody on L11 or L12 without it.
-- XP already earned under the old values still adds up to 120 on every path, except for players on
-- L12 with 417 and 418 passed (80 XP) and 419 left: 80 + 30 would end below 120 with no quest left,
-- so they get 90 and level up with 419. The server reads XP fresh from the DB on every quest pass.
--
-- Idempotent: does nothing once 419 is in level 11. Then a warm planet restart (quest groups are part
-- of the server game engine config).

DELIMITER //
CREATE OR REPLACE PROCEDURE l11_build_unlocked_vipers()
BEGIN
    DECLARE slq11 INT;
    DECLARE slq12 INT;
    SET slq11 = (SELECT s.id FROM SERVER_LEVEL_QUEST s JOIN LEVEL l ON l.id = s.minimalLevel_id WHERE s.serverGameEngineConfig = 3 AND l.number = 11);
    SET slq12 = (SELECT s.id FROM SERVER_LEVEL_QUEST s JOIN LEVEL l ON l.id = s.minimalLevel_id WHERE s.serverGameEngineConfig = 3 AND l.number = 12);

    IF (SELECT serverLevelQuest FROM SERVER_LEVEL_QUEST_ENTRY WHERE quest_id = 419) = slq11 THEN
        SELECT '419 is in level 11 already - nothing done' AS info;
    ELSE
        -- players first, while 419 is still a level-12 quest
        UPDATE RAZARION_USER u JOIN LEVEL l ON l.id = u.level_id
        SET u.xp = 90
        WHERE l.number = 12
          AND EXISTS (SELECT 1 FROM USER_COMPLETED_QUEST c WHERE c.`razarion-user` = u.id AND c.quest = 417)
          AND EXISTS (SELECT 1 FROM USER_COMPLETED_QUEST c WHERE c.`razarion-user` = u.id AND c.quest = 418)
          AND NOT EXISTS (SELECT 1 FROM USER_COMPLETED_QUEST c WHERE c.`razarion-user` = u.id AND c.quest = 419);
        SELECT ROW_COUNT() AS l12_players_set_to_90_xp;

        -- L11: 405, 419, 412, 413
        UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 3 WHERE serverLevelQuest = slq11 AND quest_id = 413;
        UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 2 WHERE serverLevelQuest = slq11 AND quest_id = 412;
        UPDATE SERVER_LEVEL_QUEST_ENTRY SET serverLevelQuest = slq11, orderColumn = 1 WHERE quest_id = 419;
        UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 0 WHERE serverLevelQuest = slq11 AND quest_id = 405;
        -- L12: 417, 418
        UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 0 WHERE serverLevelQuest = slq12 AND quest_id = 417;
        UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 1 WHERE serverLevelQuest = slq12 AND quest_id = 418;

        UPDATE QUEST SET xp = 30 WHERE id IN (405, 419, 412, 413);
        UPDATE QUEST SET xp = 60 WHERE id IN (417, 418);
    END IF;
END //
DELIMITER ;

CALL l11_build_unlocked_vipers();
DROP PROCEDURE l11_build_unlocked_vipers;

-- check: L11 405/419/412/413 at 30, L12 417/418 at 60, each level 120
SELECT l.number AS lvl, e.orderColumn AS ord, e.quest_id AS quest, q.xp, l.xp2LevelUp
FROM SERVER_LEVEL_QUEST s
    JOIN LEVEL l ON l.id = s.minimalLevel_id
    JOIN SERVER_LEVEL_QUEST_ENTRY e ON e.serverLevelQuest = s.id
    JOIN QUEST q ON q.id = e.quest_id
WHERE s.serverGameEngineConfig = 3 AND l.number IN (11, 12)
ORDER BY l.number, e.orderColumn;
