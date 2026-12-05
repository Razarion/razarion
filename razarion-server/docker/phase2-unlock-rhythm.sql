-- Phase 2, levels 12-16: the unlock rhythm of docs/game-design/phase-2-plan.md §0.5 / §0.1.
-- Runs after l11-build-unlocked-vipers.sql (419 in level 11) and q412-spire-camps.sql.
--
-- The player learns twice that a box brings a crystal and a crystal more Vipers (L11 +3 to nine, L12 +3 to
-- twelve and a fight at new Viper camps); the House comes in L14, where Dockyard and six Hydras no longer
-- fit next to the Vipers - quest 435 "6 Hydras" passed for 28 % on PROD 2026-10-04..12-02 with too little
-- house space and no quest for the Hydra unlock it needs. A second House answers the same wall in L16.
--
--   planet house space 15 -> 20 (Phase 1 is not affected: its item limits cap an army at 12 units)
--   unlocks: Viper +3 L13 -> L12, House L12 -> L14, House +1 L17 -> L16
--   L12: 417 unlock (30) -> new 12 Vipers (30) -> new kill 6 (60) - any enemy item counts, the Viper camps are
--        the target the tip leads to
--   L14: new unlock (10) -> new unlock (10) -> 418 House (20) -> 435 (20) -> 436 (40) -> 437 (20)
--   L16: new unlock (10) -> new unlock (10) -> new 2 Houses (20) -> 453 (30) -> 454 (60) -> 455 (30)
-- Two unlock quests of one unlock each instead of one of two: an UNLOCKED quest only counts unlocks
-- made while it runs, and one that finds nothing left to unlock is passed by the server
-- (ServerLevelQuestService.isUnfulfillableUnlockQuest) - a "2 unlocks" quest would hang for a player who
-- unlocked the House earlier.
--
-- New region bot "(Bot2) Viper camps": 4 camps of 3 (Bot1) Vipers in the lowland north of the landing, the
-- strip of the Uplink camps (camp centres x 20-600, y 375-430; the spawner keeps the realms of both apart -
-- 10 of 10 camps placed in 6 warm restarts), realm 20, clearance 15, moving on when emptied (Vipers back
-- after 60 s). The bases of L11/L12 players stand at x 0-400, y 300-400 (PROD 2026-12-02), so the camps are
-- 50-150 m away; first placed at y 660-740 behind the hills, 350 m off, the way led through the Uplink camps.
-- A bot Viper has the player's 10 HP and damage (5 a second, range 10). Kill 6 = two camps. Local fight test 2026-12-02:
-- 10 Vipers ordered to attack together empty a camp in 8 s losing 1, the next one losing 2 more.
-- REMOVED 2026-12-04 by drop-viper-camps.sql (run it after this script): no player killed there for quest
-- 492, the Uplink camps and Spire outposts gave the kills, and the camps shot level-10 players on their way.
--
-- Players on the way (levels 11 and up):
--   - quests that left a level they have not finished are taken off their completed list so they come
--     again where they are now (418 House for players below L14 - it passes at once if the House
--     stands, it counts existing ones; 417 for players on L12 who have not unlocked the Vipers),
--   - new quests of levels below the player's are marked as passed,
--   - XP on the player's own level is set so that the open quests up to that level add up to its
--     xp2LevelUp, and an active quest that is passed now or belongs to a higher level is dropped (the
--     server activates the first open one on the next connect).
-- Idempotent: does nothing once the bot exists. Then a warm planet restart.

DELIMITER //
CREATE OR REPLACE PROCEDURE phase2_new_quest(IN trig VARCHAR(64), IN cnt INT, IN incl INT, IN itemType INT, IN typeCnt INT,
                                             IN xpValue INT, IN tip VARCHAR(32), IN actor INT, IN grp INT, IN name VARCHAR(255), OUT questId INT)
BEGIN
    INSERT INTO QUEST_COMPARISON (count, time, placeConfig_id, includeExisting, startRegionId) VALUES (cnt, NULL, NULL, incl, NULL);
    SET @cmp = LAST_INSERT_ID();
    IF itemType IS NOT NULL THEN
        INSERT INTO QUEST_COMPARISON_BASE_ITEM (ComparisonConfigEntity_id, typeCount, baseItemTypeEntityId) VALUES (@cmp, typeCnt, itemType);
    END IF;
    INSERT INTO QUEST_CONDITION (conditionTrigger, comparisonConfig_id) VALUES (trig, @cmp);
    INSERT INTO QUEST (crystal, internalName, razarion, xp, conditionConfigEntity_id, tipString, tipActorItemType_id, tipGroup, switchable)
    VALUES (0, name, 0, xpValue, LAST_INSERT_ID(), tip, actor, grp, 1);
    SET questId = LAST_INSERT_ID();
