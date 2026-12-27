-- Builder and Viper spawn in 0.7 s instead of 2.5 s (user 2026-12-24, phone test of the new spawn
-- beam: "insgesamt immer noch zu lange"). The client draws a unit only once its spawn is over
-- (BaseItemUiService skips spawning items), and BabylonSpawnEffect holds its beam until then - so
-- the spawn duration is how long the player looks at a beam with nothing in it. Measured on the
-- phone: 2.5 s -> unit drawn after 2560 ms, 1.25 s -> 1290 ms.
--
-- Goes together with the client of the same commit (beam on the deploy button, waits for the unit).
-- Item types are read at server start / reloadStatic: run reloadStatic, then warm-restart.
--
-- Rollback: spawnDurationMillis 2500 for both.

START TRANSACTION;

UPDATE BASE_ITEM_TYPE SET spawnDurationMillis = 700 WHERE internalName IN ('Builder', 'Viper');

-- Check: both at 700.
SELECT id, internalName, spawnDurationMillis FROM BASE_ITEM_TYPE WHERE internalName IN ('Builder', 'Viper');

COMMIT;
