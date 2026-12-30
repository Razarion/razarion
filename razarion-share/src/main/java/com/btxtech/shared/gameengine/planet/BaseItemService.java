package com.btxtech.shared.gameengine.planet;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.planet.model.SyncPhysicalMovable;
import com.btxtech.shared.gameengine.planet.quest.PlayerTargetRule;
import com.btxtech.shared.dto.InitialSlaveSyncItemInfo;
import com.btxtech.shared.dto.UseInventoryItem;
import com.btxtech.shared.gameengine.InitializeService;
import com.btxtech.shared.gameengine.InventoryTypeService;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.LevelService;
import com.btxtech.shared.gameengine.datatypes.BackupPlanetInfo;
import com.btxtech.shared.gameengine.datatypes.Character;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.InventoryItem;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.command.BaseCommand;
import com.btxtech.shared.gameengine.datatypes.command.FactoryCancelQueueCommand;
import com.btxtech.shared.gameengine.datatypes.command.FactoryCommand;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotConfig;
import com.btxtech.shared.gameengine.datatypes.exception.BaseDoesNotExistException;
import com.btxtech.shared.gameengine.datatypes.exception.HouseSpaceExceededException;
import com.btxtech.shared.gameengine.datatypes.exception.InsufficientFundsException;
import com.btxtech.shared.gameengine.datatypes.exception.ItemDoesNotExistException;
import com.btxtech.shared.gameengine.datatypes.exception.ItemLimitExceededException;
import com.btxtech.shared.gameengine.datatypes.exception.NoSuchItemTypeException;
import com.btxtech.shared.gameengine.datatypes.exception.NotYourBaseException;
import com.btxtech.shared.gameengine.datatypes.exception.PositionTakenException;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.packets.PlayerBaseInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBaseItemInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncItemDeletedInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncPhysicalAreaInfo;
import com.btxtech.shared.gameengine.datatypes.packets.TickInfo;
import com.btxtech.shared.gameengine.planet.energy.EnergyService;
import com.btxtech.shared.gameengine.planet.bot.BotCampSpawner;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncItem;
import com.btxtech.shared.gameengine.planet.model.SyncResourceItem;
import com.btxtech.shared.gameengine.planet.quest.QuestService;
import com.btxtech.shared.gameengine.planet.terrain.TerrainService;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainTypeNotAllowedException;
import com.btxtech.shared.utils.CollectionUtils;
import com.btxtech.shared.utils.MathHelper;

import jakarta.inject.Inject;
import jakarta.inject.Singleton;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.PriorityQueue;
import java.util.Queue;
import java.util.Set;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.stream.Collectors;

/**
 * Created by Beat
 * 15.07.2016.
 */
@Singleton // Rename to BaseService
public class BaseItemService {
    private static final double ITEM_SELL_FACTOR = 0.5;
    // Search radius (m) for a free spawn position if the requested base spawn position is occupied
    private static final double SPAWN_FREE_POSITION_SEARCH_RADIUS = 20;
    private final Logger logger = Logger.getLogger(BaseItemService.class.getName());
    /**
     * A server correction that moves one of the player's own units further than this is a jump the
     * player sees. Units move below 1 unit per tick, and a correction of an in-sync unit is well under
     * that; 3 units is a divergence.
     */
    private static final double SYNC_SNAP_DISTANCE = 3;
    /** At most one [SyncSnap] line per unit in this time, so one diverged unit cannot eat the forwarding budget. */
    private static final long SYNC_SNAP_LOG_INTERVAL_MILLIS = 5000;
    /**
     * The server sends a unit that is on its way this often, not only on events. Client and server
     * simulate the drive each by itself, and in a crowded group fight they part: the client drove its
     * own way at full speed while the server had the unit elsewhere, until the next event corrected it
     * - jumps up to 249 m (PROD [SyncSnap] 21.-23.10.2026, localIdle=false). A drift of two seconds
     * stays small enough not to be seen as a jump.
     */
    public static final int MOVING_SYNC_TICKS = 2 * PlanetService.TICKS_PER_SECONDS;
    /** Counts the master's ticks, for MOVING_SYNC_TICKS. */
    private int masterTickCount;
    /** The player this engine runs for; only a SLAVE worker sets it. Null on the server. */
    private String localUserId;
    /**
     * And at most one line in this time over all units: once the server sends moving units every
     * MOVING_SYNC_TICKS, a whole group can go apart in the same second, and the forwarding budget
     * (20 lines in 10 s) is shared with telemetry and real errors.
     */
    private static final long SYNC_SNAP_ANY_LOG_INTERVAL_MILLIS = 1000;
    /** Units within this distance count as the crowd around a unit in [SyncSnap]. */
    private static final double SYNC_SNAP_CROWD_DISTANCE = 4;
    private final Map<Integer, Long> lastSyncSnapLog = new HashMap<>();
    private long lastSyncSnapAnyLog;
    /** When the server last corrected each of the player's own units: how long the two went apart for. */
    private final Map<Integer, Long> lastServerSync = new HashMap<>();
    private final GameLogicService gameLogicService;
    private final SyncItemContainerServiceImpl syncItemContainerService;
    private final LevelService levelService;
    private final ItemTypeService itemTypeService;
    private final EnergyService energyService;
    private final InventoryTypeService inventoryTypeService;
    private final BoxService boxService;
    private final TerrainService terrainService;
    private final GuardingItemService guardingItemService;
    private final SyncService syncService;
    private final QuestService questService;
    private final Map<Integer, PlayerBase> bases = new HashMap<>();
    private final Collection<SyncBaseItem> activeItems = new ArrayList<>();
    private final Collection<SyncBaseItem> activeItemQueue = new ArrayList<>();
    private final Queue<BaseCommand> commandQueue = new LinkedList<>();
    private final PriorityQueue<TickInfo> pendingReceivedTickInfos = new PriorityQueue<>(Comparator.comparingDouble(TickInfo::getTickCount));
    /**
     * Ids the server deleted, kept on the slave so an older tick info cannot bring the item back.
     * A delete is applied at once, tick infos wait in pendingReceivedTickInfos until the worker's tick
     * catches up - one sent before the delete then arrived after it, and an unknown id in a tick
     * info is created without question. Units killed or sold minutes earlier lived on in the client
     * that way and were sent along in commands (PROD 14.-16.10.2026: "sell all" of quest 488). The
     * server never reuses an id, so a tombstone stays right; the oldest go first above the cap.
     */
    private final Set<Integer> deletedSlaveIds = new LinkedHashSet<>();
    private static final int DELETED_SLAVE_IDS_MAX = 10000;
    private int lastBaseItId = 1;
    private PlanetConfig planetConfig;
    private GameEngineMode gameEngineMode;

    @Inject
    public BaseItemService(SyncService syncService,
                           GuardingItemService guardingItemService,
                           TerrainService terrainService,
                           BoxService boxService,
                           InventoryTypeService inventoryTypeService,
                           EnergyService energyService,
                           ItemTypeService itemTypeService,
                           LevelService levelService,
                           SyncItemContainerServiceImpl syncItemContainerService,
                           GameLogicService gameLogicService,
                           InitializeService initializeService,
                           QuestService questService) {
        this.syncService = syncService;
        this.guardingItemService = guardingItemService;
        this.terrainService = terrainService;
        this.boxService = boxService;
        this.inventoryTypeService = inventoryTypeService;
        this.energyService = energyService;
        this.itemTypeService = itemTypeService;
        this.levelService = levelService;
        this.syncItemContainerService = syncItemContainerService;
        this.gameLogicService = gameLogicService;
        this.questService = questService;

        initializeService.receivePlanetActivationEvent(this::onPlanetActivation);
    }

    private void onPlanetActivation(PlanetActivationEvent planetActivationEvent) {
        activeItems.clear();
        activeItemQueue.clear();
        bases.clear();
        pendingReceivedTickInfos.clear();
        guardingItemService.init(planetActivationEvent.getGameEngineMode());
        lastBaseItId = 1;
        if (planetActivationEvent.getType() == PlanetActivationEvent.Type.INITIALIZE) {
            gameEngineMode = planetActivationEvent.getGameEngineMode();
            planetConfig = planetActivationEvent.getPlanetConfig();

        }
    }