END //

CREATE OR REPLACE PROCEDURE phase2_unlock_rhythm()
BEGIN
    DECLARE l11 INT; DECLARE l12 INT; DECLARE l13 INT; DECLARE l14 INT; DECLARE l16 INT; DECLARE l17 INT;
    DECLARE slq12 INT; DECLARE slq14 INT; DECLARE slq16 INT;
    DECLARE viper INT; DECLARE house INT; DECLARE factory INT; DECLARE builder INT; DECLARE botViper INT;
    DECLARE bot INT; DECLARE realm INT; DECLARE region INT; DECLARE state INT;
    DECLARE qa INT; DECLARE qb INT; DECLARE qc1 INT; DECLARE qc2 INT; DECLARE qd1 INT; DECLARE qd2 INT; DECLARE qe INT;

    IF (SELECT COUNT(*) FROM BOT_CONFIG WHERE internalName = '(Bot2) Viper camps') > 0 THEN
        SELECT '(Bot2) Viper camps exists - already done, nothing changed' AS info;
    ELSEIF (SELECT l.number FROM SERVER_LEVEL_QUEST_ENTRY e JOIN SERVER_LEVEL_QUEST s ON s.id = e.serverLevelQuest JOIN LEVEL l ON l.id = s.minimalLevel_id WHERE e.quest_id = 419) <> 11 THEN
        SELECT 'run l11-build-unlocked-vipers.sql first (419 is not in level 11) - nothing changed' AS info;
    ELSE
        SET l11 = (SELECT id FROM LEVEL WHERE number = 11);
        SET l12 = (SELECT id FROM LEVEL WHERE number = 12);
        SET l13 = (SELECT id FROM LEVEL WHERE number = 13);
        SET l14 = (SELECT id FROM LEVEL WHERE number = 14);
        SET l16 = (SELECT id FROM LEVEL WHERE number = 16);
        SET l17 = (SELECT id FROM LEVEL WHERE number = 17);
        SET slq12 = (SELECT id FROM SERVER_LEVEL_QUEST WHERE serverGameEngineConfig = 3 AND minimalLevel_id = l12);
        SET slq14 = (SELECT id FROM SERVER_LEVEL_QUEST WHERE serverGameEngineConfig = 3 AND minimalLevel_id = l14);
        SET slq16 = (SELECT id FROM SERVER_LEVEL_QUEST WHERE serverGameEngineConfig = 3 AND minimalLevel_id = l16);
        SET viper = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = 'Viper');
        SET house = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = 'House');
        SET factory = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = 'Factory');
        SET builder = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = 'Builder');
        SET botViper = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = '(Bot1) Viper');

        -- ------------------------------------------------------------ house space and unlocks
        UPDATE PLANET SET houseSpace = 20 WHERE houseSpace = 15;
        UPDATE LEVEL_UNLOCK SET level = l12 WHERE level = l13 AND baseItemType_id = viper;
        UPDATE LEVEL_UNLOCK SET level = l14 WHERE level = l12 AND baseItemType_id = house;
        UPDATE LEVEL_UNLOCK SET level = l16 WHERE level = l17 AND baseItemType_id = house;

        -- ------------------------------------------------------------ the Viper camps
        INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 0, 20);
        SET realm = LAST_INSERT_ID();
        INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (NULL, NULL, NULL);
        SET region = LAST_INSERT_ID();
        INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
        VALUES (region, 20, 375, 0), (region, 600, 375, 1), (region, 600, 430, 2), (region, 20, 430, 3);
        INSERT INTO BOT_CONFIG (actionDelay, autoAttack, internalName, name, npc, realm_id, groundBoxEnabled, noBoxDrop, auxiliaryId,
                                type, campRegion_id, campCount, campClearance, campMoveOn)
        SELECT actionDelay, 1, '(Bot2) Viper camps', 'Viper camp', npc, realm, 0, 0, 0, 'REGION', region, 4, 15, 1
        FROM BOT_CONFIG WHERE internalName IN ('(Bot2) Uplink camps', '(Bot2) Spire camps');
        SET bot = LAST_INSERT_ID();
        INSERT INTO SERVER_GAME_ENGINE_BOT_CONFIG (serverGameEngineId, botConfigId) VALUES (3, bot);
        INSERT INTO BOT_CONFIG_ENRAGEMENT_STATE_CONFIG (enrageUpKills, botConfig, internalName) VALUES (NULL, bot, 'Normal');
        SET state = LAST_INSERT_ID();
        INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 0, 6);
        INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
                                         baseItemTypeEntity_id, place_id, botEnragementStateConfig, internalName, placeNearCenter)
        VALUES (0, 3, 1, 1, 0, 0, 60000, botViper, LAST_INSERT_ID(), state, 'Vipers', 1);

        -- ------------------------------------------------------------ quests
        CALL phase2_new_quest('SYNC_ITEM_CREATED', NULL, 1, viper, 12, 30, 'FABRICATE', factory, 0, 'L12 Build 12 Vipers', qa);
        CALL phase2_new_quest('SYNC_ITEM_KILLED', 6, 0, NULL, NULL, 60, 'ATTACK', viper, 1, 'L12 Kill 6', qb);
        CALL phase2_new_quest('UNLOCKED', 1, 0, NULL, NULL, 10, 'UNLOCK', viper, 0, 'L14 Unlock 1', qc1);
        CALL phase2_new_quest('UNLOCKED', 1, 0, NULL, NULL, 10, 'UNLOCK', viper, 0, 'L14 Unlock 2', qc2);
        CALL phase2_new_quest('UNLOCKED', 1, 0, NULL, NULL, 10, 'UNLOCK', viper, 0, 'L16 Unlock 1', qd1);
        CALL phase2_new_quest('UNLOCKED', 1, 0, NULL, NULL, 10, 'UNLOCK', viper, 0, 'L16 Unlock 2', qd2);
        CALL phase2_new_quest('SYNC_ITEM_CREATED', NULL, 1, house, 2, 20, 'BUILD', builder, 0, 'L16 Build 2 Houses', qe);

        -- L12: 417, 12 Vipers, kill 6
        UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = 0 WHERE serverLevelQuest = slq12 AND quest_id = 417;
        DELETE FROM SERVER_LEVEL_QUEST_ENTRY WHERE serverLevelQuest = slq12 AND quest_id = 418;
        INSERT INTO SERVER_LEVEL_QUEST_ENTRY (orderColumn, quest_id, serverLevelQuest) VALUES (1, qa, slq12), (2, qb, slq12);
        -- L14: unlock, unlock, 418 House, 435, 436, 437
        UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = orderColumn + 3 WHERE serverLevelQuest = slq14;
        INSERT INTO SERVER_LEVEL_QUEST_ENTRY (orderColumn, quest_id, serverLevelQuest) VALUES (0, qc1, slq14), (1, qc2, slq14), (2, 418, slq14);
        -- L16: unlock, unlock, 2 Houses, 453, 454, 455
        UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = orderColumn + 3 WHERE serverLevelQuest = slq16;
        INSERT INTO SERVER_LEVEL_QUEST_ENTRY (orderColumn, quest_id, serverLevelQuest) VALUES (0, qd1, slq16), (1, qd2, slq16), (2, qe, slq16);

        UPDATE QUEST SET xp = 30 WHERE id = 417;
        UPDATE QUEST SET xp = 20 WHERE id IN (418, 435, 437);
        UPDATE QUEST SET xp = 40 WHERE id = 436;
        UPDATE QUEST SET xp = 30 WHERE id IN (453, 455);
        UPDATE QUEST SET xp = 60 WHERE id = 454;

        -- ------------------------------------------------------------ players on the way
        CREATE TEMPORARY TABLE ph2_users AS
        SELECT u.id, l.number AS lvl, l.xp2LevelUp FROM RAZARION_USER u JOIN LEVEL l ON l.id = u.level_id WHERE l.number >= 11;

        -- quests that left a level the player has not finished come again where he is
        DELETE c FROM USER_COMPLETED_QUEST c JOIN ph2_users u ON u.id = c.`razarion-user` WHERE c.quest = 418 AND u.lvl < 14;
        DELETE c FROM USER_COMPLETED_QUEST c JOIN ph2_users u ON u.id = c.`razarion-user`
        WHERE c.quest = 417 AND u.lvl = 12
          AND NOT EXISTS (SELECT 1 FROM USER_UNLOCKED x JOIN LEVEL_UNLOCK lu ON lu.id = x.levelUnlockEntity
                          WHERE x.`razarion-user` = u.id AND lu.level = l12 AND lu.baseItemType_id = viper);
        -- new quests below the player's level count as passed
        INSERT INTO USER_COMPLETED_QUEST (quest, `razarion-user`) SELECT qa, id FROM ph2_users WHERE lvl >= 13;
        INSERT INTO USER_COMPLETED_QUEST (quest, `razarion-user`) SELECT qb, id FROM ph2_users WHERE lvl >= 13;
        INSERT INTO USER_COMPLETED_QUEST (quest, `razarion-user`) SELECT qc1, id FROM ph2_users WHERE lvl >= 15;
        INSERT INTO USER_COMPLETED_QUEST (quest, `razarion-user`) SELECT qc2, id FROM ph2_users WHERE lvl >= 15;
        INSERT INTO USER_COMPLETED_QUEST (quest, `razarion-user`) SELECT qd1, id FROM ph2_users WHERE lvl >= 17;
        INSERT INTO USER_COMPLETED_QUEST (quest, `razarion-user`) SELECT qd2, id FROM ph2_users WHERE lvl >= 17;
        INSERT INTO USER_COMPLETED_QUEST (quest, `razarion-user`) SELECT qe, id FROM ph2_users WHERE lvl >= 17;

        -- XP on the own level: what the open quests up to it leave to xp2LevelUp (levels 11-16 changed)
        UPDATE RAZARION_USER r JOIN ph2_users u ON u.id = r.id
        SET r.xp = GREATEST(0, u.xp2LevelUp - (
            SELECT IFNULL(SUM(q.xp), 0) FROM SERVER_LEVEL_QUEST s
                JOIN LEVEL l ON l.id = s.minimalLevel_id
                JOIN SERVER_LEVEL_QUEST_ENTRY e ON e.serverLevelQuest = s.id
                JOIN QUEST q ON q.id = e.quest_id
            WHERE s.serverGameEngineConfig = 3 AND l.number <= u.lvl
              AND NOT EXISTS (SELECT 1 FROM USER_COMPLETED_QUEST c WHERE c.`razarion-user` = u.id AND c.quest = q.id)))
        WHERE u.lvl BETWEEN 11 AND 16;
        SELECT ROW_COUNT() AS players_xp_recalculated;

        -- an active quest that is passed now or lies above the player's level is dropped
        UPDATE RAZARION_USER r JOIN ph2_users u ON u.id = r.id
        SET r.activeQuest_id = NULL
        WHERE r.activeQuest_id IS NOT NULL
          AND (EXISTS (SELECT 1 FROM USER_COMPLETED_QUEST c WHERE c.`razarion-user` = u.id AND c.quest = r.activeQuest_id)
               OR (SELECT l.number FROM SERVER_LEVEL_QUEST_ENTRY e JOIN SERVER_LEVEL_QUEST s ON s.id = e.serverLevelQuest
                       JOIN LEVEL l ON l.id = s.minimalLevel_id
                   WHERE e.quest_id = r.activeQuest_id AND s.serverGameEngineConfig = 3) > u.lvl);
        SELECT ROW_COUNT() AS active_quests_dropped;
        DROP TEMPORARY TABLE ph2_users;
    END IF;
