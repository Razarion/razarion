package com.btxtech.server.gameengine;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;
import java.util.function.Predicate;
import com.btxtech.server.service.engine.PlanetRouteService;
import org.springframework.beans.factory.annotation.Autowired;
import com.btxtech.server.rest.CallSign;
import com.btxtech.server.model.engine.BackupPlanetOverview;
import com.btxtech.server.service.engine.EngineEventExecutor;
import com.btxtech.server.service.engine.PlanetBackupService;
import com.btxtech.server.service.engine.PlanetCrudService;
import com.btxtech.server.service.engine.ServerGameEngineService;
import com.btxtech.server.service.engine.ServerLevelQuestService;
import com.btxtech.server.service.engine.ServerInventoryService;
import com.btxtech.server.service.engine.StaticGameConfigService;
import com.btxtech.server.service.history.HistoryService;
import com.btxtech.server.service.tracking.MetaConversionService;
import com.btxtech.server.service.tracking.RedditConversionService;
import com.btxtech.server.service.tracking.XConversionService;
import com.btxtech.server.service.tracking.UserActivityService;
import com.btxtech.server.user.UserService;
import com.btxtech.shared.dto.ServerGameEngineConfig;
import com.btxtech.shared.gameengine.InitializeService;
import com.btxtech.shared.gameengine.datatypes.BackupPlanetInfo;
import com.btxtech.shared.gameengine.datatypes.BoxContent;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.datatypes.packets.PlayerBaseInfo;
import com.btxtech.shared.gameengine.datatypes.packets.QuestProgressInfo;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.BaseRestoreProvider;
import com.btxtech.shared.gameengine.planet.BoxService;
import com.btxtech.shared.gameengine.planet.GameLogicListener;
import com.btxtech.shared.gameengine.planet.GameLogicService;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.PlanetTickListener;
import com.btxtech.shared.gameengine.planet.ResourceService;
import com.btxtech.shared.gameengine.planet.SynchronizationSendingContext;
import com.btxtech.shared.gameengine.planet.bot.BotService;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncBoxItem;
import com.btxtech.shared.gameengine.planet.model.SyncResourceItem;
import com.btxtech.shared.gameengine.planet.quest.QuestService;
import com.fasterxml.jackson.core.JsonProcessingException;
import jakarta.inject.Provider;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.Map;
import java.util.Queue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

@Service
public class ServerGameEngineControl implements GameLogicListener, BaseRestoreProvider, PlanetTickListener {
    private final Logger logger = LoggerFactory.getLogger(ServerGameEngineControl.class);
    private final Object reloadLook = new Object();
    private PlanetRouteService planetRouteService;
    private DeadEndProtection deadEndProtection;
    private final InitializeService initializeService;
    private final PlanetService planetService;
    private final StaticGameConfigService staticGameConfigPersistence;
    private final GameLogicService gameLogicService;
    private final ClientGameConnectionService clientGameConnectionService;
    private final ClientSystemConnectionService systemConnectionService;
    private final ServerGameEngineService serverGameEngineService;
    private final PlanetCrudService planetCrudService;
    private final QuestService questService;
    private final UserService userService;
    private final BaseItemService baseItemService;
    private final BotService botService;
    private final ResourceService resourceService;
    private final BoxService boxService;
    private final PlanetBackupService planetBackupService;
    private final UserActivityService userActivityService;
    private final RedditConversionService redditConversionService;
    private final XConversionService xConversionService;
    private final MetaConversionService metaConversionService;
    private final ServerInventoryService serverInventoryService;
    private final HistoryService historyService;
    // Provider breaks the cycle: ServerLevelQuestService injects Provider<ServerGameEngineControl>.
    private final Provider<ServerLevelQuestService> serverLevelQuestService;
    private final EngineEventExecutor engineEventExecutor;
    /** See runInTick. */
    private final Queue<Runnable> inTick = new ConcurrentLinkedQueue<>();
    /**
     * How long the base stays after its player left for another planet: the client shows the units
     * being picked up (departure-show.ts), some six seconds, more on a slow phone.
     */
    static final long DEPARTURE_MILLIS = 10_000;
    /** How long the automatic backup waits for the next tick: the planet may be standing still. */
    private static final long SNAPSHOT_WAIT_SECONDS = 10;
    /** Players who left for another planet, and when (System.nanoTime) their base goes. */
    private final Map<String, Long> departures = new ConcurrentHashMap<>();
    private boolean running;

