-- L13 Badger bases ~200 m south, towards the L11 Uplink band (north flow L10 -> L13, 2026-12-15).
--
-- The two Badger outposts of quest 423 stood at y 852-956, 340 m north of the Uplink band (y 480-570).
-- The player drives north L10 Spire camps -> L11 Uplink camps -> L12 destroy 5 -> L13 Badger; the user
-- wants the Badgers 200 m south. Exactly 200 m south puts the west half of each base on the slope of a
-- ridge (2-5 m, x 400-760 / y 620-740), so both also move east onto flat ground (0 steep nodes):
--   (Bot2) Badger    +40 / -180  -> centre (540, 722)
--   (Bot2) Badger 2  +80 / -200  -> centre (836, 710)
-- Moved: the item places, the realm polygon and the ground boxes. The plants on the new sites are
-- removed separately through the planet editor (updateTerrain, deletedTerrainObjectsIds).
--
-- Runs once: only places still in the old area (y > 800) are moved.
-- Afterwards: reloadStatic + restartPlanetWarm.
-- Rollback: the same with the signs swapped and the condition y < 800.

SET @b1 = (SELECT id FROM BOT_CONFIG WHERE internalName = '(Bot2) Badger');
SET @b2 = (SELECT id FROM BOT_CONFIG WHERE internalName = '(Bot2) Badger 2');

-- Item places
UPDATE PLACE_CONFIG p
    JOIN BOT_CONFIG_BOT_ITEM i ON i.place_id = p.id
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG s ON s.id = i.botEnragementStateConfig
SET p.x = p.x + 40, p.y = p.y - 180
WHERE s.botConfig = @b1 AND p.y > 800;

UPDATE PLACE_CONFIG p
    JOIN BOT_CONFIG_BOT_ITEM i ON i.place_id = p.id
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG s ON s.id = i.botEnragementStateConfig
SET p.x = p.x + 80, p.y = p.y - 200
WHERE s.botConfig = @b2 AND p.y > 800;

-- Realm polygons
UPDATE PLACE_CONFIG_POSITION_POLYGON g JOIN BOT_CONFIG b ON b.realm_id = g.OWNER_ID
SET g.x = g.x + 40, g.y = g.y - 180
WHERE b.id = @b1 AND g.y > 800;

UPDATE PLACE_CONFIG_POSITION_POLYGON g JOIN BOT_CONFIG b ON b.realm_id = g.OWNER_ID
SET g.x = g.x + 80, g.y = g.y - 200
WHERE b.id = @b2 AND g.y > 800;

-- Ground boxes
UPDATE BOT_CONFIG_GROUND_BOX_POSITIONS SET x = x + 40, y = y - 180 WHERE OWNER_ID = @b1 AND y > 800;
UPDATE BOT_CONFIG_GROUND_BOX_POSITIONS SET x = x + 80, y = y - 200 WHERE OWNER_ID = @b2 AND y > 800;
UPDATE BOT_CONFIG_GROUND_BOX_SLOPES SET xPos = xPos + 40, yPos = yPos - 180 WHERE botConfig = @b1 AND yPos > 800;
UPDATE BOT_CONFIG_GROUND_BOX_SLOPES SET xPos = xPos + 80, yPos = yPos - 200 WHERE botConfig = @b2 AND yPos > 800;

-- Check
SELECT b.internalName, MIN(g.x), MAX(g.x), MIN(g.y), MAX(g.y)
FROM BOT_CONFIG b JOIN PLACE_CONFIG_POSITION_POLYGON g ON g.OWNER_ID = b.realm_id
WHERE b.id IN (@b1, @b2) GROUP BY b.internalName;
SELECT s.botConfig, p.x, p.y
FROM BOT_CONFIG_BOT_ITEM i JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG s ON s.id = i.botEnragementStateConfig
    JOIN PLACE_CONFIG p ON p.id = i.place_id
WHERE s.botConfig IN (@b1, @b2);
