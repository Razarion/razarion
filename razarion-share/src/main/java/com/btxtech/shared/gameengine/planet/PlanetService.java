package com.btxtech.shared.gameengine.planet;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.InitialSlaveSyncItemInfo;
import com.btxtech.shared.dto.MasterPlanetConfig;
import com.btxtech.shared.gameengine.InitializeService;
import com.btxtech.shared.gameengine.datatypes.BackupPlanetInfo;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.planet.energy.EnergyService;
import com.btxtech.shared.gameengine.planet.pathing.PathingService;
import com.btxtech.shared.gameengine.planet.projectile.ProjectileService;
import com.btxtech.shared.gameengine.planet.quest.QuestService;
import com.btxtech.shared.gameengine.planet.terrain.TerrainService;
import com.btxtech.shared.system.ExceptionHandler;
import com.btxtech.shared.system.SimpleExecutorService;
import com.btxtech.shared.system.SimpleScheduledFuture;

import jakarta.inject.Inject;
import jakarta.inject.Singleton;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Date;
import java.util.function.Consumer;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Created by Beat
 * 13.07.2016.
 */
@Singleton
public class PlanetService implements Runnable { // Only available in worker. On ui part is GameUiControl
    // See Angular BabylonBaseItemImpl
    public static final int TICK_TIME_MILLI_SECONDS = 100; // Only access in testing
    // Exhausted resources come back on their slot: checked once a second, not every tick.
    private static final int RESOURCE_TICK_EVERY = 10;
    public static final int TICKS_PER_SECONDS = (int) (1000.0 / TICK_TIME_MILLI_SECONDS);
    public static final double TICK_FACTOR = (double) TICK_TIME_MILLI_SECONDS / 1000.0;
    private final Logger logger = Logger.getLogger(PlanetService.class.getName());
    /**
     * A tick gap or a tick longer than this is a standstill the players see: units freeze while the
     * picture keeps moving, and the fixed-rate schedule then runs the missed ticks back to back -
     * units fly to where they should have been. Reported as one [TickStall] line on the MASTER, so
     * it is visible on PROD where the full tracker is switched off.
     */
    private static final long TICK_STALL_MILLIS = 1000;
    private long lastTickStartMillis;
    private final InitializeService initializeService;
    private final PathingService pathingService;
    private final BaseItemService baseItemService;
    private final QuestService questService;
    private final BoxService boxService;
    private final ProjectileService projectileService;
    private final SyncItemContainerServiceImpl syncItemContainerService;
    private final TerrainService terrainService;
    private final ResourceService resourceService;
    private final EnergyService energyService;
    private final SyncService syncService;
    private final SimpleScheduledFuture scheduledFuture;
    private final Collection<PlanetTickListener> tickListeners = new ArrayList<>();
    private final PlanetServiceTracker planetServiceTracker = new PlanetServiceTracker();
    private final SlaveTickPacer slaveTickPacer = new SlaveTickPacer();
    private boolean pause;
    private PlanetConfig planetConfig;
    private long tickCount;
    private GameEngineMode gameEngineMode;

    @Inject
    public PlanetService(SyncService syncService,
                         EnergyService energyService,
                         ResourceService resourceService,
                         TerrainService terrainService,
                         SyncItemContainerServiceImpl syncItemContainerService,
                         ProjectileService projectileService,
                         BoxService boxService,
                         QuestService questService,
                         BaseItemService baseItemService,
                         PathingService pathingService,
                         SimpleExecutorService simpleExecutorService,
                         InitializeService initializeService) {
        this.syncService = syncService;
        this.energyService = energyService;
        this.resourceService = resourceService;
        this.terrainService = terrainService;
        this.syncItemContainerService = syncItemContainerService;
        this.projectileService = projectileService;
        this.boxService = boxService;
        this.questService = questService;
        this.baseItemService = baseItemService;
        this.pathingService = pathingService;
        this.initializeService = initializeService;
        scheduledFuture = simpleExecutorService.scheduleAtFixedRate(TICK_TIME_MILLI_SECONDS, false, this, SimpleExecutorService.Type.GAME_ENGINE);
    }
    // private List<DebugHelperStatic.TickData> tickDatas = new ArrayList<>();

