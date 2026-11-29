-- Quest 488 "Clear the Noob Island" (level 9) pays 50 Razarion.
--
-- 488 sells everything on the noob island, the old harvester too, and 395 then builds the factory
-- for 35. A player left with less than 15 cannot build the harvester of quest 489 and has nothing
-- to harvest with: of 12 players stalled there with NO_MONEY from 2026-11-01 to 11-29, 10 never
-- passed 489. 50 covers the harvester and most of the radar and power plant of quest 396, where
-- 18 of 416 players waited for money.
--
-- Same id locally and on PROD. Warm-restart the planet afterwards.
UPDATE QUEST SET razarion = 50 WHERE id = 488;
