-- The two Teslas of an Uplink camp (quest 412) stand 8 m west and east of the Uplink instead of 14 m, so the
-- camp reads as one guarded station and not as three things in a row. They are 16 m apart now and their
-- reach is 15 m: a Viper that fires at one is mostly within reach of both (the 14 m of
-- q412-spire-camps.sql kept them 28 m apart so each fought alone).
-- Takes effect with a warm planet restart (or restart bots). Idempotent.

UPDATE PLACE_CONFIG p
    JOIN BOT_CONFIG_BOT_ITEM i ON i.place_id = p.id
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    JOIN BOT_CONFIG b ON b.id = e.botConfig
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
SET p.x = SIGN(p.x) * 8
WHERE b.internalName IN ('(Bot2) Uplink camps', '(Bot2) Spire camps') AND t.internalName = '(Bot1) Tesla' AND ABS(p.x) = 14;

SELECT t.internalName AS type, p.x, p.y, p.radius
FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    JOIN BOT_CONFIG b ON b.id = e.botConfig
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
    LEFT JOIN PLACE_CONFIG p ON p.id = i.place_id
WHERE b.internalName IN ('(Bot2) Uplink camps', '(Bot2) Spire camps') ORDER BY i.id;