    public void initialise(PlanetConfig planetConfig, GameEngineMode gameEngineMode, MasterPlanetConfig masterPlanetConfig, DecimalPosition startPosition, Runnable finishCallback, Consumer<String> failCallback) {
        this.planetConfig = planetConfig;
        this.gameEngineMode = gameEngineMode;
        syncItemContainerService.clear();
        terrainService.setup(planetConfig, startPosition, () -> {
            initializeService.setPlanetActivationEvent(new PlanetActivationEvent(planetConfig, gameEngineMode, masterPlanetConfig, PlanetActivationEvent.Type.INITIALIZE));
            finishCallback.run();
        }, failCallback);
    }

    public void start() {
        planetServiceTracker.clear();
        tickCount = 0;
        slaveTickPacer.reset();
        lastTickStartMillis = 0; // the time since the last run of the previous planet is no standstill
        scheduledFuture.start();
    }

    public void stop() {
        scheduledFuture.cancel();
        initializeService.setPlanetActivationEvent(new PlanetActivationEvent(null, null, null, PlanetActivationEvent.Type.STOP));
        syncItemContainerService.clear();
        terrainService.clean();
    }

    public BackupPlanetInfo backup() {
        BackupPlanetInfo backupPlanetInfo = new BackupPlanetInfo();
        backupPlanetInfo.setDate(new Date());
        backupPlanetInfo.setPlanetId(planetConfig.getId());
        baseItemService.fillBackup(backupPlanetInfo);
        questService.fillBackup(backupPlanetInfo);
        return backupPlanetInfo;
    }

    public void restoreBases(BackupPlanetInfo backupPlanetInfo, BaseRestoreProvider baseRestoreProvider) {
        long time = System.currentTimeMillis();
        baseItemService.restore(backupPlanetInfo, baseRestoreProvider);
        energyService.tick();
        logger.info("Backup from '" + backupPlanetInfo.getDate() + "' loaded in: " + (System.currentTimeMillis() - time));
    }

    @Override
    public void run() {
        if (pause) {
            lastTickStartMillis = 0; // a pause is not a standstill
            return;
        }
        if (gameEngineMode == GameEngineMode.MASTER) {
            tick();
            return;
        }
        for (int ticks = slaveTickPacer.ticksForThisRun(); ticks > 0; ticks--) {
            tick();
        }
    }

    /**
     * SLAVE: a tick info of the server arrived, for {@link SlaveTickPacer}. Before it is applied, at
     * the worker's tick count of its arrival.
     */
    public void onServerTickInfo(long serverTick) {
        slaveTickPacer.onTickInfo(serverTick, tickCount);
    }

    /**
     * SLAVE: the world came over the network ({@link SlaveTickPacer#startBehind}). Called by the game
     * connection after the initial sync, not by {@link #initialSlaveSyncItemInfo}: a slave fed in lock
     * step has no network to wait for.
     */
    public void startBehindServer() {
        slaveTickPacer.startBehind();
    }

    /**
     * SLAVE: runs the ticks up to the server's at once, the queued tick infos taken in on the way as in
     * {@link #run}. The units drive on where a jump of the tick count ({@link #setTickCount}) left them
     * standing until their next sync put them forward (LinkedGame 2026-12-23: 1.2 m crossing, 11 m in a
     * group of 25 on a phone under load).
     *
     * @param maxMillis a slow phone stops after this long: tick infos that queued up while the page stood
     *                  still come at once, each a catch-up of its own, and the page would freeze for their sum
     * @return false when it stopped short of the server's tick
     */
    public boolean fastForwardTo(long serverTick, long maxMillis) {
        long start = System.currentTimeMillis();
        while (tickCount < serverTick) {
            if (System.currentTimeMillis() - start > maxMillis) {
                slaveTickPacer.reset();
                return false;
            }
            tick();
        }
        slaveTickPacer.reset();
        return true;
    }

