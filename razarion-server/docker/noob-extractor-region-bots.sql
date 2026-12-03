-- The twelve (Bot1) Extractor bots of the noob island become four region bots (BotType.REGION), one per
-- cell of the band with four camps each (three before), one config per cell instead of a copy per camp
-- (noob-band-config.mjs made the copies).
--
-- A camp is the normal state of (Bot1) Extractor 1, with its realm and places relative to the camp
-- centre: realm radius 20 (24 before), the extractor nearest to the centre within 14 m (18 before; out
-- of enemy weapon reach when it comes back, BotItemContainer.getPosition).
--   - no clearance: the extractor is the first target of a new player and belongs next to him, so
--     the camps do not keep away from the bases;
--   - no moving on: a camp is the extractor alone, so every kill would empty it. The extractor comes
--     back after 20 s where the camp stands.
--   - no rage states any more (Rage 1 a Tesla after 5 kills, Rage 2 four Badgers after 3 more): PROD
--     2026-11-25..12-02 had no single BOT_ENRAGE_UP of an extractor (garrison 175, platform 103) - since
--     the extractor comes back out of reach nobody camps there. They would only go off once a camp's
--     realm reaches a base, and then put four Badgers before a level-1 player, for good: a bot calms
--     down only when no intruder is left in its realm, and a base never leaves.
-- The camps no longer stand at fixed spots (x0+45/40, x0+100/32, x0+265/40) but spread evenly over the
-- strip south of the Razarion field, camp centres y 40-55: realms y 20-75, the extractor stands at
-- y 69 at most, before the field (y 77-100) and ~40 m from the spawn spots (y 120, radius 12); below
-- them, y 0-22, the garrison camps (noob-garrison-region-bots.sql, run after this one); and they are
-- placed anew at every planet restart. The land was levelled under
-- the old spots for the ground boxes they no longer have; the extractor carries a ground decal. No quest
-- names these bots - the Phase-1 quests count item types.
--
-- Needs the server version with BotType. Idempotent: does nothing once bot 1599 is gone.

DELIMITER //
CREATE OR REPLACE PROCEDURE noob_extractor_regions()
BEGIN
    DECLARE template INT DEFAULT 1599;
    DECLARE cx DOUBLE;
    DECLARE cy DOUBLE;
    DECLARE cell INT DEFAULT 0;
    DECLARE bot INT;
    DECLARE region INT;
    DECLARE realm INT;

    IF (SELECT COUNT(*) FROM BOT_CONFIG WHERE id = template) = 0 THEN
        SELECT 'bot 1599 is gone - already converted, nothing done' AS info;
    ELSE
        SELECT r.x, r.y INTO cx, cy FROM BOT_CONFIG b JOIN PLACE_CONFIG r ON r.id = b.realm_id WHERE b.id = template;

        WHILE cell < 4 DO
            -- realm: the template's, around 0/0
            INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 0, 20);
            SET realm = LAST_INSERT_ID();
            -- region: the strip of this cell (cells are 315 m wide)
            INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (NULL, NULL, NULL);
            SET region = LAST_INSERT_ID();
            INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
            VALUES (region, cell * 315 + 25, 40, 0), (region, cell * 315 + 290, 40, 1),
                   (region, cell * 315 + 290, 55, 2), (region, cell * 315 + 25, 55, 3);

            INSERT INTO BOT_CONFIG (actionDelay, autoAttack, internalName, name, npc, realm_id, groundBoxEnabled, noBoxDrop, auxiliaryId,
                                    type, campRegion_id, campCount, campClearance, campMoveOn)
            SELECT actionDelay, autoAttack, CONCAT('(Bot1) Extractor cell ', cell + 1), name, npc, realm, 0, noBoxDrop, 0,
                   'REGION', region, 4, NULL, 0
            FROM BOT_CONFIG WHERE id = template;
            SET bot = LAST_INSERT_ID();
            INSERT INTO SERVER_GAME_ENGINE_BOT_CONFIG (serverGameEngineId, botConfigId) VALUES (3, bot);

            CALL noob_extractor_copy_states(template, bot, cx, cy);
            SET cell = cell + 1;
        END WHILE;

        CALL noob_extractor_drop_old();
    END IF;
END //

-- the normal state (the first) and its items, places moved from the template's realm centre to 0/0;
-- no enragement
CREATE OR REPLACE PROCEDURE noob_extractor_copy_states(IN template INT, IN bot INT, IN cx DOUBLE, IN cy DOUBLE)
BEGIN
    DECLARE done INT DEFAULT 0;
    DECLARE state INT;
    DECLARE newState INT;
    DECLARE states CURSOR FOR SELECT id FROM BOT_CONFIG_ENRAGEMENT_STATE_CONFIG WHERE botConfig = template ORDER BY id LIMIT 1;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = 1;
    OPEN states;
    copy_states: LOOP
        FETCH states INTO state;
        IF done THEN
            LEAVE copy_states;
        END IF;
        INSERT INTO BOT_CONFIG_ENRAGEMENT_STATE_CONFIG (enrageUpKills, name, botConfig, internalName)
        SELECT NULL, name, bot, internalName FROM BOT_CONFIG_ENRAGEMENT_STATE_CONFIG WHERE id = state;
        SET newState = LAST_INSERT_ID();
        CALL noob_extractor_copy_items(state, newState, cx, cy);
    END LOOP;
    CLOSE states;
