-- Phase 2: the Spire and the Uplink drop a box only now and then (user 2026-12-23: "Uplink und Spire
-- können schon noch eine Box droppen, aber mit einer Wahrscheinlichkeit" - always a box would make
-- hunting the camps for boxes too easy).
--
--   (Bot2) Spire  : box 'Phase 2 region 1', always (1.0) -> 0.2. Q404 (L10, pick a box right after
--                   killing a Spire) rose 68 -> 95 % with the drop; the others now find one of the
--                   three boxes of 'Phase 2 L11 boxes' (l11-box-region.sql, run that first), which
--                   covers the middle of the L10 band.
--   (Bot2) Uplink : no box -> 'Phase 2 region 1' at 0.2.
--
-- BoxService.onSyncBaseItemKilled already rolls BASE_ITEM_TYPE.dropBoxPossibility; no code change.
-- Item types are read at server start / reloadStatic: run reloadStatic, then warm-restart.
--
-- Rollback: Spire dropBoxPossibility 1; Uplink dropBoxItemTypeEntity_id NULL, dropBoxPossibility 0.

START TRANSACTION;

SET @box = (SELECT id FROM BOX_ITEM_TYPE WHERE internalName = 'Phase 2 region 1');

UPDATE BASE_ITEM_TYPE SET dropBoxPossibility = 0.2 WHERE internalName = '(Bot2) Spire';
UPDATE BASE_ITEM_TYPE SET dropBoxItemTypeEntity_id = @box, dropBoxPossibility = 0.2 WHERE internalName = '(Bot2) Uplink';

-- Check: Spire and Uplink box 2 at 0.2.
SELECT id, internalName, dropBoxItemTypeEntity_id, dropBoxPossibility FROM BASE_ITEM_TYPE
WHERE internalName IN ('(Bot2) Spire', '(Bot2) Uplink');

COMMIT;