END //
DELIMITER ;

CALL phase2_unlock_rhythm();
DROP PROCEDURE phase2_unlock_rhythm;
DROP PROCEDURE phase2_new_quest;

-- ------------------------------------------------------------ check
SELECT l.number AS lvl, e.orderColumn AS ord, e.quest_id AS quest, q.internalName, q.xp, l.xp2LevelUp
FROM SERVER_LEVEL_QUEST s JOIN LEVEL l ON l.id = s.minimalLevel_id
    JOIN SERVER_LEVEL_QUEST_ENTRY e ON e.serverLevelQuest = s.id JOIN QUEST q ON q.id = e.quest_id
WHERE s.serverGameEngineConfig = 3 AND l.number BETWEEN 11 AND 17 ORDER BY l.number, e.orderColumn;
SELECT l.number AS lvl, GROUP_CONCAT(q.xp) AS xp, SUM(q.xp) AS sumXp, l.xp2LevelUp
FROM SERVER_LEVEL_QUEST s JOIN LEVEL l ON l.id = s.minimalLevel_id
    JOIN SERVER_LEVEL_QUEST_ENTRY e ON e.serverLevelQuest = s.id JOIN QUEST q ON q.id = e.quest_id
WHERE s.serverGameEngineConfig = 3 AND l.number BETWEEN 11 AND 17 GROUP BY l.number ORDER BY l.number;
SELECT l.number AS lvl, t.internalName AS unlocks, u.baseItemTypeCount AS count, u.crystalCost
FROM LEVEL_UNLOCK u JOIN LEVEL l ON l.id = u.level JOIN BASE_ITEM_TYPE t ON t.id = u.baseItemType_id
WHERE l.number BETWEEN 11 AND 17 ORDER BY l.number, u.id;
SELECT id, houseSpace FROM PLANET;
