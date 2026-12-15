-- Phase 2, levels 10-12 lead the player north from the base instead of across the map (playtest Hawk-36
-- 2026-12-13, points 11/16: "sehr weit fahren, wenig zu zerstören"). Measured on PROD 07.-14.12. (distance
-- kill <-> own factory, median): Q492 kill 6 at Spire 2 (591,404) / Spire 3 (995,452, 770 m east of the
-- factories), while "(Bot2) Spire 1" stood at (231,424) in the middle of the bases and counted for nothing.
--
--   L10  Q403 kill 1 Spire   -> new region bot "(Bot2) L10 Spire camps": 5 camps, camp centres x 160-1080,
--                               y 410-480 (centred over the noob island, x ~620, narrower than its 1240 m;
--                               wider than the Uplink strip so the western bases at x 80-240 have a camp
--                               ~120 m away). A camp: one Spire (unarmed, 25 HP, drops the box of Q404)
--                               and 2 (Bot1) Teslas 8 m west and east, as in an Uplink camp (2 guard Vipers
--                               first: one player Viper emptied a camp, the bot Vipers did not fire back).
--                               No builder, no factory: newcomers of L9
--                               building their base next door are not overrun. Clearance 25 m, move on.
--   L11  Q412 kill 3 Uplink  -> "(Bot2) Uplink camps" x 295-965 as before, moved south to y 480-570
--                               (was 560-690): from a factory at (744,347) the nearest Uplink was
--                               ~300 m away against ~120 m to the L10 camp (local test 2026-12-15).
--   L12  Q492 kill 6         -> "destroy 5": any item of the L10 Spire camps or the Uplink camps (no
--                               outpost: it would sit next to the Badger of L13).
--   L13  Q423 Badger         -> unchanged.
--   "(Bot2) Spire 1/2/3"     -> no longer run (SERVER_GAME_ENGINE_BOT_CONFIG); the configs stay.
--
-- The name is "(Bot2) L10 Spire camps" because q412-spire-camps.sql removes a REGION bot called
-- "(Bot2) Spire camps" (the old name of the Uplink camps) on every run.
-- Quest ids and XP stay: no migration. The attack tip honours the bot filter (tip-decision.ts).
-- Static config: reload static + warm planet restart afterwards. Idempotent.
--
-- Rollback:
--   remove the bot (block "remove a previous run" below), Q403 without bot filter,
--   Q492 count 6 with bots Spire 2 + Spire 3, Uplink camp region 295/560 965/560 965/690 295/690,
--   INSERT INTO SERVER_GAME_ENGINE_BOT_CONFIG (serverGameEngineId, botConfigId) for Spire 1/2/3 (engine 3).

START TRANSACTION;

SET @cmp403 = (SELECT c.comparisonConfig_id FROM QUEST q JOIN QUEST_CONDITION c ON c.id = q.conditionConfigEntity_id WHERE q.id = 403);
SET @cmp492 = (SELECT c.comparisonConfig_id FROM QUEST q JOIN QUEST_CONDITION c ON c.id = q.conditionConfigEntity_id WHERE q.id = 492);

-- ---------------------------------------------------------------- remove a previous run
CREATE TEMPORARY TABLE l10_gone AS
SELECT id, realm_id, campRegion_id FROM BOT_CONFIG WHERE internalName = '(Bot2) L10 Spire camps' AND type = 'REGION';
CREATE TEMPORARY TABLE l10_gone_places AS
SELECT i.place_id AS id FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
WHERE e.botConfig IN (SELECT id FROM l10_gone) AND i.place_id IS NOT NULL
UNION SELECT realm_id FROM l10_gone WHERE realm_id IS NOT NULL
UNION SELECT campRegion_id FROM l10_gone WHERE campRegion_id IS NOT NULL;
DELETE FROM QUEST_COMPARISON_BOT WHERE botConfig IN (SELECT id FROM l10_gone);
DELETE FROM SERVER_GAME_ENGINE_BOT_CONFIG WHERE botConfigId IN (SELECT id FROM l10_gone);
DELETE i FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
WHERE e.botConfig IN (SELECT id FROM l10_gone);
DELETE FROM BOT_CONFIG_ENRAGEMENT_STATE_CONFIG WHERE botConfig IN (SELECT id FROM l10_gone);
DELETE FROM BOT_CONFIG WHERE id IN (SELECT id FROM l10_gone);
DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID IN (SELECT id FROM l10_gone_places);
DELETE FROM PLACE_CONFIG WHERE id IN (SELECT id FROM l10_gone_places);
DROP TEMPORARY TABLE l10_gone_places;
DROP TEMPORARY TABLE l10_gone;

-- ---------------------------------------------------------------- the region bot
SELECT actionDelay, autoAttack, npc INTO @actionDelay, @autoAttack, @npc FROM BOT_CONFIG WHERE internalName = '(Bot2) Uplink camps';
SET @spire = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = '(Bot2) Spire');
SET @tesla = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = '(Bot1) Tesla');

INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 0, 24);
SET @realm = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (NULL, NULL, NULL);
SET @region = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
VALUES (@region, 160, 410, 0), (@region, 1080, 410, 1), (@region, 1080, 480, 2), (@region, 160, 480, 3);

