-- Nemesis, players of L12 to L21, after 1-quests.sql and with no planet 2 server running. RUN ONCE: a second run would
-- raise L13 to L17 again; it is refused while the marker table exists.
--
-- The quests of old L13 to L17 sit one level higher now, so these players go up one level: they keep the quests they
-- are at. L12 stays (its old quests are L13 now), L18 stays (it holds the quests of old L17 and L18), L19 to L21 stay.
-- Everybody starts the level again: the levels before it passed, this one and everything after it open, xp 0.
-- Crystals and unlocks stay; what the player has not unlocked yet is still offered.
CREATE TABLE nemesis_n_player (id INT PRIMARY KEY, oldLevel INT NOT NULL, level INT NOT NULL);

START TRANSACTION;
INSERT INTO nemesis_n_player
  SELECT u.id, l.number, l.number + (l.number BETWEEN 13 AND 17) FROM RAZARION_USER u JOIN LEVEL l ON l.id = u.level_id WHERE l.number BETWEEN 12 AND 21;
CREATE TEMPORARY TABLE nemesis_quest AS
  SELECT e.quest_id AS quest, l.number AS level FROM SERVER_LEVEL_QUEST_ENTRY e
  JOIN SERVER_LEVEL_QUEST s ON s.id = e.serverLevelQuest JOIN LEVEL l ON l.id = s.minimalLevel_id WHERE s.serverGameEngineConfig = 4;

DELETE c FROM USER_COMPLETED_QUEST c JOIN nemesis_n_player p ON p.id = c.`razarion-user` JOIN nemesis_quest q ON q.quest = c.quest;
INSERT INTO USER_COMPLETED_QUEST (quest, `razarion-user`)
  SELECT q.quest, p.id FROM nemesis_n_player p JOIN nemesis_quest q ON q.level < p.level;
UPDATE RAZARION_USER u JOIN nemesis_n_player p ON p.id = u.id JOIN LEVEL l ON l.number = p.level
  SET u.level_id = l.id, u.xp = 0, u.activeQuest_id = NULL;

-- Both must be 0: players off their level, players with a quest of their level passed
SELECT (SELECT COUNT(*) FROM RAZARION_USER u JOIN LEVEL l ON l.id = u.level_id JOIN nemesis_n_player p ON p.id = u.id WHERE l.number <> p.level) AS wrong_level,
       (SELECT COUNT(*) FROM USER_COMPLETED_QUEST c JOIN nemesis_n_player p ON p.id = c.`razarion-user` JOIN nemesis_quest q ON q.quest = c.quest WHERE q.level >= p.level) AS passed_too_early,
       (SELECT COUNT(*) FROM nemesis_n_player) AS players;
COMMIT;