    /**
     * Drops every base and every base item this client knows about, before a fresh snapshot is
     * applied. Only ever called on a slave, and only on a reconnect - see
     * PlanetService#initialSlaveSyncItemInfo.
     * <p>
     * Deliberately not {@link #removeSyncItem}: that is the path for an item that died, and it
     * carries base bookkeeping, energy accounting and an onBaseRemoved that quests listen to.
     * Nothing died here. The UI is told the item is gone - which on the worker is a plain id in the
     * removed list, not the explosion that a kill produces - and the maps are emptied.
     */
    public void clearSlave() {
        for (PlayerBase playerBase : new ArrayList<>(bases.values())) {
            // Source level 8 here - this module is compiled to WASM by TeaVM.
            if (playerBase instanceof PlayerBaseFull) {
                PlayerBaseFull playerBaseFull = (PlayerBaseFull) playerBase;
                for (SyncBaseItem syncBaseItem : new ArrayList<SyncBaseItem>(playerBaseFull.getItems())) {
                    try {
                        gameLogicService.onSyncBaseItemRemoved(syncBaseItem);
                    } catch (Throwable t) {
                        logger.log(Level.WARNING, "BaseItemService.clearSlave failed for item id=" + syncBaseItem.getId() + ": " + t.getMessage(), t);
                    }
                }
            }
        }
        synchronized (bases) {
            bases.clear();
        }
        activeItems.clear();
        activeItemQueue.clear();
        pendingReceivedTickInfos.clear();
        deletedSlaveIds.clear();
        lastBaseItId = 1;
    }

    /** See {@link #deletedSlaveIds}. Also for an id the slave never knew: the delete came first. */
    public void rememberDeletedSlave(int syncItemId) {
        if (deletedSlaveIds.size() >= DELETED_SLAVE_IDS_MAX) {
            Iterator<Integer> oldest = deletedSlaveIds.iterator();
            oldest.next();
            oldest.remove();
        }
        deletedSlaveIds.add(syncItemId);
    }

    public void setupSlave(InitialSlaveSyncItemInfo initialSlaveSyncItemInfo) {
        for (PlayerBaseInfo playerBaseInfo : initialSlaveSyncItemInfo.getPlayerBaseInfos()) {
            try {
                createBaseSlave(playerBaseInfo);
            } catch (Throwable t) {
                logger.log(Level.WARNING, t.getMessage(), t);
            }
        }

        Map<SyncBaseItem, SyncBaseItemInfo> tmp = new HashMap<>();
        for (SyncBaseItemInfo syncBaseItemInfo : initialSlaveSyncItemInfo.getSyncBaseItemInfos()) {
            try {
                SyncBaseItem syncBaseItem = createSyncBaseItemSlave(syncBaseItemInfo, getPlayerBase4BaseId(syncBaseItemInfo.getBaseId()));
                tmp.put(syncBaseItem, syncBaseItemInfo);
            } catch (Throwable t) {
                logger.log(Level.WARNING, t.getMessage(), t);
            }
        }

        for (Map.Entry<SyncBaseItem, SyncBaseItemInfo> entry : tmp.entrySet()) {
            try {
                synchronizeActivateSlave(entry.getKey(), entry.getValue());
            } catch (Throwable t) {
                logger.log(Level.WARNING, t.getMessage(), t);
            }
        }
    }

    public PlayerBaseFull getFirstHumanBase() {
        synchronized (bases) {
            for (PlayerBase playerBase : bases.values()) {
                if (playerBase.getCharacter().isHuman()) {
                    return (PlayerBaseFull) playerBase;
                }
            }
        }
        throw new IllegalStateException("No human base found");
    }

    public PlayerBaseFull createHumanBase(int startRazarion, int levelId, Map<Integer, Integer> unlockedItemLimit, String userId, String name) {
        return createBaseMaster(name, Character.HUMAN, startRazarion, levelId, unlockedItemLimit, userId, null);
    }

    public void surrenderHumanBase(String userId) {
        PlayerBaseFull playerBase = getPlayerBaseFull4UserId(userId);
        if (playerBase == null) {
            return;
        }
        if (playerBase.getItems().isEmpty()) {
            // Nothing to remove, so nothing below would report the base gone.
            gameLogicService.onSurrenderBase(playerBase);
            synchronized (bases) {
                bases.remove(playerBase.getBaseId());
            }
            energyService.onBaseKilled(playerBase);
            return;
        }
        // Removing the last item reports the base gone (removeSyncItem -> onBaseRemoved). Reporting
        // the surrender as well sent every client a second BASE_DELETED for a base it had already
        // dropped, and wrote BASE_DEFEATED into the history twice.
        while (!playerBase.getItems().isEmpty()) {
            removeSyncItem(CollectionUtils.getFirst(playerBase.getItems()));
        }
    }

    public PlayerBaseFull createHumanBaseWithBaseItem(int levelId, Map<Integer, Integer> unlockedItemLimit, String userId, String name, DecimalPosition position) {
        surrenderHumanBase(userId);
        PlayerBaseFull playerBase = null;
        try {
            playerBase = createHumanBase(planetConfig.getStartRazarion(), levelId, unlockedItemLimit, userId, name);
            BaseItemType startBaseItemType = itemTypeService.getBaseItemType(planetConfig.getStartBaseItemTypeId());
            spawnSyncBaseItem(startBaseItemType, freeSpawnPosition(startBaseItemType, position), 0, playerBase, false);
        } catch (Exception e) {
            if (playerBase != null) {
                // If something went wrong with the base create.
                // Prevent user from having a base without any units - and a unit without a base: the
                // start unit is in the base and on the planet once spawnSyncBaseItem got that far, and
                // dropping only the base left it there (PROD 2026-12-03, every backup failed on it).
                // Removing the last item removes the base as well.
                removeBaseAfterFailedCreate(playerBase);
            }
            logger.log(Level.WARNING, e.getMessage(), e);
            throw e;
        }
        return playerBase;
    }

    private void removeBaseAfterFailedCreate(PlayerBaseFull playerBase) {
        try {
            if (playerBase.getItems().isEmpty()) {
                deleteBaseSlave(playerBase.getBaseId());
            } else {
                new ArrayList<>(playerBase.getItems()).forEach(this::removeSyncItem);
            }
        } catch (Exception e) {
            logger.log(Level.WARNING, "Removing base " + playerBase.getBaseId() + " after a failed create failed", e);
        }
    }

    /**
     * The client's item placer refuses an occupied spot, but the chosen position still travels to the
     * master, and spawnSyncBaseItem() only validates the terrain type. Move the spawn to the nearest
     * free position so the start builder can never end up on top of a resource or another item - e.g.
     * when a resource respawned between the client's check and the master executing the spawn, or when
     * the position comes from an outdated client. Keeps the given position if nothing free is nearby
     * (better a slightly overlapping base than none at all).
     */
    private DecimalPosition freeSpawnPosition(BaseItemType baseItemType, DecimalPosition position) {
        if (syncItemContainerService.isFree(position, baseItemType)) {
            return position;
        }
        try {
            DecimalPosition free = syncItemContainerService.getFreeNearestPositionToCenter(
                    baseItemType.getPhysicalAreaConfig().getTerrainType(),
                    baseItemType.getPhysicalAreaConfig().getRadius(),
                    false,
                    new PlaceConfig().position(position).radius(SPAWN_FREE_POSITION_SEARCH_RADIUS));
            logger.warning("Spawn position " + position + " is occupied. Spawning at " + free);
            return free;
        } catch (Exception e) {
            logger.log(Level.WARNING, "No free base spawn position near " + position, e);
            return position;
        }
    }

    public void updateLevel(String userId, int levelId) {
        PlayerBaseFull playerBase = getPlayerBaseFull4UserId(userId);
        if (playerBase != null) {
            playerBase.setLevelId(levelId);
        }
    }

    public void updateUnlockedItemLimit(String userId, Map<Integer, Integer> unlockedItemLimit) {
        PlayerBaseFull playerBase = getPlayerBaseFull4UserId(userId);
        if (playerBase != null) {
            playerBase.setUnlockedItemLimit(unlockedItemLimit);
        }
    }

