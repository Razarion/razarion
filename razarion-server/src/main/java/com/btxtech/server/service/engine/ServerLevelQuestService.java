package com.btxtech.server.service.engine;

import com.btxtech.server.gameengine.ClientSystemConnectionService;
import com.btxtech.server.gameengine.ServerGameEngineControl;
import com.btxtech.server.gameengine.ServerUnlockService;
import com.btxtech.server.model.engine.LevelEntity;
import com.btxtech.server.model.engine.quest.QuestBackendInfo;
import com.btxtech.server.model.history.GameHistoryType;
import com.btxtech.server.service.history.HistoryService;
import com.btxtech.server.service.tracking.MetaConversionService;
import com.btxtech.server.service.tracking.RedditConversionService;
import com.btxtech.server.service.tracking.XConversionService;
import com.btxtech.server.service.tracking.UserActivityService;
import com.btxtech.server.user.UserService;
import com.btxtech.shared.datatypes.LifecyclePacket;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.SlaveQuestInfo;
import com.btxtech.shared.gameengine.datatypes.BackupPlanetInfo;
import com.btxtech.shared.gameengine.datatypes.config.ConditionTrigger;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.config.QuestConfig;
import com.btxtech.shared.gameengine.planet.quest.QuestListener;
import com.btxtech.shared.gameengine.planet.quest.QuestService;
import jakarta.inject.Provider;
import jakarta.transaction.Transactional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

@Service
public class ServerLevelQuestService implements QuestListener {
    private final Logger logger = LoggerFactory.getLogger(ServerLevelQuestService.class);
    private final QuestService questService;
    private final ServerGameEngineService serverGameEngineCrudPersistence;
    private final LevelCrudService levelCrudPersistence;
    private final UserService userService;
    private final ClientSystemConnectionService clientSystemConnectionService;
    private final Provider<ServerGameEngineControl> serverGameEngineControlInstance;
    private final ServerUnlockService serverUnlockService;
    private final QuestConfigService questConfigService;
    private final UserActivityService userActivityService;
    private final RedditConversionService redditConversionService;
    private final XConversionService xConversionService;
    private final MetaConversionService metaConversionService;
    private final HistoryService historyService;
    private final EngineEventExecutor engineEventExecutor;
    private final PlanetRouteService planetRouteService;

    public ServerLevelQuestService(QuestService questService,
                                   ServerGameEngineService serverGameEngineCrudPersistence,
                                   LevelCrudService levelCrudPersistence,
                                   UserService userService,
                                   ClientSystemConnectionService clientSystemConnectionService,
                                   Provider<ServerGameEngineControl> serverGameEngineControlInstance,
                                   ServerUnlockService serverUnlockService,
                                   QuestConfigService questConfigService,
                                   UserActivityService userActivityService,
                                   RedditConversionService redditConversionService,
                                   XConversionService xConversionService,
                                   MetaConversionService metaConversionService,
                                   HistoryService historyService,
                                   EngineEventExecutor engineEventExecutor,
                                   PlanetRouteService planetRouteService) {
        this.planetRouteService = planetRouteService;
        this.engineEventExecutor = engineEventExecutor;
        this.questService = questService;
        this.serverGameEngineCrudPersistence = serverGameEngineCrudPersistence;
        this.levelCrudPersistence = levelCrudPersistence;
        this.userService = userService;
        this.clientSystemConnectionService = clientSystemConnectionService;
        this.serverGameEngineControlInstance = serverGameEngineControlInstance;
        this.serverUnlockService = serverUnlockService;
        this.questConfigService = questConfigService;
        this.userActivityService = userActivityService;
        this.redditConversionService = redditConversionService;
        this.xConversionService = xConversionService;
        this.metaConversionService = metaConversionService;
        this.historyService = historyService;
        questService.addQuestListener(this);
    }

    public SlaveQuestInfo getSlaveQuestInfo(String userId) {
        SlaveQuestInfo slaveQuestInfo = new SlaveQuestInfo();
        QuestConfig activeQuest = userService.findActiveQuestConfig4CurrentUser(userId);
        if (activeQuest != null) {
            resolveStartRegionIfNeeded(activeQuest);
        }
        slaveQuestInfo.setActiveQuest(activeQuest);
        slaveQuestInfo.setQuestProgressInfo(questService.getQuestProgressInfo(userId));
        return slaveQuestInfo;
    }

