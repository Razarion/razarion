-- Ground decals under the fixed buildings of the region-bot camps. Camps have no bot ground (the ground
-- box of an outpost), so a building stands on bare terrain unless its type carries a ground decal
-- (BaseItemType.groundDecalRadius, drawn by babylon-base-item.impl.ts for items that do not move).
-- The Tesla (2) and the Extractor (3.5) had one; the Refinery of the garrison camps and the Uplink of the
-- Uplink camps (a copy of the Spire, which stands on its outposts' ground box) had none.
--   Uplink   radius 2.25 -> decal 3.5 (the Extractor's, same footprint)
--   Refinery radius 3.45 -> decal 4   (also under the Refineries of the Badger outpost, on its ground box)
-- Static config: reload static (POST /rest/planet-mgmt-controller/reloadStatic) and a warm planet restart;
-- open game pages get it with their next load. Idempotent; run after q412-spire-camps.sql (the Uplink).

UPDATE BASE_ITEM_TYPE SET groundDecalRadius = 3.5 WHERE internalName = '(Bot2) Uplink' AND groundDecalRadius IS NULL;
UPDATE BASE_ITEM_TYPE SET groundDecalRadius = 4 WHERE internalName = '(Bot1) Refinery' AND groundDecalRadius IS NULL;

SELECT id, internalName, radius, groundDecalRadius FROM BASE_ITEM_TYPE
WHERE internalName IN ('(Bot2) Uplink', '(Bot1) Refinery', '(Bot1) Tesla', '(Bot1) Extractor');