    public ServerGameEngineControl(InitializeService initializeService,
                                   PlanetService planetService,
                                   BoxService boxService,
                                   StaticGameConfigService staticGameConfigPersistence,
                                   GameLogicService gameLogicService,
                                   ClientGameConnectionService clientGameConnectionService,
                                   ClientSystemConnectionService systemConnectionService,
                                   ServerGameEngineService serverGameEngineService,
                                   PlanetCrudService planetCrudService,
                                   QuestService questService,
                                   UserService userService,
                                   BaseItemService baseItemService,
                                   BotService botService,
                                   ResourceService resourceService, PlanetBackupService planetBackupService,
                                   UserActivityService userActivityService,
                                   RedditConversionService redditConversionService,
                                   XConversionService xConversionService,
                                   MetaConversionService metaConversionService,
                                   ServerInventoryService serverInventoryService,
                                   HistoryService historyService,
                                   Provider<ServerLevelQuestService> serverLevelQuestService,
                                   EngineEventExecutor engineEventExecutor) {
        this.initializeService = initializeService;
        this.planetService = planetService;
        this.boxService = boxService;
        this.staticGameConfigPersistence = staticGameConfigPersistence;
        this.gameLogicService = gameLogicService;
        this.clientGameConnectionService = clientGameConnectionService;
        this.systemConnectionService = systemConnectionService;
        this.serverGameEngineService = serverGameEngineService;
        this.planetCrudService = planetCrudService;
        this.questService = questService;
        this.userService = userService;
        this.baseItemService = baseItemService;
        this.botService = botService;
        this.resourceService = resourceService;
        this.planetBackupService = planetBackupService;
        this.userActivityService = userActivityService;
        this.redditConversionService = redditConversionService;
        this.xConversionService = xConversionService;
        this.metaConversionService = metaConversionService;
        this.serverInventoryService = serverInventoryService;
        this.historyService = historyService;
        this.serverLevelQuestService = serverLevelQuestService;
        this.engineEventExecutor = engineEventExecutor;
    }

    public void start(BackupPlanetInfo backupPlanetInfo, boolean activateQuests) {
        ServerGameEngineConfig serverGameEngineConfig = serverGameEngineService.serverGameEngineConfig();
        PlanetConfig planetConfig = planetCrudService.read(serverGameEngineConfig.getPlanetConfigId());
        // Read again on every start, a warm restart too: that is how PvP is switched off without a deploy
        logger.info("Starting planet {} '{}', pvp={}", planetConfig.getId(), planetConfig.getInternalName(), planetConfig.isPvp());
        BackupPlanetInfo finaBackupPlanetInfo = setupBackupPlanetInfo(backupPlanetInfo, planetConfig);
        // No start position: the server runs the planet for everybody and holds the whole
        // height map in memory anyway. Null asks for all of it, which is what it needs.
        planetService.initialise(planetConfig, GameEngineMode.MASTER, serverGameEngineService.readMasterPlanetConfig(), null, () -> {
            gameLogicService.setGameLogicListener(this);
            if (finaBackupPlanetInfo != null) {
                planetService.restoreBases(finaBackupPlanetInfo, this);
            }
            planetService.start();
            planetService.addTickListener(this);
            // Start bots BEFORE resources/boxes so their realm and ground footprints are registered
            // when getFreeRandomPosition/isFreePosition run the bot-realm/ground exclusion. Otherwise
            // the botRunners list is still empty at placement time and resources spawn inside the
            // bot realm and on the bot ground plateau.
            botService.startBots(serverGameEngineConfig.getBotConfigs());
            resourceService.startResourceRegions();
            boxService.startBoxRegions(serverGameEngineService.readBoxRegionConfigs());
            planetService.enableTracking(false);
        }, failText -> logger.error("TerrainSetup failed: " + failText));
        if (activateQuests) {
            activateQuests(finaBackupPlanetInfo);
        }
        running = true;
    }

    private BackupPlanetInfo setupBackupPlanetInfo(BackupPlanetInfo backupPlanetInfo, PlanetConfig planetConfig) {
        BackupPlanetInfo info = backupPlanetInfo;
        if (info == null) {
            try {
                info = planetBackupService.loadLastBackup(planetConfig.getId());
            } catch (Throwable t) {
                logger.error("Error loadLastBackup", t);
                return null;
            }
        }
        if (info != null && planetRouteService != null && planetRouteService.isConfigured()) {
            int dropped = dropBasesOf(info, this::isOnForeignPlanet);
            if (dropped > 0) {
                logger.info("Backup of planet {}: {} bases of players of another planet not restored", planetConfig.getId(), dropped);
            }
        }
        return info;
    }