    /**
     * Called by QuestService from inside the planet tick, when the unit that fulfilled the condition is
     * ticked. Everything that follows reads and writes the databases, so it runs on the
     * EngineEventExecutor, not in the tick.
     */
    @Override
    public void onQuestPassed(String userId, QuestConfig questConfig) {
        engineEventExecutor.execute("quest " + questConfig.getId() + " passed by " + userId, () -> passQuest(userId, questConfig));
    }

    private void passQuest(String userId, QuestConfig questConfig) {
        clientSystemConnectionService.onQuestPassed(userId, questConfig);
        /*
         * The Razarion reward was configurable in the editor and never paid - only the xp below
         * was. Nobody noticed because no quest had one set. The tipped quests of levels 1-7 cost
         * 198 Razarion against a start of 100, and the harvester stops on an empty field, so a
         * beginner can end up in front of a greyed-out build button the tip points at.
         */
        if (questConfig.getRazarion() > 0) {
            serverGameEngineControlInstance.get().addRazarion(userId, questConfig.getRazarion());
        }
        // The same with the crystals: quest 392 promised one for the first unlock of the next planet and
        // never paid it. Before the level-up, which may send the player to the other planet.
        if (questConfig.getCrystal() > 0) {
            userService.persistAddCrystals(userId, questConfig.getCrystal());
        }
        UserContext userContext = userService.getUserContextTransactional(userId);
        // Check for level up
        int newXp = userContext.getXp() + questConfig.getXp();
        LevelEntity currentLevel = levelCrudPersistence.getEntity(userContext.getLevelId());
        userActivityService.onQuestPassed(userId, questConfig.getId(), currentLevel.getNumber());
        historyService.onQuestPassed(userId, questConfig.getId(), currentLevel.getNumber());
        redditConversionService.sendQuestPassedEvent(userId, questConfig.getId(), currentLevel.getNumber());
        xConversionService.sendQuestPassedEvent(userId, questConfig.getId(), currentLevel.getNumber());
        metaConversionService.sendQuestPassedEvent(userId, questConfig.getId(), currentLevel.getNumber());
        if (newXp >= currentLevel.getXp2LevelUp()) {
            LevelEntity newLevel = levelCrudPersistence.getNextLevel(currentLevel);
            if (newLevel != null) {
                userActivityService.onLevelUp(userId, newLevel.getNumber());
                redditConversionService.sendLevelUpEvent(userId, newLevel.getNumber());
                xConversionService.sendLevelUpEvent(userId, newLevel.getNumber());
                metaConversionService.sendLevelUpEvent(userId, newLevel.getNumber());
                if (applyLevelUp(userId, userContext, newLevel)) {
                    // Gone to another planet: its server activates the next quest there
                    userService.addCompletedServerQuest(userId, questConfig);
                    return;
                }
            } else {
                logger.warn("No next level found for: {}", currentLevel);
            }
        } else {
            userContext.xp(newXp);
            userService.persistXp(userId, newXp);
            clientSystemConnectionService.onXpChanged(userId, newXp);
        }
        userService.addCompletedServerQuest(userId, questConfig);
        // Activate next quest
        activateNextPossibleQuest(userId);
    }

    @Transactional
    public void setUserLevel(String userId, int levelId) {
        UserContext userContext = userService.getUserContext(userId);
        LevelEntity newLevel = levelCrudPersistence.getEntity(levelId);
        if (newLevel != null) {
            applyLevelUp(userId, userContext, newLevel);
        } else {
            logger.warn("No level found for id {}, user {} stays on level {}", levelId, userId, userContext.getLevelId());
        }
    }