    public PlayerBaseFull createBotBase(BotConfig botConfig) {
        return createBaseMaster(botConfig.getName(), botConfig.isNpc() ? Character.BOT_NCP : Character.BOT, 0, null, null, null, botConfig.getId());
    }

    private PlayerBaseFull createBaseMaster(String name, Character character, int startRazarion, Integer levelId, Map<Integer, Integer> unlockedItemLimit, String userId, Integer botId) {
        PlayerBaseFull playerBase;
        synchronized (bases) {
            lastBaseItId++;
            if (bases.containsKey(lastBaseItId)) {
                throw new IllegalStateException("createBaseMaster: Base with Id already exits: " + lastBaseItId);
            }
            // The only place a creation timestamp is ever taken. Everywhere else it is passed on.
            playerBase = new PlayerBaseFull(lastBaseItId, name, character, startRazarion, getMaxRazarion(), levelId, unlockedItemLimit, userId, botId, System.currentTimeMillis());
            bases.put(lastBaseItId, playerBase);
        }
        gameLogicService.onBaseCreated(playerBase);
        return playerBase;
    }

    private double getMaxRazarion() {
        return planetConfig != null ? planetConfig.getMaxRazarion() : 0;
    }

    public void createBaseSlave(PlayerBaseInfo playerBaseInfo) {
        synchronized (bases) {
            if (bases.containsKey(playerBaseInfo.getBaseId())) {
                throw new IllegalStateException("createBaseSlave: Base with Id already exits: " + playerBaseInfo.getBaseId());
            }
            PlayerBase playerBase = new PlayerBase(playerBaseInfo.getBaseId(),
                    playerBaseInfo.getName(),
                    playerBaseInfo.getCharacter(),
                    playerBaseInfo.getResources(),
                    getMaxRazarion(),
                    playerBaseInfo.getUserId(),
                    playerBaseInfo.getBotId(),
                    playerBaseInfo.getCreatedMillis());
            bases.put(playerBaseInfo.getBaseId(), playerBase);
            gameLogicService.onBaseSlaveCreated(playerBase);
        }
    }

    public void deleteBaseSlave(int baseId) {
        PlayerBase playerBase;
        synchronized (bases) {
            if (!bases.containsKey(baseId)) {
                throw new IllegalStateException("deleteBaseSlave: Base with Id does not exits: " + baseId);
            }
            playerBase = bases.remove(baseId);
            gameLogicService.onBaseRemoved(playerBase);
        }
        energyService.onBaseKilled(playerBase);
    }

    public PlayerBase changeBaseNameChanged(int baseId, String name) {
        synchronized (bases) {
            PlayerBase playerBase = bases.get(baseId);
            if (playerBase == null) {
                throw new IllegalStateException("changeBaseNameChanged: Base with Id does not exits: " + baseId);
            }
            playerBase.updateName(name);
            return playerBase;
        }
    }


    public PlayerBase updateHumanPlayerId(int baseId, String userId) {
        synchronized (bases) {
            PlayerBase playerBase = bases.get(baseId);
            if (playerBase == null) {
                throw new IllegalStateException("changeBaseNameChanged: Base with Id does not exits: " + baseId);
            }
            playerBase.updateUserId(userId);
            return playerBase;
        }
    }

    /**
     * @param beforeAnnounced runs on the new unit before quests, bots and auto harvest hear of it, so
     *                        an order the factory gives it (drive out) is queued before theirs and
     *                        theirs wins. May be null.
     */
    public SyncBaseItem createSyncBaseItem4Factory(BaseItemType toBeBuilt, DecimalPosition position, double angle, PlayerBaseFull base, SyncBaseItem createdBy, java.util.function.Consumer<SyncBaseItem> beforeAnnounced) throws NoSuchItemTypeException, ItemLimitExceededException, HouseSpaceExceededException {
        if (!terrainService.getTerrainAnalyzer().isTerrainTypeAllowed(toBeBuilt.getPhysicalAreaConfig().getTerrainType(), position, toBeBuilt.getPhysicalAreaConfig().getRadius())) {
            throw new TerrainTypeNotAllowedException("BaseItemService.createSyncBaseItem4Factory() " + toBeBuilt + " " + position);
        }
        SyncBaseItem syncBaseItem = createSyncBaseItem(toBeBuilt, position, angle, base);
        syncBaseItem.setSpawnProgress(1.0);
        syncBaseItem.setBuildup(1.0);
        // Sync the finished unit in THIS tick — the same tick (and thus the same TickInfo) that
        // carries the factory's progress=0 "stopped" signal. Without this, createSyncBaseItem() only
        // adds the unit to activeItemQueue, so it is first synced a tick later via the idle path in
        // tick() (line ~597), landing in a SEPARATE, later TickInfo. The client disposes the build
        // preview when it sees factory progress=0 (after a 300ms grace), but the real unit arrives in
        // that later TickInfo — and if the worker is lagging, its arrival can slip well past the 300ms,
        // leaving a visible gap where no unit is shown. Bundling both into one TickInfo makes the
        // preview->real handoff atomic on the client (mirrors spawnSyncBaseItem()).
        syncService.notifySendSyncBaseItem(syncBaseItem);
        if (beforeAnnounced != null) {
            beforeAnnounced.accept(syncBaseItem);
        }
        gameLogicService.onFactorySyncItem(syncBaseItem, createdBy);
        return syncBaseItem;
    }

    public SyncBaseItem createSyncBaseItem4Builder(BaseItemType toBeBuilt, DecimalPosition position, DecimalPosition rallyPoint, PlayerBaseFull base, SyncBaseItem createdBy) throws NoSuchItemTypeException, ItemLimitExceededException, HouseSpaceExceededException {
        if (!terrainService.getTerrainAnalyzer().isTerrainTypeAllowed(toBeBuilt.getPhysicalAreaConfig().getTerrainType(), position, toBeBuilt.getPhysicalAreaConfig().getRadius())) {
            throw new TerrainTypeNotAllowedException("BaseItemService.createSyncBaseItem4Builder() " + toBeBuilt + " " + position);
        }
        SyncBaseItem syncBaseItem = createSyncBaseItem(toBeBuilt, position, 0, base);
        if (rallyPoint != null && syncBaseItem.getSyncFactory() != null) {
            syncBaseItem.getSyncFactory().setRallyPoint(rallyPoint);
        }

        syncBaseItem.setSpawnProgress(1.0);
        gameLogicService.onBuildingSyncItem(syncBaseItem, createdBy);

        return syncBaseItem;
    }

    public void useInventoryItem(UseInventoryItem useInventoryItem, PlayerBaseFull base) throws ItemLimitExceededException, HouseSpaceExceededException {
        InventoryItem inventoryItem = inventoryTypeService.getInventoryItem(useInventoryItem.getInventoryId());
        if (inventoryItem.getRazarion() != null && inventoryItem.getRazarion() > 0) {
            base.addResource(inventoryItem.getRazarion());
            gameLogicService.onResourcesBalanceChanged(base, (int) base.getResources());
        } else if (inventoryItem.getBaseItemTypeId() != null) {
            if (inventoryItem.getBaseItemTypeCount() != useInventoryItem.getPositions().size()) {
                throw new IllegalArgumentException("BaseItemService.useInventoryItem() inventoryItem.getBaseItemTypeCount() != useInventoryItem.getPositions().size(): " + inventoryItem.getBaseItemTypeCount() + ", " + useInventoryItem.getPositions().size());
            }
            BaseItemType baseItemType = itemTypeService.getBaseItemType(inventoryItem.getBaseItemTypeId());
            for (DecimalPosition position : useInventoryItem.getPositions()) {
                spawnSyncBaseItem(baseItemType, position, 0, base, false);
            }
        }
    }