    /** Set by Spring; a setter so the tests can build the control without it. */
    @Autowired(required = false)
    public void setPlanetRouteService(PlanetRouteService planetRouteService) {
        this.planetRouteService = planetRouteService;
    }

    /** As setPlanetRouteService. */
    @Autowired(required = false)
    public void setDeadEndProtection(DeadEndProtection deadEndProtection) {
        this.deadEndProtection = deadEndProtection;
    }

    private boolean isOnForeignPlanet(String userId) {
        try {
            Integer levelId = userService.getUserContextTransactional(userId).getLevelId();
            return levelId != null && planetRouteService.foreignPlanetPath(levelId) != null;
        } catch (Exception e) {
            return false;   // no such user any more: the restore deals with it as before
        }
    }

    /**
     * Planet split: the planet a player is on follows his level. A base in this planet's backup of a
     * player who belongs to the other planet - the L1-L11 players on the old big planet the day it
     * became planet 2 - would stand there for good: no server would ever clean it up. It is left out,
     * with its units; the player starts on his own planet. Returns how many bases were left out.
     */
    static int dropBasesOf(BackupPlanetInfo info, Predicate<String> foreignUser) {
        if (info.getPlayerBaseInfos() == null) {
            return 0;
        }
        Set<Integer> dropped = new HashSet<>();
        info.setPlayerBaseInfos(new ArrayList<>(info.getPlayerBaseInfos().stream().filter(base -> {
            boolean drop = base.getUserId() != null && foreignUser.test(base.getUserId());
            if (drop) {
                dropped.add(base.getBaseId());
            }
            return !drop;
        }).toList()));
        if (!dropped.isEmpty() && info.getSyncBaseItemInfos() != null) {
            info.setSyncBaseItemInfos(new ArrayList<>(info.getSyncBaseItemInfos().stream()
                    .filter(item -> !dropped.contains(item.getBaseId())).toList()));
        }
        return dropped.size();
    }

    public void reloadStatic() {
        synchronized (reloadLook) {
            long time = System.currentTimeMillis();
            initializeService.setStaticGameConfig(staticGameConfigPersistence.loadStaticGameConfig());
            logger.info("reloadStatic(). Time used: " + (System.currentTimeMillis() - time));
        }
    }

//    public void restartBots() {
//        synchronized (reloadLook) {
//            botService.killAllBots();
//            botService.startBots(serverGameEngineCrudPersistence.readBotConfigs());
//        }
//    }

    public void restartResourceRegions() {
        synchronized (reloadLook) {
            resourceService.reloadResourceRegions(serverGameEngineService.readMasterPlanetConfig().getResourceRegionConfigs());
        }
    }

    public void restartBoxRegions() {
        synchronized (reloadLook) {
            boxService.stopBoxRegions();
            boxService.startBoxRegions(serverGameEngineService.readBoxRegionConfigs());
        }
    }

    public void restartPlanet() {
        if (!running) {
            return;
        }
        long time = System.currentTimeMillis();
        BackupPlanetInfo backupPlanetInfo = planetService.backup();
        stop();
        start(backupPlanetInfo, false);
        logger.info("ServerGameEngineControl.restartPlanet() in: " + (System.currentTimeMillis() - time));
    }

    public void backupPlanet() throws JsonProcessingException {
        if (!running) {
            return;
        }
        long time = System.currentTimeMillis();
        BackupPlanetInfo backupPlanetInfo = planetService.backup();
        planetBackupService.saveBackup(backupPlanetInfo);
        logger.info("ServerGameEngineControl.backupPlanet() in: " + (System.currentTimeMillis() - time));
    }