    private void tick() {
        try {
            SynchronizationSendingContext synchronizationSendingContext = null;
            if (gameEngineMode == GameEngineMode.MASTER) {
                synchronizationSendingContext = new SynchronizationSendingContext();
            }
            long tickStartMillis = System.currentTimeMillis();
            if (gameEngineMode == GameEngineMode.MASTER && lastTickStartMillis > 0
                    && tickStartMillis - lastTickStartMillis > TICK_STALL_MILLIS) {
                logger.warning("[TickStall] no tick for " + (tickStartMillis - lastTickStartMillis)
                        + " ms (scheduled every " + TICK_TIME_MILLI_SECONDS + " ms) before tick " + (tickCount + 1));
            }
            lastTickStartMillis = tickStartMillis;
            planetServiceTracker.startTick();
            // Apply server corrections BEFORE local tick to minimize SLAVE desync
            tickCount++;
            if (gameEngineMode != GameEngineMode.MASTER) {
                // The tick info of tick N is the server's state after tick N: it is the start of tick
                // N + 1. Taken in before tick N, the worker drove tick N once more from there and was a
                // tick ahead of its own count - an info that came after the worker's tick (40-160 ms
                // mobile network) was taken as it is and put the unit back by a tick, each unit of a
                // group at another time (LinkedGame 2026-12-22: corrections up to 15 m).
                baseItemService.processPendingReceivedTickInfos(tickCount - 1);
            }
            questService.tick();
            planetServiceTracker.afterQuestService();
            long afterQuest = System.currentTimeMillis();
            pathingService.tick(synchronizationSendingContext, gameEngineMode == GameEngineMode.MASTER);
            planetServiceTracker.afterPathingService();
            long afterPathing = System.currentTimeMillis();
            if (gameEngineMode == GameEngineMode.MASTER) {
                // Server-authoritative replan of units ORCA cannot free. The new path propagates to
                // clients via TickInfo (notifySendSyncBaseItem); SLAVE clients never replan locally.
                pathingService.replanStuckItems(syncService::notifySendSyncBaseItem);
            }
            long afterReplan = System.currentTimeMillis();
            baseItemService.tick();
            planetServiceTracker.afterBaseItemService();
            long afterBaseItems = System.currentTimeMillis();
            projectileService.tick();
            planetServiceTracker.afterProjectileService();
            energyService.tick();
            planetServiceTracker.afterEnergyService();
            boxService.tick();
            if (gameEngineMode == GameEngineMode.MASTER && tickCount % RESOURCE_TICK_EVERY == 0) {
                resourceService.tick();
            }
            planetServiceTracker.afterBoxService();
            long afterOthers = System.currentTimeMillis();
            notifyTickListeners(synchronizationSendingContext);
            planetServiceTracker.afterTickListener();
            long afterListeners = System.currentTimeMillis();
            syncService.sendTickInfo(tickCount);
            planetServiceTracker.endTick();
            long tickMillis = System.currentTimeMillis() - tickStartMillis;
            if (gameEngineMode == GameEngineMode.MASTER && tickMillis > TICK_STALL_MILLIS) {
                // Which part of the tick, so a stall can be traced to its cause from the log alone.
                // 16.10.2026 21:46-22:36 UTC the planet ran 608 ticks of 1-5 s and the line said
                // nothing but the total.
                logger.warning("[TickStall] tick " + tickCount + " took " + tickMillis + " ms: quest="
                        + (afterQuest - tickStartMillis) + " pathing=" + (afterPathing - afterQuest)
                        + " replan=" + (afterReplan - afterPathing) + " baseItems=" + (afterBaseItems - afterReplan)
                        + " projectile+energy+box=" + (afterOthers - afterBaseItems)
                        + " listeners=" + (afterListeners - afterOthers)
                        + " send=" + (System.currentTimeMillis() - afterListeners));
            }

            // DebugHelperStatic.appendAfterTick(tickDatas, tickCount, syncItemContainerService);
        } catch (Throwable t) {
            ExceptionHandler.handleExceptionOnlyOnce(s -> logger.log(Level.SEVERE, s, t), t.getMessage(), t);
        }
    }

