-- Planet split, step 4 of README.md, after copy-bots.mjs: quest 492 "L12 Kill 6" on planet 2 counts the camps of
-- planet 2 (the copies), not those of planet 1. Found by name, so the new ids need not be known.
START TRANSACTION;
UPDATE QUEST_COMPARISON_BOT b
JOIN QUEST_COMPARISON qc ON qc.id = b.comparisonConfig
JOIN QUEST_CONDITION c ON c.comparisonConfig_id = qc.id
JOIN QUEST q ON q.conditionConfigEntity_id = c.id
SET b.botConfig = CASE b.botConfig
    WHEN 1672 THEN (SELECT id FROM BOT_CONFIG WHERE internalName = '(Bot2) Uplink camps (planet 2)')
    WHEN 1678 THEN (SELECT id FROM BOT_CONFIG WHERE internalName = '(Bot2) L10 Spire camps (planet 2)') END
WHERE q.id = 492 AND b.botConfig IN (1672, 1678)
  AND (SELECT COUNT(*) FROM BOT_CONFIG WHERE internalName IN ('(Bot2) Uplink camps (planet 2)', '(Bot2) L10 Spire camps (planet 2)')) = 2;
SELECT ROW_COUNT() AS quest_492_bots_moved;
COMMIT;
