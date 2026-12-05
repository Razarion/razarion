-- The four (Bot1) Garrison bots of the noob island become four region bots (BotType.REGION), one per
-- cell of the band with four camps each, at the south edge of the band below the extractor camps.
--
-- A camp: a (Bot1) Refinery at the camp centre and a (Bot1) Tesla 7 m north of it (5 m until 2026-12-04, garrison-camps-spacing.sql), between the
-- refinery and the players (spawn spots y 120). Both are fixed; the Tesla reaches 15 m, a viper 10 m, so
-- from the north and the sides the refinery is in reach of the Tesla first, and south of it is the edge
-- of the map (y 0). Created directly, re-pop 20 s, no builder. Realm radius 10 m.
--   - Quest 379 (kill one Tesla) counts the item type, so it is played at these camps: one Tesla each,
--     as before (the garrison's two Teslas stood 32 m apart and fought alone), four per cell instead of
--     two. No quest names the garrison bots or counts a refinery.
--   - No "Camping" state any more (four Badgers after 5 kills, PROD 2026-11-25..12-02: 175 times):
--     a camp whose Tesla and refinery are destroyed is set up anew elsewhere instead (move on, after the
--     20 s re-pop), at least 10 m from anybody's items, so units parked at the old spot find nothing.
-- Camp centres y 5-9 (realms up to y 19), x as the extractor camps; the extractor camps move up to make
-- room (noob-extractor-region-bots.sql: centres y 40-55, realm 20, realms y 20-75) - the spawner puts no
-- camp into another bot's realm. The garrison's realm in the middle of each cell is gone with it, which
-- gave the extractor camps little room. The ground boxes of the garrisons go with them.
--
-- Needs the server version with BotType. Run after noob-extractor-region-bots.sql, then a warm planet
-- restart. Idempotent: does nothing once the old garrisons are gone.

DELIMITER //
CREATE OR REPLACE PROCEDURE noob_garrison_regions()
BEGIN
    DECLARE template INT;
    DECLARE refinery INT;
    DECLARE tesla INT;
    DECLARE cell INT DEFAULT 0;
    DECLARE bot INT;
    DECLARE region INT;
    DECLARE realm INT;
    DECLARE state INT;

    SET template = (SELECT MIN(id) FROM BOT_CONFIG WHERE internalName REGEXP '^\\(Bot1\\) Garrison [0-9]+$');
    IF template IS NULL THEN
        SELECT 'no old garrison left - already converted, nothing done' AS info;
    ELSE
        SET refinery = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = '(Bot1) Refinery');
        SET tesla = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = '(Bot1) Tesla');

        WHILE cell < 4 DO
            INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 0, 10);
            SET realm = LAST_INSERT_ID();
            INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (NULL, NULL, NULL);
            SET region = LAST_INSERT_ID();
            INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
            VALUES (region, cell * 315 + 25, 5, 0), (region, cell * 315 + 290, 5, 1),
                   (region, cell * 315 + 290, 9, 2), (region, cell * 315 + 25, 9, 3);

            INSERT INTO BOT_CONFIG (actionDelay, autoAttack, internalName, name, npc, realm_id, groundBoxEnabled, noBoxDrop, auxiliaryId,
                                    type, campRegion_id, campCount, campClearance, campMoveOn)
            SELECT actionDelay, autoAttack, CONCAT('(Bot1) Garrison cell ', cell + 1), name, npc, realm, 0, noBoxDrop, 0,
                   'REGION', region, 4, 10, 1
            FROM BOT_CONFIG WHERE id = template;
            SET bot = LAST_INSERT_ID();
            INSERT INTO SERVER_GAME_ENGINE_BOT_CONFIG (serverGameEngineId, botConfigId) VALUES (3, bot);

            INSERT INTO BOT_CONFIG_ENRAGEMENT_STATE_CONFIG (enrageUpKills, botConfig, internalName) VALUES (NULL, bot, 'Normal');
            SET state = LAST_INSERT_ID();
            INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 0, 1);
            INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
                                             baseItemTypeEntity_id, place_id, botEnragementStateConfig, internalName, placeNearCenter)
            VALUES (0, 1, 1, 0, 0, 0, 20000, refinery, LAST_INSERT_ID(), state, 'Refinery', 1);
            INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 7, 1);
            INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
                                             baseItemTypeEntity_id, place_id, botEnragementStateConfig, internalName, placeNearCenter)
            VALUES (0, 1, 1, 0, 0, 0, 20000, tesla, LAST_INSERT_ID(), state, 'Tesla', 1);
            SET cell = cell + 1;
        END WHILE;

        CALL noob_garrison_drop_old();
    END IF;
