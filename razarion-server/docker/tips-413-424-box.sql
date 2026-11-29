-- The box tip for the two "Pick up 1 boxes" quests that still had none: 413 (level 11) and 424 (level 13).
-- PROD 2026-11-01..29: 413 158/202 = 78 %, 18 of the 44 who gave up left within seconds; 424 51/59 = 86 %.
-- 404, the same quest in level 10 with this tip since 2026-10-25, passes 94 %.
-- Pick up the box with the vipers, which everybody has since quest 400. Same ids locally and on PROD.
-- Warm-restart the planet afterwards.
UPDATE QUEST SET tipString = 'BOX', tipActorItemType_id = 3, tipGroup = 0 WHERE id IN (413, 424);