    /**
     * The backup of a shutdown does not exist after a crash; without this one everything since the last
     * deploy would be gone, and on Nemesis the bases stay for good.
     * <p>
     * The snapshot is taken between two ticks, on the tick thread; only the saving happens here. An
     * empty planet is not saved: the newest backup is what the next start loads, and after a failed
     * restore it must not be an empty one.
     */
    @Scheduled(initialDelayString = "${razarion.planet.auto-backup-minutes:30}",
            fixedDelayString = "${razarion.planet.auto-backup-minutes:30}", timeUnit = TimeUnit.MINUTES)
    public void backupPlanetAutomatically() {
        if (!running) {
            return;
        }
        try {
            CompletableFuture<BackupPlanetInfo> snapshot = new CompletableFuture<>();
            AtomicLong snapshotMillis = new AtomicLong();
            runInTick(() -> {
                long time = System.currentTimeMillis();
                try {
                    snapshot.complete(planetService.backup());
                } catch (Throwable t) {
                    snapshot.completeExceptionally(t);
                }
                snapshotMillis.set(System.currentTimeMillis() - time);
            });
            BackupPlanetInfo backupPlanetInfo = snapshot.get(SNAPSHOT_WAIT_SECONDS, TimeUnit.SECONDS);
            if (backupPlanetInfo.getPlayerBaseInfos().isEmpty()) {
                logger.info("Automatic backup skipped: no player base on the planet");
                return;
            }
            long time = System.currentTimeMillis();
            planetBackupService.saveAutomaticBackup(backupPlanetInfo);
            logger.info("Automatic backup: {} bases, {} ms in the tick, {} ms to save",
                    backupPlanetInfo.getPlayerBaseInfos().size(), snapshotMillis.get(), System.currentTimeMillis() - time);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            logger.warn("Automatic backup failed", e);
        }
    }

    public void restorePlanet(BackupPlanetOverview backupPlanetOverview) {
        long time = System.currentTimeMillis();
        BackupPlanetInfo backupPlanetInfo = planetBackupService.loadBackup(backupPlanetOverview);
        stop();
        start(backupPlanetInfo, true);
        logger.info("ServerGameEngineControl.restorePlanet() in: " + (System.currentTimeMillis() - time));
    }

    private void activateQuests(BackupPlanetInfo backupPlanetInfo) {
        // Re-register the in-memory quest-progress conditions for all users with a persisted active
        // quest and restore their backed-up progress. Without this the quest stays "active" in the DB
        // but never tracks progress after a restart, so it can never be fulfilled.
        serverLevelQuestService.get().reactivatePersistedQuests(backupPlanetInfo);
    }

    public void stop() {
        planetService.removeTickListener(this);
        if (running) {
            planetService.stop();
            botService.killAllBots();
        }
    }

    public void shutdown() {
        logger.info("ServerGameEngineControl.shutdown()");
        try {
            if (running) {
                planetBackupService.saveBackup(planetService.backup());
            }
        } catch (Throwable t) {
            logger.warn(t.getMessage(), t);
        }
        try {
            stop();
        } catch (Throwable t) {
            logger.warn(t.getMessage(), t);
        }
    }

    public void onLevelChanged(String userId, int levelId) {
        runInTick(() -> baseItemService.updateLevel(userId, levelId));
    }

    /**
     * The player goes to a planet another server runs (docs/game-design/planet-split.md): the base
     * here goes, as if surrendered. Level, xp, unlocks and crystals live with the user, not the base.
     * <p>
     * Not at once, but after {@link #DEPARTURE_MILLIS}: until then the client shows the departure with
     * the units that stand there. It does not depend on the client - a player who reloads or loses the
     * connection in between loses the base all the same, and after a restart of the server the restore
     * leaves it out (isOnForeignPlanet).
     */
    public void leavePlanet(String userId) {
        departures.put(userId, nanoTime() + TimeUnit.MILLISECONDS.toNanos(DEPARTURE_MILLIS));
    }

    /** Overridden in the test. */
    long nanoTime() {
        return System.nanoTime();
    }

    private void removeDepartedBases() {
        if (departures.isEmpty()) {
            return;
        }
        long now = nanoTime();
        departures.entrySet().removeIf(departure -> {
            if (now - departure.getValue() < 0) {
                return false;
            }
            try {
                baseItemService.surrenderHumanBase(departure.getKey());
            } catch (Throwable t) {
                logger.warn("Removing the base of departed user {} failed", departure.getKey(), t);
            }
            return true;
        });
    }

    /**
     * Pays the Razarion a quest rewards. A player without a base gets nothing - there is nowhere to
     * put it, and a quest is passed with a base anyway.
     */
    public void addRazarion(String userId, int razarion) {
        runInTick(() -> {
            PlayerBaseFull playerBase = baseItemService.getPlayerBaseFull4UserId(userId);
            if (playerBase == null) {
                logger.warn("No base for user {} - {} Razarion quest reward dropped", userId, razarion);
                return;
            }
            playerBase.addResource(razarion);
            gameLogicService.onResourcesBalanceChanged(playerBase, (int) playerBase.getResources());
        });
    }

    /**
     * A change to the world asked for from another thread - the EngineEventExecutor, a REST call - is
     * carried out at the end of the next tick, on the tick thread. Adding to a base's Razarion is
     * read, add, write: from the side it could overwrite what a harvester or a build did in the tick
     * at the same moment, or be overwritten by it.
     */
    private void runInTick(Runnable change) {
        inTick.add(change);
    }

