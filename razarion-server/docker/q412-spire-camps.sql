-- Quest 412 (level 11, three kills) is played at six Uplink camps of a region bot (BotType.REGION,
-- BotCampSpawner) spread over the lowland north of the river, instead of at the two outposts 1607 and
-- 1663. The outposts stay as they are (quest 403, kill one Spire, counts any Spire and goes on there).
--
-- The target in the middle of a camp is a building type of its own, "(Bot2) Uplink" (RazCore's comms
-- station, 25 HP, unarmed, no box drop), created here as a copy of the (Bot2) Spire: with the Spire
-- itself the camps looked like the Spire outposts, counted for quest 403 (L10, any Spire) and 462 (L18),
-- and dropped a crystal box at every kill (dropBoxPossibility 1) - an endless crystal source at six camps
-- that re-pop and move on. Its 3D model is the node "Uplink" of the scene GLB (GltfEntity 1, replaces the
-- unused cannon turret "Tower1" there); upload the GLB and create its MODEL_3D row before this script, else
-- the type takes Tower1's model row.
--
-- A camp: realm radius 24 m around the camp centre, one Uplink (25 HP, unarmed) in the middle and one
-- (Bot1) Tesla 8 m west and one 8 m east of it (30 HP, 6 damage every 2 s, reach 15 m - farther than
-- the viper's 10). Created directly, no builder, no factory. Three targets, the three kills of the quest.
-- Realm and item places are relative to the camp centre.
--   - Camps go where no item of anybody stands within the realm and 15 m around it, spread evenly.
--   - A camp whose items are all destroyed is set up anew elsewhere after 90 s (the Teslas' re-pop), so
--     guards left behind no longer empty it for good. At the outposts they shot every respawn at once,
--     and units standing on the 2 m spot of a Spire blocked its rebuild (~200 "Can not find free place"
--     a day). Until then an Uplink comes back after 60 s, out of enemy weapon reach if there is room.
--   - The Teslas stand 8 m from the Uplink (14 m until 2026-12-02, spire-camps-teslas-closer.sql), so the
--     camp reads as one guarded station; 16 m apart with a reach of 15 m they mostly fight together.
--     Local fight test 2026-12-02 at 8 m: 9 Vipers (L11 has nine since quest 419) empty a camp in 11 s
--     losing 1, 6 Vipers lose 2. At 14 m (test 2026-11-30, vipers ordered to attack from 38 m, the next target ordered when one
--     falls: 6 vipers empty the camp losing 1, 4 losing 2, 3 lose all after the first Tesla. Both Teslas
--     side by side: 6 vipers lost 4, 4 and 3 lost all. Quest 400 has every player build 6.
-- Camp region: x 20-600, y 380-425 (camp centres), the strip between the factories (y 340-370 at quest
-- 412, 64 bases 2026-11-01..29) and the plateau edge.
--
-- The bot was called "(Bot2) Spire camps" until 2026-12-04; a run under that name is replaced as well.
--
-- Needs the server version with BotType (columns type/campRegion_id/campCount/campClearance/campMoveOn
-- come from Hibernate ddl-auto=update): deploy first, then this, then a warm planet restart. Idempotent.

-- ---------------------------------------------------------------- remove a previous run
CREATE TEMPORARY TABLE q412_gone AS
SELECT id, realm_id, campRegion_id FROM BOT_CONFIG WHERE internalName IN ('(Bot2) Uplink camps', '(Bot2) Spire camps') AND type = 'REGION';
CREATE TEMPORARY TABLE q412_gone_places AS
SELECT i.place_id AS id FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
WHERE e.botConfig IN (SELECT id FROM q412_gone) AND i.place_id IS NOT NULL
UNION SELECT realm_id FROM q412_gone WHERE realm_id IS NOT NULL
UNION SELECT campRegion_id FROM q412_gone WHERE campRegion_id IS NOT NULL;
DELETE FROM QUEST_COMPARISON_BOT WHERE botConfig IN (SELECT id FROM q412_gone);
DELETE FROM SERVER_GAME_ENGINE_BOT_CONFIG WHERE botConfigId IN (SELECT id FROM q412_gone);
DELETE i FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
WHERE e.botConfig IN (SELECT id FROM q412_gone);
DELETE FROM BOT_CONFIG_ENRAGEMENT_STATE_CONFIG WHERE botConfig IN (SELECT id FROM q412_gone);
DELETE FROM BOT_CONFIG WHERE id IN (SELECT id FROM q412_gone);
DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID IN (SELECT id FROM q412_gone_places);
DELETE FROM PLACE_CONFIG WHERE id IN (SELECT id FROM q412_gone_places);
DROP TEMPORARY TABLE q412_gone_places;
DROP TEMPORARY TABLE q412_gone;

-- ---------------------------------------------------------------- the region bot
-- Shown to the players as "Uplink" (until 2026-12-04 as "Spire", the outposts' name).
SELECT actionDelay, autoAttack, 'Uplink', npc INTO @actionDelay, @autoAttack, @name, @npc FROM BOT_CONFIG WHERE id = 1607;
SET @spire = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = '(Bot2) Spire');
-- the Uplink: a copy of the Spire with its own name and no box drop (once; a later run keeps it)
SET @cols = (SELECT GROUP_CONCAT(CONCAT('`', COLUMN_NAME, '`') ORDER BY ORDINAL_POSITION) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'BASE_ITEM_TYPE'
               AND COLUMN_NAME NOT IN ('id', 'internalName', 'name', 'model3DEntity_id', 'dropBoxPossibility', 'dropBoxItemTypeEntity_id'));
-- its own model (node 'Uplink' of the scene GLB, from 2026-12-02), else the unused Tower1 until it is uploaded
SET @tower1 = COALESCE((SELECT MIN(id) FROM MODEL_3D WHERE gltfName = 'Uplink'), (SELECT MIN(id) FROM MODEL_3D WHERE internalName = 'Tower1'));
SET @sql = IF((SELECT COUNT(*) FROM BASE_ITEM_TYPE WHERE internalName = '(Bot2) Uplink') = 0,
    CONCAT('INSERT INTO BASE_ITEM_TYPE (', @cols, ', internalName, name, model3DEntity_id, dropBoxPossibility, dropBoxItemTypeEntity_id) ',
           'SELECT ', @cols, ', ''(Bot2) Uplink'', ''Uplink'', ', IFNULL(@tower1, 'model3DEntity_id'), ', 0, NULL FROM BASE_ITEM_TYPE WHERE id = ', @spire),
    'SELECT ''(Bot2) Uplink exists'' AS info');
PREPARE uplink FROM @sql;
EXECUTE uplink;
DEALLOCATE PREPARE uplink;
SET @uplink = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = '(Bot2) Uplink');
SET @tesla = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = '(Bot1) Tesla');

INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 0, 24);
SET @realm = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (NULL, NULL, NULL);
SET @region = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
VALUES (@region, 20, 380, 0), (@region, 600, 380, 1), (@region, 600, 425, 2), (@region, 20, 425, 3);

