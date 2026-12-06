-- A bigger ground decal under the (Bot1) Tesla: 2 -> 3.5, as the Extractor and the Uplink.
--
-- Since 2026-12-06 a garrison camp of the noob island is the Tesla alone (noob-garrison-tesla-only.sql);
-- the Refinery took its decal of radius 4 with it and the camp looked bare. The decal is drawn under
-- every Tesla (babylon-base-item.impl.ts, items that do not move) and cannot be clicked, so it gives the
-- camp a footprint without a second target. Other Teslas stand at least ~15 m apart (Tesla land, Water
-- back, Isalnd), so the decals do not overlap.
--
-- Idempotent. Afterwards a warm planet restart; players see it after a reload of the page.

UPDATE BASE_ITEM_TYPE SET groundDecalRadius = 3.5 WHERE internalName = '(Bot1) Tesla';

SELECT id, internalName, radius, groundDecalRadius FROM BASE_ITEM_TYPE
WHERE internalName IN ('(Bot1) Tesla', '(Bot1) Extractor', '(Bot2) Uplink');