END //

CREATE OR REPLACE PROCEDURE noob_extractor_copy_items(IN state INT, IN newState INT, IN cx DOUBLE, IN cy DOUBLE)
BEGIN
    DECLARE done INT DEFAULT 0;
    DECLARE item INT;
    DECLARE place INT;
    DECLARE newPlace INT;
    DECLARE items CURSOR FOR SELECT id, place_id FROM BOT_CONFIG_BOT_ITEM WHERE botEnragementStateConfig = state ORDER BY id;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = 1;
    OPEN items;
    copy_items: LOOP
        FETCH items INTO item, place;
        IF done THEN
            LEAVE copy_items;
        END IF;
        SET newPlace = NULL;
        IF place IS NOT NULL THEN
            INSERT INTO PLACE_CONFIG (x, y, radius) SELECT ROUND(x - cx, 2), ROUND(y - cy, 2), LEAST(radius, 14) FROM PLACE_CONFIG WHERE id = place;
            SET newPlace = LAST_INSERT_ID();
        END IF;
        INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, idleTtl, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
                                         baseItemTypeEntity_id, place_id, botEnragementStateConfig, internalName, spreadPlace_id, placeNearCenter)
        SELECT angle, count, createDirectly, idleTtl, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
               baseItemTypeEntity_id, newPlace, newState, internalName, NULL, placeNearCenter
        FROM BOT_CONFIG_BOT_ITEM WHERE id = item;
    END LOOP;
    CLOSE items;
END //

-- the twelve old bots with everything that is theirs
CREATE OR REPLACE PROCEDURE noob_extractor_drop_old()
BEGIN
    CREATE TEMPORARY TABLE noob_old AS
    SELECT id, realm_id FROM BOT_CONFIG WHERE internalName REGEXP '^\\(Bot1\\) Extractor [0-9]+$';
    CREATE TEMPORARY TABLE noob_old_places AS
    SELECT i.place_id AS id FROM BOT_CONFIG_BOT_ITEM i
        JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    WHERE e.botConfig IN (SELECT id FROM noob_old) AND i.place_id IS NOT NULL
    UNION
    SELECT i.spreadPlace_id FROM BOT_CONFIG_BOT_ITEM i
        JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    WHERE e.botConfig IN (SELECT id FROM noob_old) AND i.spreadPlace_id IS NOT NULL
    UNION SELECT realm_id FROM noob_old WHERE realm_id IS NOT NULL;
    DELETE FROM QUEST_COMPARISON_BOT WHERE botConfig IN (SELECT id FROM noob_old);
    DELETE FROM SERVER_GAME_ENGINE_BOT_CONFIG WHERE botConfigId IN (SELECT id FROM noob_old);
    DELETE i FROM BOT_CONFIG_BOT_ITEM i
        JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    WHERE e.botConfig IN (SELECT id FROM noob_old);
    DELETE FROM BOT_CONFIG_ENRAGEMENT_STATE_CONFIG WHERE botConfig IN (SELECT id FROM noob_old);
    DELETE FROM BOT_CONFIG_GROUND_BOX_POSITIONS WHERE OWNER_ID IN (SELECT id FROM noob_old);
    DELETE FROM BOT_CONFIG WHERE id IN (SELECT id FROM noob_old);
    DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID IN (SELECT id FROM noob_old_places);
    DELETE FROM PLACE_CONFIG WHERE id IN (SELECT id FROM noob_old_places);
    DROP TEMPORARY TABLE noob_old_places;
    DROP TEMPORARY TABLE noob_old;
END //
DELIMITER ;

CALL noob_extractor_regions();
DROP PROCEDURE noob_extractor_regions;
DROP PROCEDURE noob_extractor_copy_states;
DROP PROCEDURE noob_extractor_copy_items;
DROP PROCEDURE noob_extractor_drop_old;

-- check
SELECT b.id, b.internalName, b.name, b.type, b.campCount, b.campClearance, b.campMoveOn + 0 AS moveOn,
       (SELECT GROUP_CONCAT(CONCAT(p.x, '/', p.y) ORDER BY p.orderColumn) FROM PLACE_CONFIG_POSITION_POLYGON p WHERE p.OWNER_ID = b.campRegion_id) AS campRegion
FROM BOT_CONFIG b WHERE b.internalName LIKE '(Bot1) Extractor%' ORDER BY b.id;
SELECT e.botConfig, e.internalName AS state, e.enrageUpKills, t.internalName AS type, i.count, i.rePopTime, p.x, p.y, p.radius
FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    JOIN BOT_CONFIG b ON b.id = e.botConfig
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
    LEFT JOIN PLACE_CONFIG p ON p.id = i.place_id
WHERE b.internalName = '(Bot1) Extractor cell 1' ORDER BY e.id, i.id;