INSERT INTO BOT_CONFIG (actionDelay, autoAttack, internalName, name, npc, realm_id, groundBoxEnabled, noBoxDrop, auxiliaryId,
                        type, campRegion_id, campCount, campClearance, campMoveOn)
VALUES (@actionDelay, @autoAttack, '(Bot2) Uplink camps', @name, @npc, @realm, 0, 0, 0,
        'REGION', @region, 6, 15, 1);
SET @bot = LAST_INSERT_ID();
INSERT INTO BOT_CONFIG_ENRAGEMENT_STATE_CONFIG (enrageUpKills, botConfig, internalName) VALUES (0, @bot, '');
SET @state = LAST_INSERT_ID();
INSERT INTO SERVER_GAME_ENGINE_BOT_CONFIG (serverGameEngineId, botConfigId) VALUES (3, @bot);

INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 0, 18);
INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
                                 baseItemTypeEntity_id, place_id, botEnragementStateConfig, internalName, placeNearCenter)
VALUES (0, 1, 1, 0, 0, 0, 60000, @uplink, LAST_INSERT_ID(), @state, 'Uplink', 1);
INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (-8, 0, 5);
INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
                                 baseItemTypeEntity_id, place_id, botEnragementStateConfig, internalName, placeNearCenter)
VALUES (0, 1, 1, 1, 0, 0, 90000, @tesla, LAST_INSERT_ID(), @state, 'Tesla west', 1);
INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (8, 0, 5);
INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
                                 baseItemTypeEntity_id, place_id, botEnragementStateConfig, internalName, placeNearCenter)
VALUES (0, 1, 1, 1, 0, 0, 90000, @tesla, LAST_INSERT_ID(), @state, 'Tesla east', 1);

-- quest 412 counts the camps, no longer the outposts
DELETE FROM QUEST_COMPARISON_BOT WHERE comparisonConfig = 417;
INSERT INTO QUEST_COMPARISON_BOT (comparisonConfig, botConfig) VALUES (417, @bot);

-- ---------------------------------------------------------------- check
SELECT b.id, b.internalName, b.name, b.type, b.campCount, b.campClearance, b.campMoveOn + 0 AS moveOn, r.x, r.y, r.radius,
       (SELECT GROUP_CONCAT(CONCAT(p.x, '/', p.y) ORDER BY p.orderColumn) FROM PLACE_CONFIG_POSITION_POLYGON p WHERE p.OWNER_ID = b.campRegion_id) AS campRegion,
       (SELECT GROUP_CONCAT(q.comparisonConfig) FROM QUEST_COMPARISON_BOT q WHERE q.botConfig = b.id) AS quests
FROM BOT_CONFIG b JOIN PLACE_CONFIG r ON r.id = b.realm_id
WHERE b.internalName = '(Bot2) Uplink camps';
SELECT i.internalName, t.internalName AS type, i.count, i.rePopTime, p.x, p.y, p.radius
FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    JOIN BOT_CONFIG b ON b.id = e.botConfig
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
    JOIN PLACE_CONFIG p ON p.id = i.place_id
WHERE b.internalName = '(Bot2) Uplink camps' ORDER BY i.id;
SELECT * FROM QUEST_COMPARISON_BOT WHERE comparisonConfig = 417;
