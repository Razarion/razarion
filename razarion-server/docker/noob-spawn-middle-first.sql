-- Noob Island: new players start in the middle of the island, not at its west end.
--
-- Playtest 2026-12-23 (Comet-46): "the players start on the left, but phase 2 is centred". Since
-- 2026-12-09, 668 of 776 players placed their island factory at x < 310 and 15 in the middle
-- (x 470-780). Their phase-2 factory follows the start: median x 123 / 243 / 337 / 537 for starts
-- at x < 150 / 150-310 / 310-470 / 470-630. The L10 Spire and L11 Uplink bands are centred over the
-- island (x 160-1080 and 295-965), so the targets were 300-500 m east of most bases.
--
-- Why everybody started west: StartPositionFinderService takes one of the first FILL_WINDOW (4) of
-- the emptiest spawn points in path order, and the path ran west to east, cell after cell.
-- The island is symmetric (Extractor/Garrison cells 1-4, Water 1-4), so only the order changes:
-- middle cells first, then alternately outward - cells by x: 521-605, 655-739, 340-424, 836-920,
-- 206-290, 970-1054, 25-109, 1151-1193. Inside a cell the order stays west to east.
--
-- Start region 121 itself (polygon, points, radius) is not touched, only SERVER_START_REGION_SPAWN_POSITION
-- .orderColumn of its 38 points. The loading-screen picker (land=pick) labels the cells A, B, ... in
-- path order: A is now the middle cell, and LANDING_* cell indices mean other cells from here on.
--
-- Idempotent: the order comes from x alone. Takes effect on the next warm restart (the slave planet
-- config carries the path).
--
-- Rollback: the same UPDATE with ORDER BY x alone.

START TRANSACTION;

SET @owner = 121;

-- The primary key is (OWNER_ID, orderColumn): out of the way first, then into the new order.
UPDATE SERVER_START_REGION_SPAWN_POSITION SET orderColumn = orderColumn + 1000 WHERE OWNER_ID = @owner;

UPDATE SERVER_START_REGION_SPAWN_POSITION p
JOIN (SELECT orderColumn,
             ROW_NUMBER() OVER (ORDER BY
               CASE
                 WHEN x >= 470 AND x < 630 THEN 0
                 WHEN x >= 630 AND x < 780 THEN 1
                 WHEN x >= 310 AND x < 470 THEN 2
                 WHEN x >= 780 AND x < 945 THEN 3
                 WHEN x >= 150 AND x < 310 THEN 4
                 WHEN x >= 945 AND x < 1100 THEN 5
                 WHEN x < 150 THEN 6
                 ELSE 7
               END, x) - 1 AS newOrder
      FROM SERVER_START_REGION_SPAWN_POSITION WHERE OWNER_ID = @owner) n ON n.orderColumn = p.orderColumn
SET p.orderColumn = n.newOrder
WHERE p.OWNER_ID = @owner;

-- Check: 38 points, orders 0..37, the first five in the middle cell (x 521-605).
SELECT COUNT(*) points, MIN(orderColumn) first, MAX(orderColumn) last,
       GROUP_CONCAT(x ORDER BY orderColumn) path
FROM SERVER_START_REGION_SPAWN_POSITION WHERE OWNER_ID = @owner;

COMMIT;