    public SyncBaseItem spawnSyncBaseItem(BaseItemType baseItemType, DecimalPosition position, double zRotation, PlayerBaseFull base, boolean noSpawn) throws ItemLimitExceededException, HouseSpaceExceededException {
        if (!terrainService.getTerrainAnalyzer().isTerrainTypeAllowed(baseItemType.getPhysicalAreaConfig().getTerrainType(), position, baseItemType.getPhysicalAreaConfig().getRadius())) {
            throw new TerrainTypeNotAllowedException("BaseItemService.spawnSyncBaseItem() " + baseItemType + " " + position);
        }
        SyncBaseItem syncBaseItem = createSyncBaseItem(baseItemType, position, zRotation, base);
        syncBaseItem.setBuildup(1.0);

        if (noSpawn) {
            syncBaseItem.setSpawnProgress(1.0);
            syncBaseItem.handleIfItemBecomesReady();
            gameLogicService.onSpawnSyncItemNoSpan(syncBaseItem);
        } else {
            syncService.notifySendSyncBaseItem(syncBaseItem);
            gameLogicService.onSpawnSyncItemStart(syncBaseItem);
        }

        return syncBaseItem;
    }


    /**
     * A unit the player neither builds nor pays (DeadEndProtection on the server), at the free spot
     * nearest to the position. The house space is not asked: a base full of Vipers needs its Harvester
     * as much as any other.
     */
    public SyncBaseItem giveUnit(BaseItemType baseItemType, DecimalPosition position, PlayerBaseFull base) {
        DecimalPosition free = freeSpawnPosition(baseItemType, position);
        SyncBaseItem syncBaseItem = createSyncBaseItemUnlimited(baseItemType, free, 0, base);
        syncBaseItem.setBuildup(1.0);
        syncService.notifySendSyncBaseItem(syncBaseItem);
        gameLogicService.onSpawnSyncItemStart(syncBaseItem);
        return syncBaseItem;
    }

    public void onTickInfo(long slaveTickCount, TickInfo tickInfo) {
        if (tickInfo.getTickCount() > slaveTickCount) {
            pendingReceivedTickInfos.add(tickInfo);
            return;
        }
        // Late: the worker has ticked past it already, see StaleTickInfoPredictor
        applyTickInfo(tickInfo, tickInfo.getTickCount(), slaveTickCount);
    }

    /**
     * Each item by itself: one that cannot be applied must not take the rest of the message with it.
     */
    private void applyTickInfo(TickInfo tickInfo, double serverTick, long workerTick) {
        tickInfo.getSyncBaseItemInfos().forEach(info -> {
            try {
                onSlaveSyncBaseItemChanged(info, serverTick, workerTick);
            } catch (Throwable t) {
                // The reason in the message: only the message reaches the server's log, not the throwable
                logger.log(Level.SEVERE, "onSlaveSyncBaseItemChanged failed for syncBaseItemInfo id="
                        + (info != null ? info.getId() : "null") + " reason=" + t, t);
            }
        });
    }

    public void onSlaveSyncBaseItemChanged(SyncBaseItemInfo syncBaseItemInfo) {
        onSlaveSyncBaseItemChanged(syncBaseItemInfo, 0, 0);
    }

    private void onSlaveSyncBaseItemChanged(SyncBaseItemInfo syncBaseItemInfo, double serverTick, long workerTick) {
        SyncBaseItem syncBaseItem = syncItemContainerService.getSyncBaseItem(syncBaseItemInfo.getId());
        if (syncBaseItem == null) {
            if (deletedSlaveIds.contains(syncBaseItemInfo.getId())) {
                return; // an older tick info of an item the server has deleted since
            }
            PlayerBase playerBase = getPlayerBase4BaseId(syncBaseItemInfo.getBaseId());
            syncBaseItem = createSyncBaseItemSlave(syncBaseItemInfo, playerBase);
            synchronizeActivateSlave(syncBaseItem, syncBaseItemInfo);
            return;
        }
        // The info may be shared (tests hand one to several slaves): the prediction goes in for this
        // item only and the server's state is put back afterwards.
        SyncPhysicalAreaInfo serverPhysical = syncBaseItemInfo.getSyncPhysicalAreaInfo();
        Double serverFactoryProgress = syncBaseItemInfo.getFactoryBuildupProgress();
        long ticksAhead = workerTick - Math.round(serverTick);
        if (ticksAhead > 0 && serverFactoryProgress != null && syncBaseItem.getSyncFactory() != null) {
            syncBaseItemInfo.setFactoryBuildupProgress(syncBaseItem.getSyncFactory().progressOfLateInfo(syncBaseItemInfo, ticksAhead));
        }
        if (ticksAhead > 0 && syncBaseItem.getAbstractSyncPhysical() instanceof SyncPhysicalMovable) {
            SyncPhysicalMovable movable = (SyncPhysicalMovable) syncBaseItem.getAbstractSyncPhysical();
            syncBaseItemInfo.setSyncPhysicalAreaInfo(StaleTickInfoPredictor.predict(serverPhysical, ticksAhead, movable.getAcceleration(), movable.getMaxSpeed()));
        }
        try {
            logSyncSnap(syncBaseItem, syncBaseItemInfo, serverTick, workerTick);
            synchronizeActivateSlave(syncBaseItem, syncBaseItemInfo);
        } finally {
            syncBaseItemInfo.setSyncPhysicalAreaInfo(serverPhysical);
            syncBaseItemInfo.setFactoryBuildupProgress(serverFactoryProgress);
        }
    }

    public void setLocalUserId(String localUserId) {
        this.localUserId = localUserId;
    }

    /**
     * One line when a server correction makes one of the player's own units jump - a harvester that
     * stood short of its field and then 'flew' to it (local, 23.09.2026). Answers which of two things
     * happened: the tick delta large means the worker ran behind or the server stood still and caught
     * up; small, with the unit standing locally, means the two simulations went apart - the worker
     * got stuck where the server did not, and SLAVE never replans (PlanetService.run). The only
     * correction that arrives is the next event, often the start of harvesting.
     */
    private void logSyncSnap(SyncBaseItem syncBaseItem, SyncBaseItemInfo syncBaseItemInfo, double serverTick, long workerTick) {
        try {
            if (localUserId == null || syncBaseItem.getBase() == null || !localUserId.equals(syncBaseItem.getBase().getUserId())
                    || syncBaseItemInfo.getSyncPhysicalAreaInfo() == null) {
                return;
            }
            long now = System.currentTimeMillis();
            Long lastSync = lastServerSync.put(syncBaseItem.getId(), now);
            DecimalPosition local = syncBaseItem.getAbstractSyncPhysical().getPosition();
            SyncPhysicalAreaInfo serverPhysical = syncBaseItemInfo.getSyncPhysicalAreaInfo();
            DecimalPosition server = serverPhysical.getPosition();
            if (local == null || server == null) {
                return;
            }
            double jump = local.getDistance(server);
            if (jump <= SYNC_SNAP_DISTANCE) {
                return;
            }
            Long last = lastSyncSnapLog.get(syncBaseItem.getId());
            if (last != null && now - last < SYNC_SNAP_LOG_INTERVAL_MILLIS || now - lastSyncSnapAnyLog < SYNC_SNAP_ANY_LOG_INTERVAL_MILLIS) {
                return;
            }
            lastSyncSnapLog.put(syncBaseItem.getId(), now);
            lastSyncSnapAnyLog = now;
            String localSpeed = "-";
            String divergence = "";
            if (syncBaseItem.getAbstractSyncPhysical() instanceof SyncPhysicalMovable) {
                SyncPhysicalMovable movable = (SyncPhysicalMovable) syncBaseItem.getAbstractSyncPhysical();
                if (movable.getVelocity() != null) {
                    localSpeed = String.valueOf(round2(movable.getVelocity().magnitude()));
                }
                divergence = describeDivergence(syncBaseItem, movable, syncBaseItemInfo, serverPhysical);
            }
            logger.warning("[SyncSnap] " + syncBaseItem.getBaseItemType().getInternalName() + "#" + syncBaseItem.getId()
                    + " jump=" + Math.round(jump * 10) / 10.0
                    + " local=" + Math.round(local.getX()) + "/" + Math.round(local.getY())
                    + " server=" + Math.round(server.getX()) + "/" + Math.round(server.getY())
                    + " localIdle=" + syncBaseItem.isIdle()
                    + " localSpeed=" + localSpeed
                    // ahead > 0: a late tick info, the server position is the predicted one (StaleTickInfoPredictor).
                    // Until 2026-12-06 a late one logged workerTick=0 serverTick=0.
                    + " workerTick=" + workerTick + " serverTick=" + Math.round(serverTick)
                    + " ahead=" + (workerTick - Math.round(serverTick))
                    + " pending=" + pendingReceivedTickInfos.size()
                    // How long the two went apart for: jump / age above the unit's speed means they drove different ways
                    + " age=" + (lastSync != null ? String.valueOf(Math.round((now - lastSync) / 100.0) / 10.0) : "-")
                    + divergence);
        } catch (Throwable t) {
            // A measurement must never break the synchronisation it measures.
        }
    }

