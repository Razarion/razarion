-- The Tesla of a garrison camp stands 7 m in front of the Refinery instead of 5, and both have 1 m of play
-- instead of 2. Refinery (radius 3.45) and Tesla (1.1) need 4.55 m between their centres; at 0/0 and 0/5
-- with 2 m of play each they could come as close as 1 m, and whichever stood first could take the other's
-- place for good - BotCampSpawner.itemsFit checks every item on its own. On PROD after the start of
-- 2026-12-04 13:59 UTC a camp of garrison cell 4 had no Refinery, after the restart of bots at 14:10 one of
-- cell 3 ("Can not find free place for BaseItemTypeId: 24", every 3 s); locally the Tesla too (type 5).
-- Now at least 7 - 1 - 1 = 5 m. The Tesla still guards the Refinery from the player's side, within the
-- realm of 10 m, and stays clear of the extractor realms (y >= 20).
-- Takes effect with restart bots (POST /rest/planet-mgmt-controller/restartBots). Idempotent.

UPDATE PLACE_CONFIG p
    JOIN BOT_CONFIG_BOT_ITEM i ON i.place_id = p.id
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    JOIN BOT_CONFIG b ON b.id = e.botConfig
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
SET p.y = 7, p.radius = 1
WHERE b.internalName LIKE '(Bot1) Garrison cell %' AND t.internalName = '(Bot1) Tesla';

UPDATE PLACE_CONFIG p
    JOIN BOT_CONFIG_BOT_ITEM i ON i.place_id = p.id
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    JOIN BOT_CONFIG b ON b.id = e.botConfig
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
SET p.radius = 1
WHERE b.internalName LIKE '(Bot1) Garrison cell %' AND t.internalName = '(Bot1) Refinery';

SELECT b.internalName AS bot, t.internalName AS type, p.x, p.y, p.radius
FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    JOIN BOT_CONFIG b ON b.id = e.botConfig
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
    LEFT JOIN PLACE_CONFIG p ON p.id = i.place_id
WHERE b.internalName LIKE '(Bot1) Garrison cell %' ORDER BY b.internalName, t.internalName;