    /**
     * Moves the user onto the given level: resets xp, tells client and game engine, then persists.
     * Shared by the xp path, the backend override and the dead-end safety net.
     * <p>
     * The {@link UserContext} comes from the caller because how it must be read depends on the thread:
     * {@link UserService#getUserContextTransactional} on the quest-listener path where no transaction is
     * open, the plain read behind the transactional backend entry points.
     */
    private boolean applyLevelUp(String userId, UserContext userContext, LevelEntity newLevel) {
        userContext.levelId(newLevel.getId());
        userContext.xp(0);
        historyService.onLevelUp(userId, newLevel);
        clientSystemConnectionService.onLevelUp(userId,
                userContext,
                serverUnlockService.hasAvailableUnlocks(userContext));
        serverGameEngineControlInstance.get().onLevelChanged(userId, newLevel.getId());
        userService.persistLevel(userId, newLevel);
        userService.persistXp(userId, 0);
        return leavePlanetIfForeign(userId, newLevel);
    }

    /**
     * The new level belongs to a planet another server runs (docs/game-design/planet-split.md):
     * the client shows the departure and reloads, straight to the planet's server, whose path the
     * packet carries. That server starts the player there. The base here goes once the departure is over.
     *
     * @return true if the player left this planet
     */
    private boolean leavePlanetIfForeign(String userId, LevelEntity newLevel) {
        String foreignPlanetPath = planetRouteService.foreignPlanetPath(newLevel.getId());
        if (foreignPlanetPath == null) {
            return false;
        }
        logger.info("User {} reached level {} and leaves for the planet at '{}'", userId, newLevel.getNumber(), foreignPlanetPath);
        serverGameEngineControlInstance.get().leavePlanet(userId);
        clientSystemConnectionService.sendLifecyclePacket(userId, new LifecyclePacket()
                .setType(LifecyclePacket.Type.PLANET_CHANGE)
                .setPlanetPath(foreignPlanetPath));
        return true;
    }

    /**
     * Puts a user at the given level for testing: every quest in the levels
     * <em>before</em> the target level is marked as passed, every quest from the
     * target level onward is left open, and the first open quest of the target
     * level is activated. Mirrors {@code complete-quests-to-level.ps1} but as a
     * single atomic backend operation that also activates the next quest.
     */
    @Transactional
    public void prepareUserAtLevel(String userId, int levelId) {
        LevelEntity targetLevel = levelCrudPersistence.getEntity(levelId);
        if (targetLevel == null) {
            throw new IllegalArgumentException("No level for id: " + levelId);
        }
        int targetLevelNumber = targetLevel.getNumber();
        // Completed = all quests of the levels strictly before the target level.
        List<Integer> completedQuestIds = questConfigService.readQuestBackendInfos().stream()
                .filter(info -> info.getLevelNumber() >= 0 && info.getLevelNumber() < targetLevelNumber)
                .map(QuestBackendInfo::getId)
                .toList();
        userService.setCompletedQuest(userId, completedQuestIds);
        // Move to the target level (persists level, resets xp, notifies client + engine).
        setUserLevel(userId, levelId);
        // Drop any active quest, then activate the first open quest of the target level.
        deactivateQuest(userId);
        activateNextPossibleQuest(userId);
    }

    public void activateNextPossibleQuest(String userId) {
        if (isOnForeignPlanet(userId)) {
            // Another server runs the planet of this player: its quests are activated there, and
            // the quests of this planet are not his - the dead-end rescue below would level him up
            return;
        }
        QuestConfig newQuest = userService.getAndSaveNewQuest(userId);
        while (newQuest == null && levelUpOutOfQuestDeadEnd(userId)) {
            newQuest = userService.getAndSaveNewQuest(userId);
        }
        if (newQuest != null) {
            // An UNLOCKED quest is event based: it only completes when an unlock actually
            // happens after activation (ServerUnlockService.unlockViaCrystals -> onUnlock).
            // If the player has already unlocked everything reachable at the current level
            // there is no unlock left to trigger it, so the quest would soft-lock the player
            // forever. Auto-complete it in that case instead of activating it.
            if (isUnfulfillableUnlockQuest(userId, newQuest)) {
                logger.info("Auto-completing unlock quest {} for user {}: no available unlocks left", newQuest.getId(), userId);
                passQuest(userId, newQuest);
                return;
            }
            historyService.onQuest(userId, newQuest, GameHistoryType.QUEST_ACTIVATED);
            resolveStartRegionIfNeeded(newQuest);
            clientSystemConnectionService.onQuestActivated(userId, newQuest);
            questService.activateCondition(userId, newQuest);
            clientSystemConnectionService.onQuestProgressInfo(userId, questService.getQuestProgressInfo(userId));
        } else {
            clientSystemConnectionService.onAllQuestsCompleted(userId);
        }
    }