    /**
     * Why the client's unit is somewhere else than the server's - read before the correction is
     * applied, so it is the client's own state:
     * <ul>
     * <li>dest: how far apart the two drives end (server - local last way point); large means
     * different paths, small with a large jump means the same path driven differently</li>
     * <li>serverVel / velAngle: the server's speed and how far its heading is from the client's (degrees)</li>
     * <li>pref: the speed the client wanted; well above localSpeed means it was held back avoiding others</li>
     * <li>target: the client's attack target / the server's</li>
     * <li>crowd: other units within SYNC_SNAP_CROWD_DISTANCE on the client, crowded: the client's flag</li>
     * </ul>
     */
    private String describeDivergence(SyncBaseItem syncBaseItem, SyncPhysicalMovable movable, SyncBaseItemInfo syncBaseItemInfo, SyncPhysicalAreaInfo serverPhysical) {
        StringBuilder builder = new StringBuilder();
        List<DecimalPosition> localWay = movable.getPath() != null ? movable.getPath().getWayPositions() : null;
        List<DecimalPosition> serverWay = serverPhysical.getWayPositions();
        DecimalPosition localDestination = localWay != null && !localWay.isEmpty() ? localWay.get(localWay.size() - 1) : null;
        DecimalPosition serverDestination = serverWay != null && !serverWay.isEmpty() ? serverWay.get(serverWay.size() - 1) : null;
        builder.append(" dest=");
        if (localDestination != null && serverDestination != null) {
            builder.append(Math.round(localDestination.getDistance(serverDestination) * 10) / 10.0);
        } else {
            builder.append(localDestination != null ? "serverNone" : serverDestination != null ? "localNone" : "none");
        }
        builder.append(" ways=").append(localWay != null ? localWay.size() : 0).append("/").append(serverWay != null ? serverWay.size() : 0);
        DecimalPosition localVelocity = movable.getVelocity();
        DecimalPosition serverVelocity = serverPhysical.getVelocity();
        builder.append(" serverVel=").append(serverVelocity != null ? String.valueOf(round2(serverVelocity.magnitude())) : "-");
        if (localVelocity != null && serverVelocity != null && !localVelocity.equalsDeltaZero() && !serverVelocity.equalsDeltaZero()) {
            builder.append(" velAngle=").append(Math.round(Math.toDegrees(MathHelper.getAngle(localVelocity.angle(), serverVelocity.angle()))));
        }
        DecimalPosition preferred = movable.getPreferredVelocity();
        builder.append(" pref=").append(preferred != null ? String.valueOf(round2(preferred.magnitude())) : "-");
        SyncItem localTarget = syncBaseItem.getTarget();
        builder.append(" target=").append(localTarget != null ? String.valueOf(localTarget.getId()) : "-")
                .append("/").append(syncBaseItemInfo.getTarget() != null ? String.valueOf(syncBaseItemInfo.getTarget()) : "-");
        int[] crowd = {0};
        DecimalPosition position = syncBaseItem.getAbstractSyncPhysical().getPosition();
        syncItemContainerService.iterateCellQuadBaseItem(position, 2 * SYNC_SNAP_CROWD_DISTANCE, other -> {
            if (other != syncBaseItem && other.getAbstractSyncPhysical().getPosition().getDistance(position) <= SYNC_SNAP_CROWD_DISTANCE) {
                crowd[0]++;
            }
        });
        builder.append(" crowd=").append(crowd[0]).append(" crowded=").append(movable.isCrowded());
        return builder.toString();
    }

    private static double round2(double value) {
        return Math.round(value * 100) / 100.0;
    }

    private SyncBaseItem createSyncBaseItemSlave(SyncBaseItemInfo syncBaseItemInfo, PlayerBase playerBase) {
        BaseItemType toBeBuilt = itemTypeService.getBaseItemType(syncBaseItemInfo.getItemTypeId());
        SyncBaseItem syncBaseItem = syncItemContainerService.createSyncBaseItemSlave(toBeBuilt, syncBaseItemInfo.getId(), syncBaseItemInfo.getSyncPhysicalAreaInfo().getPosition(), syncBaseItemInfo.getSyncPhysicalAreaInfo().getAngle());
        syncBaseItem.setup(playerBase);
        return syncBaseItem;
    }

    private SyncBaseItem createSyncBaseItemRestore(SyncBaseItemInfo syncBaseItemInfo, PlayerBaseFull playerBase) {
        BaseItemType toBeBuilt = itemTypeService.getBaseItemType(syncBaseItemInfo.getItemTypeId());
        SyncBaseItem syncBaseItem = syncItemContainerService.createSyncBaseItemSlave(toBeBuilt, syncBaseItemInfo.getId(), syncBaseItemInfo.getSyncPhysicalAreaInfo().getPosition(), syncBaseItemInfo.getSyncPhysicalAreaInfo().getAngle());
        syncBaseItem.setup(playerBase);
        playerBase.addItem(syncBaseItem);
        return syncBaseItem;
    }

    private void synchronizeActivateSlave(SyncBaseItem syncBaseItem, SyncBaseItemInfo syncBaseItemInfo) {
        syncBaseItem.synchronize(syncBaseItemInfo);
        addToActiveItemQueue(syncBaseItem);
    }

    public void onSlaveSyncBaseItemDeleted(SyncBaseItem syncBaseItem, SyncItemDeletedInfo syncItemDeletedInfo) {
        rememberDeletedSlave(syncBaseItem.getId());
        syncBaseItem.clearHealth();
        syncItemContainerService.destroySyncItem(syncBaseItem);
        energyService.onBaseItemRemoved(syncBaseItem);
        if (syncItemDeletedInfo.isExplode()) {
            gameLogicService.onSyncBaseItemKilledSlave(syncBaseItem);
        } else {
            gameLogicService.onSyncBaseItemRemoved(syncBaseItem);
        }
    }

    private SyncBaseItem createSyncBaseItem(BaseItemType toBeBuilt, DecimalPosition position2d, double zRotation, PlayerBaseFull base) throws ItemLimitExceededException, HouseSpaceExceededException {
        if (base.getCharacter().isHuman()) {
            checkItemLimit4ItemAdding(toBeBuilt, 1, base);
        }
        return createSyncBaseItemUnlimited(toBeBuilt, position2d, zRotation, base);
    }

    private SyncBaseItem createSyncBaseItemUnlimited(BaseItemType toBeBuilt, DecimalPosition position2d, double zRotation, PlayerBaseFull base) {
        if (!isAlive(base)) {
            throw new BaseDoesNotExistException(base);
        }

        if (base.isAbandoned()) {
            throw new IllegalStateException();
        }

        // TODO check item free range etc (use: BaseItemPlacerChecker) but not for factory
        SyncBaseItem syncBaseItem = syncItemContainerService.createSyncBaseItem(toBeBuilt, position2d, zRotation);
        syncBaseItem.setup(base);
        base.addItem(syncBaseItem);
        addToActiveItemQueue(syncBaseItem);

        return syncBaseItem;
    }