    @Override
    public void onBaseCreated(PlayerBaseFull playerBase) {
        clientGameConnectionService.onBaseCreated(playerBase);
        // History logs all bases (bots too, for debugging); tracking/conversion stays human-only.
        historyService.onBaseCreated(playerBase);
        if (playerBase.getUserId() != null) {
            this.userActivityService.onBaseCreated(playerBase.getUserId(), playerBase.getBaseId());
            redditConversionService.sendBuilderDeployedEvent(playerBase.getUserId());
            xConversionService.sendBuilderDeployedEvent(playerBase.getUserId());
            metaConversionService.sendBuilderDeployedEvent(playerBase.getUserId());
        }
    }

    @Override
    public void onBaseDeleted(PlayerBase playerBase, PlayerBase actor) {
        clientGameConnectionService.onBaseDeleted(playerBase);
        historyService.onBaseDefeated(playerBase, actor);
    }

    @Override
    public void onSpawnSyncItemStart(SyncBaseItem syncBaseItem) {
        clientGameConnectionService.onSyncItemSpawnStart(syncBaseItem);
        // No history here on purpose: this is the spawn/build-progress start, not a finished unit.
        // ITEM_CREATED is logged from the finished/created hooks (onFactorySyncItem/onBuildingSyncItem/onSpawnSyncItemNoSpan).
    }

    @Override
    public void onProjectileFired(SyncBaseItem syncBaseItem, int targetSyncBaseItemId, com.btxtech.shared.datatypes.DecimalPosition targetPosition) {
        // The fire event is the only authoritative trigger the client can rely on for
        // bot-controlled units: the worker's local prediction is reactive (the server has
        // already reset reloadProgress to 0 by the time the worker syncs the new target),
        // so without this broadcast the first bot bolt is silently dropped while damage
        // still lands via SyncBaseItemInfo.
        clientGameConnectionService.onProjectileFired(syncBaseItem.getId(), targetSyncBaseItemId, targetPosition);
    }

    @Override
    public void onSpawnSyncItemNoSpan(SyncBaseItem syncBaseItem) {
        // Item spawned fully ready (no spawn animation) - a finished unit.
        historyService.onItemCreated(syncBaseItem);
    }

    @Override
    public void onBuildingSyncItem(SyncBaseItem syncBaseItem, SyncBaseItem createdBy) {
        historyService.onItemCreated(syncBaseItem);
    }

    @Override
    public void onFactorySyncItem(SyncBaseItem syncBaseItem, SyncBaseItem createdBy) {
        historyService.onItemCreated(syncBaseItem);
    }

    @Override
    public void onSyncBaseItemKilledMaster(SyncBaseItem syncBaseItem, SyncBaseItem actor) {
        clientGameConnectionService.onSyncItemRemoved(syncBaseItem, true);
        historyService.onItemDestroyed(syncBaseItem, actor);
    }

    @Override
    public void onSyncBaseItemRemoved(SyncBaseItem syncBaseItem) {
        clientGameConnectionService.onSyncItemRemoved(syncBaseItem, false);
        historyService.onItemDestroyed(syncBaseItem, null);
    }

    @Override
    public void onResourceCreated(SyncResourceItem syncResourceItem) {
        clientGameConnectionService.onSyncResourceItemCreated(syncResourceItem);
        // TODO itemTrackerPersistence.onResourceCreated(syncResourceItem);
    }

    @Override
    public void onResourceDeleted(SyncResourceItem syncResourceItem) {
        clientGameConnectionService.onSyncItemRemoved(syncResourceItem, false);
        // TODO itemTrackerPersistence.onResourceDeleted(syncResourceItem);
    }

    @Override
    public void onBoxCreated(SyncBoxItem syncBoxItem) {
        clientGameConnectionService.onSyncBoxCreated(syncBoxItem);
        historyService.onBoxDropped(syncBoxItem);
    }

    @Override
    public void onSyncBoxDeleted(SyncBoxItem box, com.btxtech.shared.gameengine.planet.BoxDeletionReason reason) {
        clientGameConnectionService.onSyncItemRemoved(box, false);
        if (reason == com.btxtech.shared.gameengine.planet.BoxDeletionReason.EXPIRED) {
            historyService.onBoxExpired(box);
        } else if (reason != com.btxtech.shared.gameengine.planet.BoxDeletionReason.PICKED) {
            // PICKED is already covered by BOX_PICKED + the per-content events; avoid a duplicate row.
            historyService.onBoxDeleted(box);
        }
    }