    /**
     * Breaks a player out of a quest dead end by handing him the next level, or reports that there is
     * none left to hand out.
     * <p>
     * Quests are the only source of xp, and only quests up to the player's own level are reachable. A
     * player who has passed every one of them without collecting enough xp for the next level is stuck
     * for good: no quest, so no xp, so no level, so no quest. Nothing he can do in the game gets him out
     * of it. That is not supposed to happen - every level hands out exactly its {@code xp2LevelUp} worth
     * of quests - but it did on 2026-08-14, when a lost update took a player's level-up away and the
     * quest xp that should have replaced it was spent climbing the same level twice. He ended at 20/40 xp
     * with an empty quest list. Rather than trust that no future bug or config gap reproduces that, treat
     * an empty quest list below the top level as the dead end it is and level him up.
     * <p>
     * Logged as a warning: this firing at all means something upstream went wrong and wants looking at.
     *
     * @return true when the player was moved up a level and it is worth asking for a quest again
     */
    private boolean levelUpOutOfQuestDeadEnd(String userId) {
        // getAndSaveNewQuest also answers null while a quest is still running. That is the normal case
        // (the client asks on every reconnect), not a dead end - leave it alone.
        if (userService.findActiveQuestConfig4CurrentUser(userId) != null) {
            return false;
        }
        UserContext userContext = userService.getUserContextTransactional(userId);
        LevelEntity currentLevel = levelCrudPersistence.getEntity(userContext.getLevelId());
        LevelEntity nextLevel = levelCrudPersistence.getNextLevel(currentLevel);
        if (nextLevel == null) {
            // Top level: he really has played through everything there is.
            return false;
        }
        logger.warn("User {} ran out of quests on level {} with {} of {} xp - levelling him up to {} to break the dead end",
                userId, currentLevel.getNumber(), userContext.getXp(), currentLevel.getXp2LevelUp(), nextLevel.getNumber());
        // Gone to another planet: nothing more to ask for here
        return !applyLevelUp(userId, userContext, nextLevel);
    }

    private boolean isUnfulfillableUnlockQuest(String userId, QuestConfig questConfig) {
        if (questConfig.getConditionConfig() == null
                || questConfig.getConditionConfig().getConditionTrigger() != ConditionTrigger.UNLOCKED) {
            return false;
        }
        // getUserContextTransactional (not getUserContext): toUserContext() reads LAZY relations
        // (levelUnlockEntities, level). This runs from the quest-listener path (EngineEventExecutor)
        // where no transaction is open, so the non-transactional variant would throw
        // LazyInitializationException.
        return !serverUnlockService.hasAvailableUnlocks(userService.getUserContextTransactional(userId));
    }

    public List<QuestConfig> readOpenQuestForDialog(UserContext userContext) {
        if (!isActiveQuestSwitchable(userContext.getUserId())) {
            return List.of();
        }
        return serverGameEngineCrudPersistence.getQuests4Dialog(levelCrudPersistence.getEntity(userContext.getLevelId()), readActiveOrPassedQuestIds(userContext));
    }

    /**
     * The player's own choice from the quest list. Refused while the active quest is not
     * {@link QuestConfig#isSwitchable() switchable}: the list is not offered then, so a request
     * here comes from an old client or from outside - and would throw the guided quest away.
     * The backend's {@link #activateQuestBackend} is not bound by it.
     */
    @Transactional
    public void activateQuestByPlayer(UserContext userContext, int questId) {
        if (!isActiveQuestSwitchable(userContext.getUserId())) {
            throw new IllegalStateException("Active quest can not be switched. User: " + userContext.getUserId() + " quest: " + questId);
        }
        activateQuest(userContext, questId);
    }

    private boolean isActiveQuestSwitchable(String userId) {
        QuestConfig activeQuest = userService.findActiveQuestConfig4CurrentUser(userId);
        return activeQuest == null || activeQuest.isSwitchable();
    }