    public PlanetConfig getPlanetConfig() {
        return planetConfig;
    }

    public boolean isPause() {
        return pause;
    }

    public void setPause(boolean pause) {
        this.pause = pause;
    }

    public void addTickListener(PlanetTickListener planetTickListener) {
        tickListeners.add(planetTickListener);
    }

    public void removeTickListener(PlanetTickListener planetTickListener) {
        tickListeners.remove(planetTickListener);
    }

    private void notifyTickListeners(SynchronizationSendingContext synchronizationSendingContext) {
        for (PlanetTickListener tickListener : tickListeners) {
            try {
                tickListener.onPostTick(synchronizationSendingContext);
            } catch (Throwable t) {
                ExceptionHandler.handleExceptionOnlyOnce(s -> logger.log(Level.SEVERE, s, t), t.getMessage(), t);
            }
        }
    }

    public InitialSlaveSyncItemInfo generateSlaveSyncItemInfo(String userId) {
        InitialSlaveSyncItemInfo initialSlaveSyncItemInfo = new InitialSlaveSyncItemInfo();
        initialSlaveSyncItemInfo.setTickCount(tickCount);
        initialSlaveSyncItemInfo.setSyncBaseItemInfos(baseItemService.getSyncBaseItemInfos());
        initialSlaveSyncItemInfo.setPlayerBaseInfos(baseItemService.getPlayerBaseInfos());
        PlayerBase playerBase = baseItemService.getPlayerBase4UserId(userId);
        if (playerBase != null) {
            initialSlaveSyncItemInfo.setActualBaseId(playerBase.getBaseId());
        }
        initialSlaveSyncItemInfo.setSyncResourceItemInfos(resourceService.getSyncResourceItemInfos());
        initialSlaveSyncItemInfo.setSyncBoxItemInfos(boxService.getSyncBoxItemInfos());
        return initialSlaveSyncItemInfo;
    }

    public void enableTracking(boolean track) {
        planetServiceTracker.setRunning(track);
        pathingService.enableTracking(track);
    }

    /**
     * Applies the server's full picture of the world.
     * <p>
     * The server sends this on every connection, reconnects included, and it describes the whole
     * world rather than what changed. Applied onto a world that is already populated it collides
     * with itself on every id - which is what happened on PROD on 2026-08-30 and left a player
     * watching a factory that never finished and units that had vanished.
     * <p>
     * So a snapshot that arrives into a populated world replaces it rather than adding to it. The
     * first connection is untouched: there the container is empty, nothing is cleared, and the path
     * is exactly what it always was. Only the reconnect - the one that is broken today - behaves
     * differently.
     */
    public void initialSlaveSyncItemInfo(InitialSlaveSyncItemInfo initialSlaveSyncItemInfo) {
        this.tickCount = (long) initialSlaveSyncItemInfo.getTickCount();
        slaveTickPacer.reset();
        if (!syncItemContainerService.isEmpty()) {
            baseItemService.clearSlave();
            resourceService.clearSlave();
            boxService.clearSlave();
            syncItemContainerService.clear();
        }
        resourceService.setupSlave(initialSlaveSyncItemInfo);
        baseItemService.setupSlave(initialSlaveSyncItemInfo);
        boxService.setupSlave(initialSlaveSyncItemInfo);
    }

    public long getTickCount() {
        return this.tickCount;
    }

    public void setTickCount(long tickCount) {
        this.tickCount = tickCount;
        slaveTickPacer.reset();
    }

    public GameEngineMode getGameEngineMode() {
        return gameEngineMode;
    }
}
