-- Noob island garrison camps without their refinery: the Tesla stands alone again, as before the
-- region bots (02.12.2026).
--
-- Why (PROD 02.12.-06.12.2026, quest 379 = destroy 1 (Bot1) Tesla): 47 % of the players attacked the
-- refinery first - the bigger building, no weapon, 15 HP, 7 m behind the Tesla - and lost 2.8 Vipers on
-- average to the Tesla while doing it, against 1.3 for those who went for the Tesla directly; p75
-- 84 s against 38 s. Before the region bots the Tesla stood alone: 0.96 Vipers, p75 37 s.
--
-- Idempotent: a second run finds no refinery in the garrison camps and changes nothing. Afterwards a
-- warm restart of the planet sets the camps up anew.

CREATE TEMPORARY TABLE garrison_refinery AS
SELECT i.id, i.place_id
FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    JOIN BOT_CONFIG b ON b.id = e.botConfig
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
WHERE b.internalName LIKE '(Bot1) Garrison cell %'
  AND t.internalName = '(Bot1) Refinery';

SELECT COUNT(*) AS refinery_items_removed FROM garrison_refinery;

DELETE FROM BOT_CONFIG_BOT_ITEM WHERE id IN (SELECT id FROM garrison_refinery);
DELETE FROM PLACE_CONFIG WHERE id IN (SELECT place_id FROM garrison_refinery WHERE place_id IS NOT NULL);
DROP TEMPORARY TABLE garrison_refinery;

SELECT b.id, b.internalName, t.internalName AS type, i.count, i.rePopTime, p.x, p.y, p.radius
FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
    JOIN BOT_CONFIG b ON b.id = e.botConfig
    JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
    LEFT JOIN PLACE_CONFIG p ON p.id = i.place_id
WHERE b.internalName LIKE '(Bot1) Garrison cell %'
ORDER BY b.id, i.id;
