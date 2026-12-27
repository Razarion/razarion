-- Big rocks out of the camp bands of Phase 2 (playtest Onyx-56, 2026-12-24).
--
-- The region camps ((Bot2) L10 Spire camps, band 160-1080 / 410-480, and (Bot2) Uplink camps, band
-- 295-965 / 480-570) wander inside their bands and move on towards the newest bases. A big rock next to
-- a camp hides the Spire/Teslas from the camera, which looks from the south, so they cannot be tapped,
-- and the Vipers hang at the rock while the camp shoots them: Onyx-56 lost 18 Vipers at the Rock XXL
-- 7094 (723/403) in front of the camp at 730/412.
--
-- Removes every rock whose effective radius (config radius * scale) is at least 2 m within the bands
-- plus 15 m, and on the way up from the Phase 2 bases to the L10 band (x 145-1095, y 300-410): the
-- players drive north and the camera looks north, so a rock there hides a camp as well. Ids are those of PROD on 2026-12-24 (local = PROD dump db_2026_12_24); each row is also
-- matched on its position, so a different object with the same id is never touched. Idempotent.
-- After running: warm restart of the planet.

DELETE p FROM TERRAIN_OBJECT_POSITION p
JOIN TERRAIN_OBJECT t ON p.terrainObjectEntity_id = t.id
JOIN (
    SELECT 7106 id, 619 x, 564 y UNION ALL
    SELECT 7102, 669, 523 UNION ALL
    SELECT 7094, 723, 403 UNION ALL
    SELECT 7099, 553, 506 UNION ALL
    SELECT 7105, 668, 553 UNION ALL
    SELECT 36316, 375, 430 UNION ALL
    SELECT 14327, 626, 501 UNION ALL
    SELECT 36315, 411, 462 UNION ALL
    SELECT 7295, 181, 478 UNION ALL
    SELECT 6691, 810, 482 UNION ALL
    SELECT 6684, 148, 424 UNION ALL
    SELECT 7107, 690, 562 UNION ALL
    SELECT 6686, 562, 578 UNION ALL
    SELECT 6673, 506, 498 UNION ALL
    SELECT 6690, 810, 562 UNION ALL
    -- the way up from the bases
    SELECT 14328, 696, 352 UNION ALL
    SELECT 6680, 794, 338 UNION ALL
    SELECT 6666, 634, 394 UNION ALL
    SELECT 6697, 674, 314 UNION ALL
    SELECT 21684, 354, 323 UNION ALL
    SELECT 28995, 454, 318 UNION ALL
    SELECT 28991, 366, 340 UNION ALL
    SELECT 28993, 360, 335
) r ON r.id = p.id AND ABS(p.x - r.x) < 1 AND ABS(p.y - r.y) < 1
WHERE p.planet = 117 AND t.internalName LIKE 'Rock%';