    @Transactional
    public List<Integer> readActiveOrPassedQuestIds(UserContext userContext) {
        return userService.findActivePassedQuestId(userContext.getUserId());
    }


    @Transactional
    public void activateQuestBackend(String userId, int questId) {
        activateQuest(userService.getUserContext(userId), questId);
    }

    @Transactional
    public void deactivateQuestBackend(String userId) {
        deactivateQuest(userId);
    }

    @Transactional // Needs to be @Transactional if a quest if fulfilled during activation and a new quest is activated
    public void activateQuest(UserContext userContext, int questId) {
        String userId = userContext.getUserId();
        deactivateQuest(userId);
        QuestConfig newQuest = serverGameEngineCrudPersistence.getAndVerifyQuest(userContext.getLevelId(), questId);
        if (readActiveOrPassedQuestIds(userContext).contains(newQuest.getId())) {
            throw new IllegalArgumentException("Given quest is passed");
        }

        userService.setActiveQuest(userId, newQuest.getId());
        historyService.onQuest(userId, newQuest, GameHistoryType.QUEST_ACTIVATED);
        resolveStartRegionIfNeeded(newQuest);
        clientSystemConnectionService.onQuestActivated(userId, newQuest);
        questService.activateCondition(userId, newQuest);
        clientSystemConnectionService.onQuestProgressInfo(userId, questService.getQuestProgressInfo(userId));
    }

    public List<QuestBackendInfo> getQuestBackendInfos() {
        return questConfigService.readQuestBackendInfos();
    }

    /**
     * Re-registers the live quest-progress condition for every user with a persisted active quest and
     * then restores the backed-up progress counters. Must run on planet (re)start/restore: the active
     * quest identity survives in the DB and the progress counter in the planet backup, but
     * {@link QuestService}'s progressMap is in-memory only and is empty after a fresh start. Without
     * this, every progress trigger silently no-ops and the quest can never be fulfilled.
     * The activateCondition-then-restore order is required: {@link QuestService#restore} looks up the
     * already re-registered progress and skips it otherwise.
     */
    public void reactivatePersistedQuests(BackupPlanetInfo backupPlanetInfo) {
        Map<String, QuestConfig> activeQuests = userService.findActiveQuests4Users();
        activeQuests.forEach((userId, questConfig) -> {
            if (isOnForeignPlanet(userId)) {
                return; // his quest runs on the server of his planet
            }
            try {
                resolveStartRegionIfNeeded(questConfig);
                questService.activateCondition(userId, questConfig);
            } catch (Throwable t) {
                logger.error("Could not reactivate persisted quest {} for user {}", questConfig.getId(), userId, t);
            }
        });
        questService.restore(backupPlanetInfo);
    }

    private void deactivateQuest(String userId) {
        if (questService.hasActiveQuest(userId)) {
            questService.deactivateActorCondition(userId);
            clientSystemConnectionService.onQuestActivated(userId, null);
            QuestConfig oldQuest = userService.getActiveQuest(userId);
            userService.clearActiveQuest(userId);
            historyService.onQuest(userId, oldQuest, GameHistoryType.QUEST_DEACTIVATED);
        }
    }

    private boolean isOnForeignPlanet(String userId) {
        if (!planetRouteService.isConfigured()) {
            return false;
        }
        Integer levelId = userService.getUserContextTransactional(userId).getLevelId();
        return levelId != null && planetRouteService.foreignPlanetPath(levelId) != null;
    }

    private void resolveStartRegionIfNeeded(QuestConfig questConfig) {
        if (questConfig.getConditionConfig() != null
                && questConfig.getConditionConfig().getComparisonConfig() != null
                && questConfig.getConditionConfig().getComparisonConfig().getStartRegionId() != null) {
            int startRegionId = questConfig.getConditionConfig().getComparisonConfig().getStartRegionId();
            PlaceConfig startRegion = serverGameEngineCrudPersistence.getStartRegionById(startRegionId);
            if (startRegion != null) {
                questConfig.getConditionConfig().getComparisonConfig().setPlaceConfig(startRegion);
            } else {
                logger.warn("startRegionId is set but no start region found for id: {}", startRegionId);
            }
        }
    }
}