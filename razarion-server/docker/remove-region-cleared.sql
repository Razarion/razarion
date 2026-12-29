-- The automatic sale when leaving the island is gone, and with it ConditionTrigger.REGION_CLEARED
-- (2026-12-29): since planet 1 is one round island nobody has to clear it. Quest 488 "Clear the Noob
-- Island" is in no level any more. Its row stays, because players have passed it, but without condition
-- and tip: a server without the trigger cannot read a row that still names it.
--
-- Has to run before the server without REGION_CLEARED starts; the old one does not mind. Changes
-- nothing while a level still offers the quest or a player still has it. Can be run again.
SET @free = (SELECT (SELECT COUNT(*) FROM SERVER_LEVEL_QUEST_ENTRY WHERE quest_id = 488)
                  + (SELECT COUNT(*) FROM RAZARION_USER WHERE activeQuest_id = 488) = 0);
SET @cond = (SELECT c.id FROM QUEST q JOIN QUEST_CONDITION c ON c.id = q.conditionConfigEntity_id
             WHERE q.id = 488 AND c.conditionTrigger = 'REGION_CLEARED' AND @free);
SET @cmp = (SELECT comparisonConfig_id FROM QUEST_CONDITION WHERE id = @cond);
SET @place = (SELECT placeConfig_id FROM QUEST_COMPARISON WHERE id = @cmp);

START TRANSACTION;
UPDATE QUEST SET conditionConfigEntity_id = NULL, tipString = NULL, tipActorItemType_id = NULL, tipGroup = NULL
WHERE id = 488 AND conditionConfigEntity_id = @cond;
DELETE FROM QUEST_CONDITION WHERE id = @cond;
DELETE FROM QUEST_COMPARISON WHERE id = @cmp;
DELETE FROM PLACE_CONFIG_POSITION_POLYGON WHERE OWNER_ID = @place;
DELETE FROM PLACE_CONFIG WHERE id = @place;
COMMIT;

SELECT COUNT(*) AS region_cleared_left FROM QUEST_CONDITION WHERE conditionTrigger = 'REGION_CLEARED';
