-- The Spire outposts ((Bot2) Spire 1 and 2) clear away units left standing at them (2026-12-07).
--
-- Why (PROD 04.12.-07.12.2026): quest 404 "pick up a box" passed by 61 %, 91 % until 29.11. The players
-- who failed had passed 403 "destroy a Spire" on a half-built Spire: the outpost's builder rebuilds a
-- destroyed Spire 60 s later, and the Vipers a player left at the outpost destroyed every new one at a
-- buildup of 0.5 % - 25 times in a row, one every 66 s, while the finished Spire beside it stood untouched.
-- Quest 403 counts that kill, but only a finished item drops its box (BoxService.onSyncBaseItemKilled).
-- The outpost never cleared those Vipers: they stood 1-2 m outside its realm (x 131-132, realm up to 130)
-- and fired in from there - no intruders, so no guard went for them and their kills never added up to
-- anything.
--
-- 1. The realm reaches as far as a Spire can be hit from: Viper 10 m, Badger and Hydra 15 m, plus the
--    radii. Of the players' items on PROD (07.12.2026 17:25 UTC) only parked Vipers stand in the new strip.
-- 2. The Spires are set up finished (createDirectly; the Spire has no spawn time): every Spire a player
--    destroys drops its box.
-- 3. A second state, "Rage": after 8 kills by the same base (the whole outpost is 6 items, so a player
--    who takes it once does not get there; parked Vipers killing the Spire every minute do) the outpost
--    is set up anew at once with 8 instead of 2 guard Vipers, everything placed directly. The bot
--    auto-attacks, so they go for the intruders. Once the realm is clear the outpost falls back to
--    normal (BotEnragementState.handleIntruders) and rebuilds as before.
--
-- Looks everything up through the internal names, so it runs the same on local and PROD. Idempotent: a
-- second run finds the Rage states and changes nothing but the realm and the flags. Warm-restart the
-- planet (or restart the bots) afterwards. Rollback at the end.

SET @spire = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = '(Bot2) Spire');
SET @viper = (SELECT id FROM BASE_ITEM_TYPE WHERE internalName = '(Bot1) Viper');

CREATE TEMPORARY TABLE spire_outpost AS
SELECT b.id AS bot, b.realm_id AS realm, MIN(e.id) AS normal
FROM BOT_CONFIG b
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.botConfig = b.id
WHERE b.internalName IN ('(Bot2) Spire 1', '(Bot2) Spire 2')
GROUP BY b.id, b.realm_id;

-- 1. The realm: the old one, grown to 20 m around the Spires (Spire radius and reach 15 m) where it
--    was narrower. It never shrinks: the factory and the guards' spread place stay inside.
CREATE TEMPORARY TABLE spire_realm AS
SELECT s.realm,
       LEAST(s.x1, r.x1) AS x1, GREATEST(s.x2, r.x2) AS x2, LEAST(s.y1, r.y1) AS y1, GREATEST(s.y2, r.y2) AS y2
FROM (SELECT o.realm, MIN(p.x) - 20 AS x1, MAX(p.x) + 20 AS x2, MIN(p.y) - 20 AS y1, MAX(p.y) + 20 AS y2
      FROM spire_outpost o
          JOIN BOT_CONFIG_BOT_ITEM i ON i.botEnragementStateConfig = o.normal AND i.baseItemTypeEntity_id = @spire
          JOIN PLACE_CONFIG p ON p.id = i.place_id
      GROUP BY o.realm) s
    JOIN (SELECT OWNER_ID AS realm, MIN(x) AS x1, MAX(x) AS x2, MIN(y) AS y1, MAX(y) AS y2
          FROM PLACE_CONFIG_POSITION_POLYGON GROUP BY OWNER_ID) r ON r.realm = s.realm;

DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID IN (SELECT realm FROM spire_realm);
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn)
SELECT realm, x2, y1, 0 FROM spire_realm
UNION ALL SELECT realm, x2, y2, 1 FROM spire_realm
UNION ALL SELECT realm, x1, y2, 2 FROM spire_realm
UNION ALL SELECT realm, x1, y1, 3 FROM spire_realm;

