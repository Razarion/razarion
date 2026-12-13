-- Phase 2, levels 10-12: three different targets instead of the same Spire three times, a Rage that
-- only campers trigger, and fewer boxes (phone playtest 2026-12-11: "Jetzt zerstöre ich die gleiche
-- Spire schon zum dritten Mal, das ist ziemlich langweilig und es ist alles voller Kisten"; 12 Vipers
-- lost at 237/410, inside "(Bot2) Spire 1").
--
-- Why it was the same Spire: Q403 (kill 1 Spire), Q412 (kill 3, any item) and Q492 (kill 6, any item)
-- had no bot filter, and the ATTACK tip points at the enemy nearest the selected Vipers - which after
-- Q403 stand at that Spire outpost. The outpost rebuilds itself (rePop 30-180 s), so 1 + 3 + 6 = 10
-- kills at one outpost, past its Rage threshold of 8: the 8 guard Vipers of the Rage appear at full
-- health in the middle of the group, and Vipers busy with an attack order do not fire back.
--
--   Q412 (L11, kill 3)  -> one "(Bot2) Uplink camps" camp: Uplink + 2 Teslas = 3, no box drops.
--   Q492 (L12, kill 6)  -> "(Bot2) Spire 2" or "(Bot2) Spire 3" (a whole outpost is 6 items).
--   Rage                -> from 12 kills (was 8), 5 guard Vipers (was 8): quest players stay under it.
--   Boxes               -> region 1: 3 (was 5), region 2+3: 10 (was 20), region-1 box lives 300 s (was 600).
--                          The Spire still drops a box: Q404 rose 68 -> 95 % with it.
--
-- XP and quest ids stay the same: no migration of players. The tip honours the bot filter
-- (tip-decision.ts decideAttack, targetBotIds), as for Q423. Warm-restart the planet afterwards.
--
-- Rollback:
--   DELETE FROM QUEST_COMPARISON_BOT WHERE comparisonConfig IN (<Q412 comparison>, <Q492 comparison>);
--   enrageUpKills 8 on the three 'Normal' states; Rage '(Bot1) Viper' count 8;
--   SERVER_BOX_REGION_CONFIG count 5 / 20; BOX_ITEM_TYPE 'Phase 2 region 1' ttl 600.

START TRANSACTION;

SET @cmp412 = (SELECT c.comparisonConfig_id FROM QUEST q JOIN QUEST_CONDITION c ON c.id = q.conditionConfigEntity_id WHERE q.id = 412);
SET @cmp492 = (SELECT c.comparisonConfig_id FROM QUEST q JOIN QUEST_CONDITION c ON c.id = q.conditionConfigEntity_id WHERE q.id = 492);

-- Only when they have no filter yet: run twice, change nothing.
INSERT INTO QUEST_COMPARISON_BOT (comparisonConfig, botConfig)
SELECT @cmp412, b.id FROM BOT_CONFIG b
WHERE b.internalName = '(Bot2) Uplink camps'
  AND NOT EXISTS (SELECT 1 FROM QUEST_COMPARISON_BOT x WHERE x.comparisonConfig = @cmp412);

INSERT INTO QUEST_COMPARISON_BOT (comparisonConfig, botConfig)
SELECT @cmp492, b.id FROM BOT_CONFIG b
WHERE b.internalName IN ('(Bot2) Spire 2', '(Bot2) Spire 3')
  AND NOT EXISTS (SELECT 1 FROM QUEST_COMPARISON_BOT x WHERE x.comparisonConfig = @cmp492);

UPDATE BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e JOIN BOT_CONFIG b ON b.id = e.botConfig
SET e.enrageUpKills = 12
WHERE b.internalName IN ('(Bot2) Spire 1', '(Bot2) Spire 2', '(Bot2) Spire 3') AND e.internalName = 'Normal';

UPDATE BOT_CONFIG_BOT_ITEM i
  JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
  JOIN BOT_CONFIG b ON b.id = e.botConfig
  JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
SET i.count = 5
WHERE b.internalName IN ('(Bot2) Spire 1', '(Bot2) Spire 2', '(Bot2) Spire 3') AND e.internalName = 'Rage'
  AND t.internalName = '(Bot1) Viper';

UPDATE SERVER_BOX_REGION_CONFIG SET count = 3 WHERE internalName = 'Phase 2 region 1';
UPDATE SERVER_BOX_REGION_CONFIG SET count = 10 WHERE internalName = 'Phase 2 region 2+3';
UPDATE BOX_ITEM_TYPE SET ttl = 300 WHERE internalName = 'Phase 2 region 1';

-- Check: Q412 1 bot, Q492 2 bots, three 'Normal' at 12, three Rage Vipers at 5, boxes 3 / 10 / 300.
SELECT 'Q412 bots' what, COUNT(*) n FROM QUEST_COMPARISON_BOT WHERE comparisonConfig = @cmp412
UNION ALL SELECT 'Q492 bots', COUNT(*) FROM QUEST_COMPARISON_BOT WHERE comparisonConfig = @cmp492
UNION ALL SELECT 'Normal at 12', COUNT(*) FROM BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e JOIN BOT_CONFIG b ON b.id = e.botConfig
  WHERE b.internalName LIKE '(Bot2) Spire _' AND e.internalName = 'Normal' AND e.enrageUpKills = 12
UNION ALL SELECT 'Rage Vipers at 5', COUNT(*) FROM BOT_CONFIG_BOT_ITEM i JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
  JOIN BOT_CONFIG b ON b.id = e.botConfig JOIN BASE_ITEM_TYPE t ON t.id = i.baseItemTypeEntity_id
  WHERE b.internalName LIKE '(Bot2) Spire _' AND e.internalName = 'Rage' AND t.internalName = '(Bot1) Viper' AND i.count = 5
UNION ALL SELECT 'Box region 1', count FROM SERVER_BOX_REGION_CONFIG WHERE internalName = 'Phase 2 region 1'
UNION ALL SELECT 'Box region 2+3', count FROM SERVER_BOX_REGION_CONFIG WHERE internalName = 'Phase 2 region 2+3'
UNION ALL SELECT 'Box ttl', ttl FROM BOX_ITEM_TYPE WHERE internalName = 'Phase 2 region 1';

COMMIT;
