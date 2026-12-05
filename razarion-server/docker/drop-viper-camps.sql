-- Removes the region bot "(Bot2) Viper camps" (phase2-unlock-rhythm.sql) for good, with its camp region,
-- realm, items and their places. On PROD 2026-12-02..04 it was not needed and was in the way:
--   - Quest 492 (L12, kill 6) counts any enemy item. The six players who passed it killed at the Uplink
--     camps and the Spire outposts (38 of 41 kills), never at a Viper camp; the one player who attacked a
--     Viper camp lost 4 of his units and did not finish.
--   - The camps stood in the strip of the Spire outposts (x 121 / 273, y ~400) and shot 16 units of 6 of
--     32 level-10 players on their way to the Spire of quest 403.
--   - Their realms (r20) took room in the narrow strip where the Uplink camps often found no spot.
-- Takes effect with restart bots (POST /rest/planet-mgmt-controller/restartBots). Idempotent.

CREATE TEMPORARY TABLE viper_camps_gone AS
SELECT id, realm_id, campRegion_id FROM BOT_CONFIG WHERE internalName = '(Bot2) Viper camps';
CREATE TEMPORARY TABLE viper_camps_gone_places AS
SELECT i.place_id AS id FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
WHERE e.botConfig IN (SELECT id FROM viper_camps_gone) AND i.place_id IS NOT NULL
UNION
SELECT i.spreadPlace_id FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
WHERE e.botConfig IN (SELECT id FROM viper_camps_gone) AND i.spreadPlace_id IS NOT NULL
UNION SELECT realm_id FROM viper_camps_gone WHERE realm_id IS NOT NULL
UNION SELECT campRegion_id FROM viper_camps_gone WHERE campRegion_id IS NOT NULL;

DELETE FROM QUEST_COMPARISON_BOT WHERE botConfig IN (SELECT id FROM viper_camps_gone);
DELETE FROM SERVER_GAME_ENGINE_BOT_CONFIG WHERE botConfigId IN (SELECT id FROM viper_camps_gone);
DELETE i FROM BOT_CONFIG_BOT_ITEM i
    JOIN BOT_CONFIG_ENRAGEMENT_STATE_CONFIG e ON e.id = i.botEnragementStateConfig
WHERE e.botConfig IN (SELECT id FROM viper_camps_gone);
DELETE FROM BOT_CONFIG_ENRAGEMENT_STATE_CONFIG WHERE botConfig IN (SELECT id FROM viper_camps_gone);
DELETE FROM BOT_CONFIG_GROUND_BOX_POSITIONS WHERE OWNER_ID IN (SELECT id FROM viper_camps_gone);
DELETE FROM BOT_CONFIG_GROUND_BOX_SLOPES WHERE botConfig IN (SELECT id FROM viper_camps_gone);
DELETE FROM BOT_CONFIG WHERE id IN (SELECT id FROM viper_camps_gone);
DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID IN (SELECT id FROM viper_camps_gone_places);
DELETE FROM PLACE_CONFIG WHERE id IN (SELECT id FROM viper_camps_gone_places);

SELECT COUNT(*) AS viper_camps_removed FROM viper_camps_gone;
DROP TEMPORARY TABLE viper_camps_gone_places;
DROP TEMPORARY TABLE viper_camps_gone;