    @Override
    public void onBotEnrageUp(String botName, com.btxtech.shared.gameengine.datatypes.config.bot.BotEnragementStateConfig botEnragementStateConfig, PlayerBase actor) {
        historyService.onBotEnrageUp(botName, botEnragementStateConfig, actor);
    }

    @Override
    public void onBotEnrageNormal(String botName, com.btxtech.shared.gameengine.datatypes.config.bot.BotEnragementStateConfig botEnragementStateConfig) {
        historyService.onBotEnrageNormal(botName, botEnragementStateConfig);
    }

    /** From the tick: crystals and inventory are written to MariaDB, so not in it. */
    @Override
    public void onBoxPicked(String userId, BoxContent boxContent) {
        engineEventExecutor.execute("box picked by " + userId, () -> {
            serverInventoryService.onBoxPicked(userId, boxContent);
            systemConnectionService.onBoxPicked(userId, boxContent);
        });
    }

    @Override
    public void onBuildRejected(SyncBaseItem builder, Integer itemTypeId) {
        String userId = builder.getBase() != null ? builder.getBase().getUserId() : null;
        if (userId == null) {
            return; // a bot
        }
        engineEventExecutor.execute("build rejected for " + userId, () -> systemConnectionService.onBuildRejected(userId, itemTypeId));
    }

    @Override
    public void onQuestProgressUpdate(String userId, QuestProgressInfo questProgressInfo) {
        systemConnectionService.onQuestProgressInfo(userId, questProgressInfo);
    }

    @Override
    public void onResourcesBalanceChanged(PlayerBase playerBase, int resources) {
        clientGameConnectionService.sendResourcesBalanceChanged(playerBase, resources);
    }

    public PlanetConfig getPlanetConfig() {
        return planetService.getPlanetConfig();
    }

    public void updateUserName(String userId, String name) {
        PlayerBase playerBase = baseItemService.getPlayerBase4UserId(userId);
        if (playerBase != null) {
            playerBase = baseItemService.changeBaseNameChanged(playerBase.getBaseId(), name);
            clientGameConnectionService.onBaseNameChanged(playerBase);
        }
    }

    @Override
    public Integer getLevel(PlayerBaseInfo playerBaseInfo) {
        if (playerBaseInfo.getUserId() == null) {
            throw new IllegalStateException("Can not restore base with id: " + playerBaseInfo.getBaseId() + " name: " + playerBaseInfo.getName() + " may be this is a bot");
        }
        return userService.getUserContextTransactional(playerBaseInfo.getUserId()).getLevelId();

    }

    @Override
    public Map<Integer, Integer> getUnlockedItemLimit(PlayerBaseInfo playerBaseInfo) {
        if (playerBaseInfo.getUserId() == null) {
            throw new IllegalStateException("Can not restore base with id: " + playerBaseInfo.getBaseId() + " name: " + playerBaseInfo.getName() + " may be this is a bot");
        }
        return userService.getUserContextTransactional(playerBaseInfo.getUserId()).getUnlockedItemLimit();
    }

    @Override
    public String getName(PlayerBaseInfo playerBaseInfo) {
        if (playerBaseInfo.getUserId() == null) {
            throw new IllegalStateException("Can not restore base with id: " + playerBaseInfo.getBaseId() + " name: " + playerBaseInfo.getName() + " may be this is a bot");
        }
        // As at the base's creation (ClientGameConnection, CREATE_BASE): his call sign without a name
        return CallSign.baseName(userService.getUserContextTransactional(playerBaseInfo.getUserId()).getName(), playerBaseInfo.getUserId());
    }

    @Override
    public void onPostTick(SynchronizationSendingContext synchronizationSendingContext) {
        Runnable change;
        while ((change = inTick.poll()) != null) {
            try {
                change.run();
            } catch (Throwable t) {
                logger.warn("Change in tick failed", t);
            }
        }
        removeDepartedBases();
        if (deadEndProtection != null) {
            deadEndProtection.onPostTick(departures::containsKey);
        }
//        Set<SyncBaseItem> tmpAlreadySentSyncBaseItems = alreadySentSyncBaseItems;
//        alreadySentSyncBaseItems = new HashSet<>();
//        pathingChangesDisruptor.onPostTick(synchronizationSendingContext.getCollisions(), tmpAlreadySentSyncBaseItems);
    }
}