    public void killSyncItem(SyncBaseItem target, SyncBaseItem actor) {
        if (getGameEngineMode() != GameEngineMode.MASTER) {
            return;
        }
        gameLogicService.onSyncBaseItemKilledMaster(target, actor);
        PlayerBaseFull base = (PlayerBaseFull) target.getBase();
        base.removeItem(target);
        syncItemContainerService.destroySyncItem(target);
        energyService.onBaseItemRemoved(target);
        boxService.onSyncBaseItemKilled(target);
        if (target.getSyncItemContainer() != null) {
            target.getSyncItemContainer().getContainedItems().forEach(syncBaseItem -> killContaining(syncBaseItem, actor));
        }
        if (base.getItemCount() == 0) {
            gameLogicService.onBaseKilled(base, actor);
            synchronized (bases) {
                bases.remove(base.getBaseId());
            }
            energyService.onBaseKilled(base);
        }
    }

    private void killContaining(SyncBaseItem target, SyncBaseItem actor) {
        // It was not shot itself. Left with its health, a unit with an order would be ticked and sent to
        // the clients for good (PROD 2026-11-30..12-02: one builder, errors in about 420 sessions).
        target.clearHealth();
        gameLogicService.onSyncBaseItemKilledMaster(target, actor);
        PlayerBaseFull base = (PlayerBaseFull) target.getBase();
        base.removeItem(target);
        syncItemContainerService.destroySyncItem(target);
        energyService.onBaseItemRemoved(target);
    }

    public void removeSyncItem(SyncBaseItem target) {
        target.clearHealth();
        gameLogicService.onSyncBaseItemRemoved(target);
        PlayerBaseFull base = (PlayerBaseFull) target.getBase();
        base.removeItem(target);
        syncItemContainerService.destroySyncItem(target);
        energyService.onBaseItemRemoved(target);
        if (base.getItemCount() == 0) {
            gameLogicService.onBaseRemoved(base);
            synchronized (bases) {
                bases.remove(base.getBaseId());
            }
            energyService.onBaseKilled(base);
        }
    }

    /**
     * Sells what can be sold and skips the rest. A client sometimes still holds a unit the server
     * destroyed or sold minutes ago, and sends it along; the first such id used to throw and leave
     * everything after it standing. The "sell all" of level 9 (quest 488) then could not clear the
     * noob island however often it was pressed (PROD 14.-16.10.2026: two players stuck there, about
     * 60 such failures in all).
     */
    public void sellItems(Collection<Integer> syncBaseItemIds, PlayerBase playerBase) {
        List<Integer> skipped = new ArrayList<>();
        for (int syncBaseItemId : syncBaseItemIds) {
            try {
                sellItem(syncBaseItemId, playerBase);
            } catch (ItemDoesNotExistException | NotYourBaseException e) {
                skipped.add(syncBaseItemId);
            }
        }
        if (!skipped.isEmpty()) {
            logger.info("BaseItemService.sellItems() skipped ids not (any more) in base " + playerBase.getBaseId() + ": " + skipped);
        }
    }

    private void sellItem(int syncBaseItemId, PlayerBase playerBase) throws ItemDoesNotExistException, NotYourBaseException {
        SyncBaseItem syncBaseItem = syncItemContainerService.getSyncBaseItemSave(syncBaseItemId);
        if (!syncBaseItem.getBase().equals(playerBase)) {
            throw new NotYourBaseException(playerBase, syncBaseItem.getBase());
        }
        double health = syncBaseItem.getHealth();
        double fullHealth = syncBaseItem.getBaseItemType().getHealth();
        double price = syncBaseItem.getBaseItemType().getPrice();
        double buildup = syncBaseItem.getBuildup();
        double spawnProgress = syncBaseItem.getSpawnProgress();
        double resources = health / fullHealth * buildup * spawnProgress * price * ITEM_SELL_FACTOR;
        syncBaseItem.getBase().addResource(resources);
        gameLogicService.onResourcesBalanceChanged(syncBaseItem.getBase(), (int) syncBaseItem.getBase().getResources());
        questService.onSold(syncBaseItem);
        removeSyncItem(syncBaseItem);
        // Remove containing
        if (syncBaseItem.getSyncItemContainer() != null) {
            syncBaseItem.getSyncItemContainer().getContainedItems().forEach(this::removeSyncItem);
        }
    }

    public void deleteBase(int baseId) {
        Collection<SyncBaseItem> items = new ArrayList<>(((PlayerBaseFull) getPlayerBase4BaseId(baseId)).getItems());
        items.forEach(this::removeSyncItem);
    }

    public void checkItemLimit4ItemAdding(BaseItemType newItemType, int itemCount2Add, PlayerBaseFull simpleBase) throws ItemLimitExceededException, HouseSpaceExceededException, NoSuchItemTypeException {
        if (isLevelLimitation4ItemTypeExceeded(newItemType, itemCount2Add, simpleBase)) {
            throw new ItemLimitExceededException(newItemType, itemCount2Add, simpleBase);
        }
        if (isHouseSpaceExceeded(simpleBase, newItemType)) {
            throw new HouseSpaceExceededException();
        }
    }

    public boolean isLevelLimitation4ItemTypeExceeded(BaseItemType newItemType, int itemCount2Add, PlayerBaseFull playerBase) throws NoSuchItemTypeException {
        if (playerBase.getCharacter().isBot()) {
            return false;
        }
        return getItemCount(playerBase, newItemType) + itemCount2Add > getLimitation4ItemType(newItemType.getId(), playerBase.getLevelId(), playerBase.getUnlockedItemLimit());
    }

    public int getItemCount(PlayerBaseFull playerBase, BaseItemType baseItemType) {
        int count = 0;
        for (SyncBaseItem syncBaseItem : playerBase.getItems()) {
            if (syncBaseItem.getItemType().equals(baseItemType)) {
                count++;
            }
        }
        return count;
    }

    public boolean isAlive(PlayerBase base) {
        return bases.containsKey(base.getBaseId());
    }

    public int getLimitation4ItemType(int itemTypeId, int levelId, Map<Integer, Integer> unlockedItemLimitation) {
        int unlockedCount = unlockedItemLimitation.getOrDefault(itemTypeId, 0);
        int levelCount = levelService.getLevel(levelId).limitation4ItemType(itemTypeId);
        int planetCount = planetConfig.imitation4ItemType(itemTypeId);
        return Math.min(levelCount + unlockedCount, planetCount);
    }

    public boolean isEnemy(SyncBaseItem syncBaseItem1, SyncBaseItem syncBaseItem2) {
        PlayerBase playerBase1 = syncBaseItem1.getBase();
        PlayerBase playerBase2 = syncBaseItem2.getBase();
        return isEnemy(playerBase1, playerBase2);
    }

    public boolean isEnemy(PlayerBase playerBase1, PlayerBase playerBase2) {
        return playerBase1.isEnemy(playerBase2, planetConfig != null && planetConfig.isPvp());
    }

    public boolean isHouseSpaceExceeded(PlayerBaseFull playerBase, BaseItemType toBeBuiltType) {
        return isHouseSpaceExceeded(playerBase, toBeBuiltType, 1);
    }

    public boolean isHouseSpaceExceeded(PlayerBaseFull playerBase, BaseItemType toBeBuiltType, int itemCount2Add) {
        return playerBase.getUsedHouseSpace() + itemCount2Add * toBeBuiltType.getConsumingHouseSpace() > playerBase.getHouseSpace() + planetConfig.getHouseSpace();
    }

    /** On the master only: a slave knows bases without their items. */
    public Collection<PlayerBaseFull> getHumanBases() {
        List<PlayerBaseFull> result = new ArrayList<>();
        synchronized (bases) {
            for (PlayerBase playerBase : bases.values()) {
                if (playerBase.getCharacter().isHuman() && playerBase instanceof PlayerBaseFull) {
                    result.add((PlayerBaseFull) playerBase);
                }
            }
        }
        return result;
    }

    public PlayerBaseFull getPlayerBaseFull4UserId(String userId) {
        synchronized (bases) {
            for (PlayerBase playerBase : bases.values()) {
                if (playerBase.getUserId() != null && Objects.equals(playerBase.getUserId(), userId)) {
                    return (PlayerBaseFull) playerBase;
                }
            }
        }
        return null;
    }

    /**
     * Is there a base a quest against other players can send this player to?
     */
    public boolean hasOtherPlayerTarget(String userId) {
        synchronized (bases) {
            for (PlayerBase playerBase : bases.values()) {
                if (playerBase.getCharacter().isHuman()
                        && !Objects.equals(playerBase.getUserId(), userId)
                        && PlayerTargetRule.isOldEnough(playerBase.getCreatedMillis())) {
                    return true;
                }
            }
        }
        return false;
    }