END //

-- the four old garrisons with everything that is theirs
CREATE OR REPLACE PROCEDURE noob_garrison_drop_old()
BEGIN
    CREATE TEMPORARY TABLE garrison_old AS
    SELECT id, realm_id FROM BOT_CONFIG WHERE internalName REGEXP '^\\(Bot1\\) Garrison [0-9]+$';
    CREATE TEMPORARY TABLE garrison_old_places AS
    SELECT i.place_id AS id FROM BOT_CONFIG_BOT_ITEM i
        JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    WHERE e.botConfig IN (SELECT id FROM garrison_old) AND i.place_id IS NOT NULL
    UNION
    SELECT i.spreadPlace_id FROM BOT_CONFIG_BOT_ITEM i
        JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    WHERE e.botConfig IN (SELECT id FROM garrison_old) AND i.spreadPlace_id IS NOT NULL
    UNION SELECT realm_id FROM garrison_old WHERE realm_id IS NOT NULL;
    DELETE FROM QUEST_COMPARISON_BOT WHERE botConfig IN (SELECT id FROM garrison_old);
    DELETE FROM SERVER_GAME_ENGINE_BOT_CONFIG WHERE botConfigId IN (SELECT id FROM garrison_old);
    DELETE i FROM BOT_CONFIG_BOT_ITEM i
        JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    WHERE e.botConfig IN (SELECT id FROM garrison_old);
    DELETE FROM BOT_CONFIG_ENRAGEMENT_STATE_CONFIG WHERE botConfig IN (SELECT id FROM garrison_old);
    DELETE FROM BOT_CONFIG_GROUND_BOX_POSITIONS WHERE OWNER_ID IN (SELECT id FROM garrison_old);
    DELETE FROM BOT_CONFIG_GROUND_BOX_SLOPES WHERE botConfig IN (SELECT id FROM garrison_old);
    DELETE FROM BOT_CONFIG WHERE id IN (SELECT id FROM garrison_old);
    DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID IN (SELECT id FROM garrison_old_places);
    DELETE FROM PLACE_CONFIG WHERE id IN (SELECT id FROM garrison_old_places);
    DROP TEMPORARY TABLE garrison_old_places;
    DROP TEMPORARY TABLE garrison_old;
END //
DELIMITER ;

CALL noob_garrison_regions();
DROP PROCEDURE noob_garrison_regions;
DROP PROCEDURE noob_garrison_drop_old;

-- check
SELECT b.id, b.internalName, b.name, b.type, b.campCount, b.campClearance, b.campMoveOn + 0 AS moveOn, r.radius AS realm,
       (SELECT GROUP_CONCAT(CONCAT(p.x, '/', p.y) ORDER BY p.orderColumn) FROM PLACE_CONFIG_POSITION_POLYGON p WHERE p.OWNER_ID = b.campRegion_id) AS campRegion
FROM BOT_CONFIG b JOIN PLACE_CONFIG r ON r.id = b.realm_id WHERE b.internalName LIKE '(Bot1) Garrison%' ORDER BY b.id;
SELECT e.botConfig, e.internalName AS state, e.enrageUpKills, t.internalName AS type, i.count, i.rePopTime, p.x, p.y, p.radius
FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    JOIN BOT_CONFIG b ON b.id = e.botConfig
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
    LEFT JOIN PLACE_CONFIG p ON p.id = i.place_id
WHERE b.internalName = '(Bot1) Garrison cell 1' ORDER BY i.id;