INSERT INTO BOT_CONFIG (actionDelay, autoAttack, internalName, name, npc, realm_id, groundBoxEnabled, noBoxDrop, auxiliaryId,
                        type, campRegion_id, campCount, campClearance, campMoveOn)
VALUES (@actionDelay, @autoAttack, '(Bot2) L10 Spire camps', 'Spire', @npc, @realm, 0, 0, 0,
        'REGION', @region, 5, 25, 1);
SET @bot = LAST_INSERT_ID();
INSERT INTO BOT_CONFIG_ENRAGEMENT_STATE_CONFIG (enrageUpKills, botConfig, internalName) VALUES (0, @bot, '');
SET @state = LAST_INSERT_ID();
INSERT INTO SERVER_GAME_ENGINE_BOT_CONFIG (serverGameEngineId, botConfigId) VALUES (3, @bot);

INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (0, 0, 18);
INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
                                 baseItemTypeEntity_id, place_id, botEnragementStateConfig, internalName, placeNearCenter)
VALUES (0, 1, 1, 0, 0, 0, 60000, @spire, LAST_INSERT_ID(), @state, 'Spire', 1);
INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (-8, 0, 5);
INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
                                 baseItemTypeEntity_id, place_id, botEnragementStateConfig, internalName, placeNearCenter)
VALUES (0, 1, 1, 1, 0, 0, 90000, @tesla, LAST_INSERT_ID(), @state, 'Tesla west', 1);
INSERT INTO PLACE_CONFIG (x, y, radius) VALUES (8, 0, 5);
INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, moveRealmIfIdle, noRebuild, noSpawn, rePopTime,
                                 baseItemTypeEntity_id, place_id, botEnragementStateConfig, internalName, placeNearCenter)
VALUES (0, 1, 1, 1, 0, 0, 90000, @tesla, LAST_INSERT_ID(), @state, 'Tesla east', 1);

-- the Spire stood on the ground box of its outposts; in a camp it gets a decal like the Uplink
UPDATE BASE_ITEM_TYPE SET groundDecalRadius = 3.5 WHERE id = @spire AND groundDecalRadius IS NULL;

-- ---------------------------------------------------------------- quests
-- Q403 (L10, kill 1 Spire): only the camps' Spires
DELETE FROM QUEST_COMPARISON_BOT WHERE comparisonConfig = @cmp403;
INSERT INTO QUEST_COMPARISON_BOT (comparisonConfig, botConfig) VALUES (@cmp403, @bot);

-- Q492 (L12): destroy 5 of the Spire or Uplink camps
UPDATE QUEST_COMPARISON SET count = 5 WHERE id = @cmp492;
DELETE FROM QUEST_COMPARISON_BOT WHERE comparisonConfig = @cmp492;
INSERT INTO QUEST_COMPARISON_BOT (comparisonConfig, botConfig)
SELECT @cmp492, id FROM BOT_CONFIG WHERE id = @bot OR internalName = '(Bot2) Uplink camps';

-- ---------------------------------------------------------------- L11: the Uplink strip moves south
SET @uplinkRegion = (SELECT campRegion_id FROM BOT_CONFIG WHERE internalName = '(Bot2) Uplink camps' AND type = 'REGION');
DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = @uplinkRegion;
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
VALUES (@uplinkRegion, 295, 480, 0), (@uplinkRegion, 965, 480, 1), (@uplinkRegion, 965, 570, 2), (@uplinkRegion, 295, 570, 3);

-- ---------------------------------------------------------------- the outposts no longer run
DELETE s FROM SERVER_GAME_ENGINE_BOT_CONFIG s JOIN BOT_CONFIG b ON b.id = s.botConfigId
WHERE b.internalName IN ('(Bot2) Spire 1', '(Bot2) Spire 2', '(Bot2) Spire 3');

-- ---------------------------------------------------------------- check
SELECT b.id, b.internalName, b.name, b.type, b.campCount, b.campClearance, b.campMoveOn + 0 AS moveOn, r.radius AS realm,
       (SELECT GROUP_CONCAT(CONCAT(p.x, '/', p.y) ORDER BY p.orderColumn) FROM PLACE_CONFIG_POSITION_POLYGON p WHERE p.OWNER_ID = b.campRegion_id) AS campRegion,
       (SELECT GROUP_CONCAT(t.internalName, ' x', i.count) FROM BOT_CONFIG_BOT_ITEM i JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
            JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id WHERE e.botConfig = b.id) AS items
FROM BOT_CONFIG b JOIN PLACE_CONFIG r ON r.id = b.realm_id WHERE b.id = @bot OR b.internalName = '(Bot2) Uplink camps';
SELECT q.id AS quest, c.count, (SELECT GROUP_CONCAT(b.internalName) FROM QUEST_COMPARISON_BOT x JOIN BOT_CONFIG b ON b.id = x.botConfig WHERE x.comparisonConfig = c.id) AS bots
FROM QUEST q JOIN QUEST_CONDITION qc ON qc.id = q.conditionConfigEntity_id JOIN QUEST_COMPARISON c ON c.id = qc.comparisonConfig_id
WHERE q.id IN (403, 412, 492);
SELECT b.internalName AS running_spire_outposts FROM SERVER_GAME_ENGINE_BOT_CONFIG s JOIN BOT_CONFIG b ON b.id = s.botConfigId
WHERE b.internalName LIKE '(Bot2) Spire _';

COMMIT;