    public PlayerBase getPlayerBase4UserId(String userId) {
        synchronized (bases) {
            for (PlayerBase playerBase : bases.values()) {
                if (playerBase.getUserId() != null && Objects.equals(playerBase.getUserId(), userId)) {
                    return playerBase;
                }
            }
        }
        return null;
    }

    public PlayerBase getPlayerBase4BaseId(int baseId) {
        synchronized (bases) {
            PlayerBase playerBase = bases.get(baseId);
            if (playerBase == null) {
                throw new IllegalArgumentException("No base for BaseId: " + baseId);
            }
            return playerBase;
        }
    }

    /**
     * A player's unit on its way, all in the same tick: every unit sent in a tick of its own (staggered
     * by id) made one message per tick, ten a second. Bots are left out - their harvesters and patrols
     * drive all the time, and no player commands them.
     */
    private boolean isMovingSyncDue(SyncBaseItem syncBaseItem) {
        return masterTickCount % MOVING_SYNC_TICKS == 0
                && syncBaseItem.getBase() != null
                && syncBaseItem.getBase().getCharacter().isHuman()
                && syncBaseItem.getAbstractSyncPhysical().canMove()
                && syncBaseItem.getSyncPhysicalMovable().hasDestination();
    }

    public void tick() {
        try {
            synchronized (commandQueue) {
                commandQueue.forEach(this::executeCommand);
                commandQueue.clear();
            }
            synchronized (activeItems) {
                synchronized (activeItemQueue) {
                    activeItems.addAll(activeItemQueue);
                    activeItemQueue.clear();
                }
                boolean master = getGameEngineMode() == GameEngineMode.MASTER;
                if (master) {
                    masterTickCount++;
                }
                Iterator<SyncBaseItem> iterator = activeItems.iterator();
                while (iterator.hasNext()) {
                    SyncBaseItem activeItem = iterator.next();
                    if (!activeItem.isAlive()) {
                        iterator.remove();
                        continue;
                    }
                    if (activeItem.isIdle()) {
                        iterator.remove();
                        if (!guardingItemService.add(activeItem)) {
                            gameLogicService.onSyncBaseItemIdle(activeItem);
                        }
                        syncService.notifySendSyncBaseItem(activeItem);
                        continue;
                    }
                    try {
                        if (!activeItem.tick()) {
                            try {
                                activeItem.stop(true);
                                iterator.remove();
                                if (!guardingItemService.add(activeItem)) {
                                    gameLogicService.onSyncBaseItemIdle(activeItem);
                                }
                                syncService.notifySendSyncBaseItem(activeItem);
                            } catch (Throwable t) {
                                logger.log(Level.WARNING, "Error during deactivation of active item: " + activeItem, t);
                            }
                        } else if (master && (activeItem.consumeSyncRequest() | isMovingSyncDue(activeItem))) {
                            syncService.notifySendSyncBaseItem(activeItem);
                        }
                    } catch (Throwable t) {
                        activeItem.stop(true);
                        logger.log(Level.WARNING, t.getMessage(), t);
                        iterator.remove();
                        gameLogicService.onSyncBaseItemIdle(activeItem);
                        syncService.notifySendSyncBaseItem(activeItem);
                    }
                }
            }
            guardingItemService.tick();
        } catch (Throwable t) {
            logger.log(Level.WARNING, t.getMessage(), t);
        }
    }

    private void executeCommand(BaseCommand baseCommand) {
        try {
            SyncBaseItem syncBaseItem = syncItemContainerService.getSyncBaseItemSave(baseCommand.getId());
            // Factory commands are additive (enqueue / cancel a queue entry) — they must NOT reset the
            // factory's current build + queue. All other commands replace the item's current action, so
            // they stop it first. Without this guard, every fabricate would run syncFactory.stop() and
            // wipe the queue, so at most one unit could ever be queued.
            if (!(baseCommand instanceof FactoryCommand) && !(baseCommand instanceof FactoryCancelQueueCommand)) {
                syncBaseItem.stop(false);
            }
            syncBaseItem.executeCommand(baseCommand);
            addToActiveItemQueue(syncBaseItem);
            guardingItemService.remove(syncBaseItem);
            syncService.notifySendSyncBaseItem(syncBaseItem);
            gameLogicService.onMasterCommandSent(syncBaseItem);
        } catch (ItemDoesNotExistException e) {
            gameLogicService.onItemDoesNotExistException(e);
        } catch (InsufficientFundsException e) {
            gameLogicService.onInsufficientFundsException(e);
        } catch (PositionTakenException e) {
            // The build was refused. This used to be logged and nothing else: the player's builder
            // stood, and the quest tip said "On the way" for 15 s (PROD 2026-11-25, quest 396).
            logger.log(Level.INFO, e.getMessage());
            SyncBaseItem builder = syncItemContainerService.getSyncBaseItem(baseCommand.getId());
            if (builder != null) {
                syncService.notifySendSyncBaseItem(builder);
                gameLogicService.onBuildRejected(builder, e.getItemTypeId());
            }
        } catch (Throwable t) {
            logger.log(Level.WARNING, t.getMessage(), t);
        }
    }

    public void addToActiveItemQueue(SyncBaseItem activeItem) {
        synchronized (activeItemQueue) {
            if (!activeItems.contains(activeItem) && !activeItemQueue.contains(activeItem)) {
                activeItemQueue.add(activeItem);
            }
        }
    }

    public GameEngineMode getGameEngineMode() {
        return gameEngineMode;
    }

    public List<SyncBaseItemInfo> getSyncBaseItemInfos() {
        return syncItemContainerService.getSyncBaseItemInfos();
    }

    public List<PlayerBaseInfo> getPlayerBaseInfos() {
        List<PlayerBaseInfo> playerBaseInfos = new ArrayList<>();
        for (PlayerBase playerBase : bases.values()) {
            playerBaseInfos.add(playerBase.getPlayerBaseInfo());
        }
        return playerBaseInfos;
    }

    /**
     * Each human base with at least one building: where its buildings stand on average, and when the
     * base was created. Master only (needs the items of the bases). For BotCampSpawner, which moves a
     * wiped camp towards the bases that came last.
     *
     * @param minLevelNumber bases of players below this level are left out
     */
    public List<BotCampSpawner.BaseSpot> getHumanBuildingSpots(int minLevelNumber) {
        List<BotCampSpawner.BaseSpot> spots = new ArrayList<>();
        synchronized (bases) {
            for (PlayerBase playerBase : bases.values()) {
                if (!playerBase.getCharacter().isHuman() || !(playerBase instanceof PlayerBaseFull)) {
                    continue;
                }
                Integer levelId = ((PlayerBaseFull) playerBase).getLevelId();
                if (levelId != null && levelService.getLevel(levelId).getNumber() < minLevelNumber) {
                    continue;
                }
                double x = 0;
                double y = 0;
                int count = 0;
                for (SyncBaseItem item : ((PlayerBaseFull) playerBase).getItems()) {
                    if (item.getAbstractSyncPhysical().canMove() || item.getAbstractSyncPhysical().getPosition() == null) {
                        continue;
                    }
                    x += item.getAbstractSyncPhysical().getPosition().getX();
                    y += item.getAbstractSyncPhysical().getPosition().getY();
                    count++;
                }
                if (count > 0) {
                    spots.add(new BotCampSpawner.BaseSpot(new DecimalPosition(x / count, y / count), playerBase.getCreatedMillis()));
                }
            }
        }
        return spots;
    }

    public List<PlayerBaseInfo> getBackupPlayerBaseInfos() {
        List<PlayerBaseInfo> playerBaseInfos = new ArrayList<>();
        for (PlayerBase playerBase : bases.values()) {
            if (playerBase.getCharacter().isBot()) {
                continue;
            }
            PlayerBaseFull playerBaseFull = (PlayerBaseFull) playerBase;
            if (playerBaseFull.getItemCount() > 0) {
                playerBaseInfos.add(playerBaseFull.getPlayerBaseInfo());
            }
        }
        return playerBaseInfos;
    }