-- 2. Finished Spires. The box of a destroyed Spire lies where it stood: on a place of 2 m the next
--    Spire found no room until the box was picked or gone 10 minutes later (local test 07.12.2026,
--    "Can not find free place for BaseItemTypeId: 17"). 8 m leave room beside it.
UPDATE BOT_CONFIG_BOT_ITEM i JOIN spire_outpost o ON i.botEnragementStateConfig = o.normal
SET i.createDirectly = 1
WHERE i.baseItemTypeEntity_id = @spire;

UPDATE PLACE_CONFIG p
    JOIN BOT_CONFIG_BOT_ITEM i ON i.place_id = p.id
    JOIN spire_outpost o ON i.botEnragementStateConfig = o.normal
SET p.radius = 8
WHERE i.baseItemTypeEntity_id = @spire;

-- 3. The Rage state, once per outpost
UPDATE BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e JOIN spire_outpost o ON e.id = o.normal
SET e.enrageUpKills = 8, e.internalName = 'Normal';

CREATE TEMPORARY TABLE spire_rage_new AS
SELECT o.bot, o.normal FROM spire_outpost o
WHERE NOT EXISTS (SELECT 1 FROM BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e WHERE e.botConfig = o.bot AND e.internalName = 'Rage');

INSERT INTO BOT_CONFIG_ENRAGEMENT_STATE_CONFIG (enrageUpKills, name, botConfig, internalName)
SELECT NULL, NULL, bot, 'Rage' FROM spire_rage_new;

-- Every item of the normal state, placed directly; the guards 8 instead of 2 and anywhere in the realm
-- (a spread place belongs to one item only)
INSERT INTO BOT_CONFIG_BOT_ITEM (angle, count, createDirectly, idleTtl, moveRealmIfIdle, noRebuild, noSpawn,
                                 rePopTime, baseItemTypeEntity_id, place_id, botEnragementStateConfig,
                                 internalName, spreadPlace_id, placeNearCenter)
SELECT i.angle,
       IF(i.baseItemTypeEntity_id = @viper, 8, i.count),
       1, i.idleTtl, i.moveRealmIfIdle, i.noRebuild, i.noSpawn, i.rePopTime, i.baseItemTypeEntity_id,
       IF(i.baseItemTypeEntity_id = @viper, NULL, i.place_id),
       r.id, i.internalName, NULL, i.placeNearCenter
FROM spire_rage_new n
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG r ON r.botConfig = n.bot AND r.internalName = 'Rage'
    JOIN BOT_CONFIG_BOT_ITEM i ON i.botEnragementStateConfig = n.normal
ORDER BY r.id, i.id;

SELECT b.internalName AS bot, e.internalName AS state, e.enrageUpKills, t.internalName AS type, i.count,
       i.createDirectly + 0 AS direct, i.rePopTime, p.x, p.y
FROM spire_outpost o
    JOIN BOT_CONFIG b ON b.id = o.bot
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.botConfig = o.bot
    JOIN BOT_CONFIG_BOT_ITEM i ON i.botEnragementStateConfig = e.id
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
    LEFT JOIN PLACE_CONFIG p ON p.id = i.place_id
ORDER BY b.id, e.id, i.id;

SELECT o.bot, GROUP_CONCAT(CONCAT(ROUND(pp.x), '/', ROUND(pp.y)) ORDER BY pp.orderColumn SEPARATOR ' ') AS realm
FROM spire_outpost o JOIN PLACE_CONFIG_POSITION_POLYGON pp ON pp.OWNER_ID = o.realm
GROUP BY o.bot;

DROP TEMPORARY TABLE spire_rage_new;
DROP TEMPORARY TABLE spire_realm;
DROP TEMPORARY TABLE spire_outpost;

-- Rollback (before 07.12.2026):
--   realm (Bot2) Spire 1: 282/380 282/390 282/400 282/420 242/420 242/380
--   realm (Bot2) Spire 2: 130/382 130/392 130/402 130/422 90/422 90/382
--   Spire items createDirectly = 0; normal state enrageUpKills = 0, internalName '';
--   Spire places radius 2.
--   DELETE the 'Rage' states with their BOT_CONFIG_BOT_ITEM rows.