    public void fillBackup(BackupPlanetInfo backupPlanetInfo) {
        List<SyncBaseItemInfo> syncBaseItemInfos = getSyncBaseItemInfos();
        syncBaseItemInfos.removeIf(syncBaseItemInfo -> {
            if (!isSaveNeeded(syncBaseItemInfo.getBaseId())) {
                return true;
            }
            BaseItemType baseItemType = itemTypeService.getBaseItemType(syncBaseItemInfo.getItemTypeId());
            if (baseItemType.getWeaponType() != null && syncBaseItemInfo.getTarget() != null) {
                SyncItem targetItem = syncItemContainerService.getSyncItem(syncBaseItemInfo.getTarget());
                if (targetItem instanceof SyncBaseItem) {
                    SyncBaseItem targetSyncBaseItem = (SyncBaseItem) targetItem;
                    if (isEnemy(syncItemContainerService.getSyncBaseItem(syncBaseItemInfo.getId()), targetSyncBaseItem)) {
                        if (!isSaveNeeded(targetSyncBaseItem.getBase())) {
                            syncBaseItemInfo.setTarget(null);
                        }
                    }
                }
            }
            if (baseItemType.getHarvesterType() != null && syncBaseItemInfo.getTarget() != null) {
                SyncItem targetItem = syncItemContainerService.getSyncItem(syncBaseItemInfo.getTarget());
                if (targetItem instanceof SyncResourceItem) {
                    syncBaseItemInfo.setTarget(null);
                }
            }
            syncBaseItemInfo.setSyncBoxItemId(null);
            return false;
        });
        backupPlanetInfo.setSyncBaseItemInfos(syncBaseItemInfos);
        backupPlanetInfo.setPlayerBaseInfos(getBackupPlayerBaseInfos());
    }

    private boolean isSaveNeeded(int playerBaseId) {
        PlayerBase playerBase;
        synchronized (bases) {
            playerBase = bases.get(playerBaseId);
        }
        if (playerBase == null) {
            // A unit whose base is gone cannot be restored anyway. Throwing here failed the whole
            // backup - the one on shutdown as well, so a deploy went back to the last good backup.
            logger.warning("Backup: skipping an item of base " + playerBaseId + ", which does not exist");
            return false;
        }
        return isSaveNeeded(playerBase);
    }

    private boolean isSaveNeeded(PlayerBase playerBase) {
        return !playerBase.getCharacter().isBot();
    }

    public void restore(BackupPlanetInfo backupPlanetInfo, BaseRestoreProvider baseRestoreProvider) {
        Set<Integer> failedItems = new HashSet<>();
        boolean failed;
        do {
            failed = false;
            bases.clear();
            lastBaseItId = 1;
            syncItemContainerService.clear();
            energyService.clean();
            Set<Integer> failedBaseIds = new HashSet<>();
            backupPlanetInfo.getPlayerBaseInfos().forEach(playerBaseInfo -> {
                try {
                    lastBaseItId = Math.max(playerBaseInfo.getBaseId(), lastBaseItId);
                    bases.put(playerBaseInfo.getBaseId(), new PlayerBaseFull(playerBaseInfo.getBaseId(),
                            baseRestoreProvider.getName(playerBaseInfo),
                            playerBaseInfo.getCharacter(),
                            playerBaseInfo.getResources(),
                            getMaxRazarion(),
                            baseRestoreProvider.getLevel(playerBaseInfo),
                            baseRestoreProvider.getUnlockedItemLimit(playerBaseInfo),
                            playerBaseInfo.getUserId(),
                            null,
                            // Kept from the backup, not re-stamped: a restore is not a new base.
                            // Bases backed up before this field existed restore as 0, which the
                            // base management shows as "unknown" rather than as brand new.
                            playerBaseInfo.getCreatedMillis()));
                } catch (NoSuchElementException e) {
                    // Expected on every start: the unregistered users were deleted before the engine
                    // started, their bases are still in the backup. One line, no stack trace, so that
                    // a real restore failure below does not drown in them.
                    failedBaseIds.add(playerBaseInfo.getBaseId());
                    logger.info("BaseItemService.restore() owner gone, base dropped. baseId: "
                            + playerBaseInfo.getBaseId() + " userId: " + playerBaseInfo.getUserId());
                } catch (Exception e) {
                    failedBaseIds.add(playerBaseInfo.getBaseId());
                    logger.log(Level.WARNING, "BaseItemService.restore() base can not be restored. baseId: "
                            + playerBaseInfo.getBaseId() + " userId: " + playerBaseInfo.getUserId(), e);
                }
            });
            // Items of a base that could not be restored (e.g. the owning user was deleted meanwhile) can
            // never be restored either. Dropping them right away instead of letting them fail one by one
            // avoids re-running the whole restore loop once per orphaned item.
            Collection<SyncBaseItemInfo> syncBaseItemInfos = backupPlanetInfo.getSyncBaseItemInfos().stream()
                    .filter(syncBaseItemInfo -> !failedItems.contains(syncBaseItemInfo.getId()))
                    .filter(syncBaseItemInfo -> !failedBaseIds.contains(syncBaseItemInfo.getBaseId()))
                    .collect(Collectors.toList());
            if (!failedBaseIds.isEmpty()) {
                logger.warning("BaseItemService.restore() skipping items of " + failedBaseIds.size()
                        + " base(s) which could not be restored: " + failedBaseIds);
            }
            Map<SyncBaseItem, SyncBaseItemInfo> tmp = new HashMap<>();
            for (SyncBaseItemInfo syncBaseItemInfo : syncBaseItemInfos) {
                try {
                    SyncBaseItem syncBaseItem = createSyncBaseItemRestore(syncBaseItemInfo, (PlayerBaseFull) getPlayerBase4BaseId(syncBaseItemInfo.getBaseId()));
                    tmp.put(syncBaseItem, syncBaseItemInfo);
                } catch (Exception e) {
                    failed = true;
                    failedItems.add(syncBaseItemInfo.getId());
                    logger.log(Level.WARNING, "BaseItemService.restore()", e);
                }
            }
            for (Map.Entry<SyncBaseItem, SyncBaseItemInfo> entry : tmp.entrySet()) {
                try {
                    synchronizeActivateSlave(entry.getKey(), entry.getValue());
                } catch (Exception e) {
                    failed = true;
                    failedItems.add(entry.getValue().getId());
                    logger.log(Level.WARNING, "BaseItemService.restore()", e);
                }
            }
        } while (failed);
        Collection<Integer> basesToRemove = bases.values().stream().filter(playerBase -> ((PlayerBaseFull) playerBase).getItemCount() == 0).map(PlayerBase::getBaseId).collect(Collectors.toList());
        basesToRemove.forEach(baseId -> {
            PlayerBase playerBase = bases.remove(baseId);
            logger.warning("BaseItemService.restore(). PlayerBase remove due to no units. baseId: " + baseId + " name: " + playerBase.getName());
        });
    }

    public void processPendingReceivedTickInfos(long tickCount) {
//        if (!pendingReceivedTickInfos.isEmpty()) {
//            TickInfo nextInfo = pendingReceivedTickInfos.peek();
//            long serverTick = (long) nextInfo.getTickCount();
//            logger.info("TICK_SYNC: worker=" + tickCount + " server=" + serverTick + " delta=" + (tickCount - serverTick) + " pending=" + pendingReceivedTickInfos.size() + " items=" + nextInfo.getSyncBaseItemInfos().size());
//        } else if (tickCount % 50 == 0) {
//            logger.info("TICK_SYNC: worker=" + tickCount + " NO pending server ticks");
//        }
        while (!pendingReceivedTickInfos.isEmpty() && pendingReceivedTickInfos.peek().getTickCount() <= tickCount) {
            TickInfo tickInfo = pendingReceivedTickInfos.remove();
            applyTickInfo(tickInfo, tickInfo.getTickCount(), tickCount);
        }
    }

    public void queueCommand(BaseCommand baseCommand) {
        synchronized (commandQueue) {
            commandQueue.add(baseCommand);
        }
    }
}
