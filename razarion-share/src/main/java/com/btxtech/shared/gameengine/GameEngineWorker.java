package com.btxtech.shared.gameengine;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.datatypes.SingleHolder;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.datatypes.Vertex;
import com.btxtech.shared.dto.BoxItemPosition;
import com.btxtech.shared.dto.InitialSlaveSyncItemInfo;
import com.btxtech.shared.dto.ResourceItemPosition;
import com.btxtech.shared.dto.UseInventoryItem;
import com.btxtech.shared.gameengine.datatypes.BoxContent;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.command.BaseCommand;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.datatypes.config.QuestConfig;
import com.btxtech.shared.gameengine.datatypes.config.StaticGameConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.packets.PlayerBaseInfo;
import com.btxtech.shared.gameengine.datatypes.packets.ProjectileFiredInfo;
import com.btxtech.shared.gameengine.datatypes.packets.QuestProgressInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncItemDeletedInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncItemSpawnStart;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.IntIntMap;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeSimpleSyncBaseItemTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeSyncBaseItemTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.PlayerBaseDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.SyncBoxItemSimpleDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.SyncResourceItemSimpleDto;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.BoxService;
import com.btxtech.shared.gameengine.planet.CommandService;
import com.btxtech.shared.gameengine.planet.GameLogicListener;
import com.btxtech.shared.gameengine.planet.GameLogicService;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.PlanetTickListener;
import com.btxtech.shared.gameengine.planet.ResourceService;
import com.btxtech.shared.gameengine.planet.SyncItemContainerServiceImpl;
import com.btxtech.shared.gameengine.planet.SynchronizationSendingContext;
import com.btxtech.shared.gameengine.planet.bot.BotService;
import com.btxtech.shared.gameengine.planet.connection.AbstractServerGameConnection;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncBoxItem;
import com.btxtech.shared.gameengine.planet.model.SyncItem;
import com.btxtech.shared.gameengine.planet.model.SyncResourceItem;
import com.btxtech.shared.gameengine.planet.quest.QuestListener;
import com.btxtech.shared.gameengine.planet.quest.QuestService;
import com.btxtech.shared.gameengine.planet.terrain.TerrainService;
import com.btxtech.shared.gameengine.planet.terrain.TerrainTile;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainAnalyzer;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.system.ExceptionHandler;
import com.btxtech.shared.utils.ExceptionUtil;

import jakarta.inject.Provider;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Created by Beat
 * 18.07.2016.
 */
public abstract class GameEngineWorker implements PlanetTickListener, QuestListener, GameLogicListener {

    /**
     * Diagnostic for the engine tick budget. Makes {@link com.btxtech.shared.gameengine.planet.PlanetServiceTracker}
     * dump a per-phase breakdown (quest / pathing / baseItem / projectile / energy / box / tickListener)
     * every 100 ticks, roughly every 10 s, as one {@link com.btxtech.shared.gameengine.planet.TickTelemetry}
     * line - which the page posts to the server's telemetry endpoint.
     * <p>
     * The same switch drives {@link com.btxtech.shared.gameengine.planet.pathing.PathingServiceTracker},
     * which breaks the pathing phase down further. Without it the diagnostic answers "where does the
     * tick go?" with "pathing, ~90% of it" and stops there. Costs a second line per dump.
     * <p>
     * That path deliberately needs no DevTools. An attached debugger parses the WASM module and
     * runs it in a slower, debuggable tier, so every measurement taken with the console open is a
     * measurement of the debugger rather than of the engine. Reading the numbers out of the server
     * log is the only way to time the tick under the conditions a player actually has.
     * <p>
     * Set back to false once the tick budget question is settled: deploy.ps1 builds from the
     * working tree, so a forgotten true ships two log lines per 11 s and player.
     */
    private static final boolean TRACK_TICK_PHASES = true;

    private final Logger logger = Logger.getLogger(GameEngineWorker.class.getName());
    private final List<SyncBaseItem> killedSyncBaseItems = new ArrayList<>();
    private final List<Integer> removedSyncBaseItemIds = new ArrayList<>();
    private final PlanetService planetService;
    private final InitializeService initializeService;
    private final BotService botService;
    private final ResourceService resourceService;
    private final BaseItemService baseItemService;
    private final SyncItemContainerServiceImpl syncItemContainerService;
    private final QuestService questService;
    private final BoxService boxService;
    private final CommandService commandService;
    private final TerrainService terrainService;
    private final Provider<AbstractServerGameConnection> connectionInstance;
    private UserContext userContext;
    private PlayerBase playerBase;
    private boolean sendTickUpdate;
    private boolean initialSyncComplete;
    /**
     * What the client was last told: the ids of the own factories that stand still for lack of
     * Razarion, comma separated, in id order ("" for none). The cockpit turns red, the renderer puts
     * an icon over each of them.
     */
    private String factoriesWaitingForRazarionSent = "";
    private AbstractServerGameConnection serverConnection;
    private GameEngineMode gameEngineMode;
    private String gameSessionUuid;
    /**
     * Resources and boxes the client was given while the height map was still partial, with the
     * height they were given. Sent again once the map is complete if that height turns out wrong -
     * the client places them once and never asks again. See TerrainService#onHeightMapPartial.
     */
    private final Map<SyncResourceItem, Double> resourcesOnPartialMap = new LinkedHashMap<>();
    private final Map<SyncBoxItem, Double> boxesOnPartialMap = new LinkedHashMap<>();
    /** Terrain tiles the renderer asked for while their heights were not there yet. */
    private final List<Index> deferredTerrainTiles = new ArrayList<>();
    private final List<Index> deferredTerrainTypeOrdinals = new ArrayList<>();

    public GameEngineWorker(Provider<AbstractServerGameConnection> connectionInstance,
                            TerrainService terrainService,
                            GameLogicService logicService,
                            CommandService commandService,
                            BoxService boxService,
                            QuestService questService,
                            SyncItemContainerServiceImpl syncItemContainerService,
                            BaseItemService baseItemService,
                            ResourceService resourceService,
                            BotService botService,
                            InitializeService initializeService,
                            PlanetService planetService) {
        this.connectionInstance = connectionInstance;
        this.terrainService = terrainService;
        this.commandService = commandService;
        this.boxService = boxService;
        this.questService = questService;
        this.syncItemContainerService = syncItemContainerService;
        this.baseItemService = baseItemService;
        this.resourceService = resourceService;
        this.botService = botService;
        this.initializeService = initializeService;
        this.planetService = planetService;
        questService.addQuestListener(this);
        logicService.setGameLogicListener(this);
        terrainService.setHeightMapCompleteListener(this::onHeightMapComplete);
    }

    protected abstract void sendToClient(GameEngineControlPackage.Command command, Object... object);

    protected abstract int[] convertIntArray(int[] intArray);

    protected boolean isSharedBufferMode() {
        return false;
    }

    protected void writeTickToSharedBuffer(NativeTickInfo nativeTickInfo) {
    }

    protected void dispatch(GameEngineControlPackage controlPackage) {
        switch (controlPackage.getCommand()) {
            case INITIALIZE:
                initialise((StaticGameConfig) controlPackage.getData(0), (PlanetConfig) controlPackage.getData(1), (UserContext) controlPackage.getData(2), (GameEngineMode) controlPackage.getData(3), (String) controlPackage.getData(4), (DecimalPosition) controlPackage.getData(5));
                break;
            case INITIALIZE_WARM:
                initialiseWarm((PlanetConfig) controlPackage.getData(0), (UserContext) controlPackage.getData(1), (GameEngineMode) controlPackage.getData(2), (String) controlPackage.getData(3));
                break;
            case START:
                start((String) controlPackage.getData(0));
                break;
            case PRECONNECT:
                preconnect((String) controlPackage.getData(0));
                break;
            case STOP_REQUEST:
                stop();
                break;
            case TICK_UPDATE_REQUEST:
                sendTickUpdate = true;
                break;
            case CREATE_RESOURCES:
                resourceService.createResources((Collection<ResourceItemPosition>) controlPackage.getSingleData());
                break;
            case CREATE_HUMAN_BASE_WITH_BASE_ITEM:
                createHumanBaseWithBaseItem((Integer) controlPackage.getData(0), (IntIntMap) controlPackage.getData(1), (String) controlPackage.getData(2), (String) controlPackage.getData(3), (DecimalPosition) controlPackage.getData(4));
                break;
            case USE_INVENTORY_ITEM:
                useInventoryItem((UseInventoryItem) controlPackage.getData(0));
                break;
            case CREATE_BOXES:
                boxService.dropBoxes((List<BoxItemPosition>) controlPackage.getSingleData());
                break;
            case ACTIVATE_QUEST:
                activateQuest(userContext.getUserId(), (QuestConfig) controlPackage.getData(0));
                break;
            case COMMAND_ATTACK:
                commandService.attack((IdsDto) controlPackage.getData(0), (int) controlPackage.getData(1));
                break;
            case COMMAND_FINALIZE_BUILD:
                commandService.finalizeBuild((IdsDto) controlPackage.getData(0), (int) controlPackage.getData(1));
                break;
            case COMMAND_BUILD:
                commandService.build((int) controlPackage.getData(0), (DecimalPosition) controlPackage.getData(1), (int) controlPackage.getData(2), (DecimalPosition) controlPackage.getData(3));
                break;
            case COMMAND_FABRICATE:
                commandService.fabricate((int) controlPackage.getData(0), (int) controlPackage.getData(1));
                break;
            case COMMAND_CANCEL_FACTORY_QUEUE:
                commandService.cancelFactoryQueue((int) controlPackage.getData(0), (int) controlPackage.getData(1));
                break;
            case COMMAND_HARVEST:
                commandService.harvest((IdsDto) controlPackage.getData(0), (int) controlPackage.getData(1));
                break;
            case COMMAND_MOVE:
                commandMove((IdsDto) controlPackage.getData(0), (DecimalPosition) controlPackage.getData(1));
                break;
            case COMMAND_PICK_BOX:
                commandService.pickupBox((IdsDto) controlPackage.getData(0), (int) controlPackage.getData(1));
                break;
            case COMMAND_LOAD_CONTAINER:
                commandService.loadContainer((IdsDto) controlPackage.getData(0), (int) controlPackage.getData(1));
                break;
            case COMMAND_UNLOAD_CONTAINER:
                commandService.unloadContainer((int) controlPackage.getData(0), (DecimalPosition) controlPackage.getData(1));
                break;
            case UPDATE_LEVEL:
                updateLevel((int) controlPackage.getData(0));
                break;
            case TERRAIN_TILE_REQUEST:
                getTerrainTile((Index) controlPackage.getData(0));
                break;
            case SELL_ITEMS:
                sellItems((IdsDto) controlPackage.getData(0));
                break;
            case SURRENDER_BASE:
                surrenderBase();
                break;
            case TERRAIN_TYPE_ORDINALS_REQUEST:
                getTerrainTypeOrdinals((Index) controlPackage.getData(0));
                break;
            default:
                throw new IllegalArgumentException("Unsupported command: " + controlPackage.getCommand());
        }
    }

    private void commandMove(IdsDto syncBaseItemIds, DecimalPosition destination) {
        try {
            commandService.move(syncBaseItemIds, destination);
            sendToClient(GameEngineControlPackage.Command.COMMAND_MOVE_ACK);
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "GameEngineWorker.commandMove() failed"
                    + " ids=" + idsToString(syncBaseItemIds)
                    + " destination=" + destination
                    + " | " + ExceptionUtil.setupStackTrace(null, t), t);
            sendToClient(GameEngineControlPackage.Command.COMMAND_MOVE_ACK);
        }
    }

    private static String idsToString(IdsDto idsDto) {
        if (idsDto == null) {
            return "null";
        }
        List<Integer> ids = idsDto.getIds();
        if (ids == null) {
            return "[null]";
        }
        return ids.toString();
    }

    private void initialise(StaticGameConfig staticGameConfig, PlanetConfig planetConfig, UserContext userContext, GameEngineMode gameEngineMode, String gameSessionUuid, DecimalPosition startPosition) {
        try {
            this.gameSessionUuid = gameSessionUuid;
            initializeService.setStaticGameConfig(staticGameConfig);
            planetService.addTickListener(this);
            initWarmInternal(planetConfig, userContext, gameEngineMode, startPosition,
                    () -> sendToClient(GameEngineControlPackage.Command.INITIALIZED),
                    failString -> sendToClient(GameEngineControlPackage.Command.INITIALISING_FAILED, failString));
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "GameEngineWorker.initialise()", t);
            sendToClient(GameEngineControlPackage.Command.INITIALISING_FAILED, ExceptionUtil.setupStackTrace(null, t));
        }
    }

    private void initialiseWarm(PlanetConfig planetConfig, UserContext userContext, GameEngineMode gameEngineMode, String gameSessionUuid) {
        try {
            this.gameSessionUuid = gameSessionUuid;
            initWarmInternal(planetConfig, userContext, gameEngineMode, null, () -> {
                sendToClient(GameEngineControlPackage.Command.INITIALIZED);
            }, failString -> {
                sendToClient(GameEngineControlPackage.Command.INITIALISING_FAILED, failString);
            });
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "GameEngineWorker.initialiseWarm()", t);
            sendToClient(GameEngineControlPackage.Command.INITIALISING_FAILED, ExceptionUtil.setupStackTrace(null, t));
        }
    }

    /**
     * @param startPosition where the player will be looking, or null when nobody knows yet. It
     *                      decides which part of the height map has to be there before the game
     *                      may start; null means all of it, which is what a warm start does.
     */
    private void initWarmInternal(PlanetConfig planetConfig, UserContext userContext, GameEngineMode gameEngineMode, DecimalPosition startPosition, Runnable finishCallback, Consumer<String> failCallback) {
        this.gameEngineMode = gameEngineMode;
        this.userContext = userContext;
        resourcesOnPartialMap.clear();
        boxesOnPartialMap.clear();
        deferredTerrainTiles.clear();
        deferredTerrainTypeOrdinals.clear();
        // For [SyncSnap]: which units are the player's own - the correction of those is what he sees.
        baseItemService.setLocalUserId(gameEngineMode == GameEngineMode.SLAVE && userContext != null ? userContext.getUserId() : null);
        planetService.initialise(planetConfig, gameEngineMode, null, startPosition, finishCallback, failCallback);
    }

    public void onInitialSlaveSyncItemInfo(InitialSlaveSyncItemInfo initialSlaveSyncItemInfo) {
        // A reconnect only carries on in place when the world it comes back to is the one it left:
        // the same base, or still none. After a server restart an unregistered player has been
        // deleted and the base is gone, and the client's scenes no longer fit - reloading the page,
        // as every drop did before 2026-10-18, sets that up cleanly.
        Integer previousBaseId = playerBase != null ? playerBase.getBaseId() : null;
        if (initialSyncComplete && !java.util.Objects.equals(previousBaseId, initialSlaveSyncItemInfo.getActualBaseId())) {
            logger.warning("[Reconnect] base was " + previousBaseId + ", now " + initialSlaveSyncItemInfo.getActualBaseId() + " - reloading");
            onConnectionLost();
            return;
        }
        planetService.initialSlaveSyncItemInfo(initialSlaveSyncItemInfo);
        if (initialSlaveSyncItemInfo.getActualBaseId() != null) {
            playerBase = baseItemService.getPlayerBase4BaseId(initialSlaveSyncItemInfo.getActualBaseId());
        }
        serverConnection.tickCountRequest();
        initialSyncComplete = true;
        DecimalPosition basePosition = findScrollToBasePosition();
        if (basePosition != null) {
            sendToClient(GameEngineControlPackage.Command.INITIAL_SLAVE_SYNCHRONIZED, basePosition);
        } else {
            // Marshaller can not handle null value
            sendToClient(GameEngineControlPackage.Command.INITIAL_SLAVE_SYNCHRONIZED_NO_BASE);
        }
    }

    private DecimalPosition findScrollToBasePosition() {
        if (playerBase == null) {
            return null;
        }
        final SingleHolder<DecimalPosition> factoryPosition = new SingleHolder<>();
        final SingleHolder<DecimalPosition> builderPosition = new SingleHolder<>();
        final SingleHolder<DecimalPosition> unitPosition = new SingleHolder<>();
        syncItemContainerService.iterateOverBaseItems(false, false, null, syncBaseItem -> {
            if (!syncBaseItem.getBase().equals(playerBase)) {
                return null;
            }
            BaseItemType baseItemType = syncBaseItem.getBaseItemType();
            if (baseItemType.getFactoryType() != null) {
                factoryPosition.setO(syncBaseItem.getAbstractSyncPhysical().getPosition());
                return true;
            }
            if (baseItemType.getBuilderType() != null) {
                builderPosition.setO(syncBaseItem.getAbstractSyncPhysical().getPosition());
            }
            unitPosition.setO(syncBaseItem.getAbstractSyncPhysical().getPosition());
            return null;
        });

        if (!factoryPosition.isEmpty()) {
            return factoryPosition.getO();
        }
        if (!builderPosition.isEmpty()) {
            return builderPosition.getO();
        }
        return unitPosition.getO();
    }

    private void createHumanBaseWithBaseItem(int levelId, IntIntMap unlockedItemLimit, String userId, String name, DecimalPosition position) {
        if (serverConnection != null) {
            serverConnection.createHumanBaseWithBaseItem(position);
        } else {
            if (name.isEmpty()) {
                name = null;
            }
            playerBase = baseItemService.createHumanBaseWithBaseItem(levelId, unlockedItemLimit.getMap(), userId, name, position);
        }
    }

    /**
     * Opens the game connection while the start is still running, and holds what the server sends
     * until #start - see AbstractServerGameConnection#holdMessages for why. Sent right after
     * INITIALIZE, so the mode and the game session uuid the connection announces itself with are
     * set. A MASTER has no connection; a second call is ignored.
     */
    private void preconnect(String bearerToken) {
        try {
            if (gameEngineMode != GameEngineMode.SLAVE || serverConnection != null) {
                return;
            }
            serverConnection = connectionInstance.get();
            serverConnection.holdMessages();
            serverConnection.init(bearerToken);
        } catch (Throwable t) {
            // The start opens the connection itself if this did not.
            logger.log(Level.WARNING, "[EarlyConnect] preconnect failed", t);
            serverConnection = null;
        }
    }

    public void start(String bearerToken) {
        planetService.enableTracking(TRACK_TICK_PHASES);
        planetService.start();
        if (gameEngineMode != GameEngineMode.SLAVE) {
            return;
        }
        if (serverConnection != null && serverConnection.isHoldingMessages()) {
            if (serverConnection.releaseHeldMessages()) {
                return;
            }
            serverConnection.close();
            serverConnection = null;
        }
        if (serverConnection == null) {
            serverConnection = connectionInstance.get();
            serverConnection.init(bearerToken);
        }
    }

    public void stop() {
        try {
            botService.killAllBots();
            planetService.stop();
            userContext = null;
            playerBase = null;
            killedSyncBaseItems.clear();
            removedSyncBaseItemIds.clear();
            sendTickUpdate = false;
            if (serverConnection != null) {
                serverConnection.close();
                serverConnection = null;
            }
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "GameEngineWorker.stop() failed", t);
        }
        sendToClient(GameEngineControlPackage.Command.STOP_RESPONSE);
    }

    private void activateQuest(String userId, QuestConfig questConfig) {
        questService.activateCondition(userId, questConfig);
        onQuestProgressUpdate(userId, questService.getQuestProgressInfo(userId));
    }

    @Override
    public void onPostTick(SynchronizationSendingContext synchronizationSendingContext) {
        if (isSharedBufferMode()) {
            if (!initialSyncComplete) {
                return;
            }
            // SharedArrayBuffer mode: always write, client polls via rAF
            try {
                NativeTickInfo nativeTickInfo = buildNativeTickInfo();
                writeTickToSharedBuffer(nativeTickInfo);
            } catch (Throwable t) {
                ExceptionHandler.handleExceptionOnlyOnce(s -> logger.log(Level.SEVERE, s, t), "GameEngineWorker.onPostTick() shared buffer failed " + t.getMessage(), t);
            }
        } else {
            // postMessage mode: only send when client has requested
            if (!sendTickUpdate) {
                return;
            }
            sendTickUpdate = false;
            try {
                NativeTickInfo nativeTickInfo = buildNativeTickInfo();
                sendToClient(GameEngineControlPackage.Command.TICK_UPDATE_RESPONSE, nativeTickInfo);
            } catch (Throwable t) {
                ExceptionHandler.handleExceptionOnlyOnce(s -> logger.log(Level.SEVERE, s, t), "GameEngineWorker.onPostTick() failed " + t.getMessage(), t);
                sendToClient(GameEngineControlPackage.Command.TICK_UPDATE_RESPONSE_FAIL);
            }
        }
    }

    private NativeTickInfo buildNativeTickInfo() {
        NativeTickInfo nativeTickInfo = new NativeTickInfo();
        List<NativeSyncBaseItemTickInfo> tmp = new ArrayList<>();
        TerrainAnalyzer terrainAnalyzer = terrainService.getTerrainAnalyzer();
        List<Integer> waitingFactoryIds = new ArrayList<>();
        syncItemContainerService.iterateOverItems(true, true, null, syncItem -> {
            try {
                if (syncItem instanceof SyncBaseItem) {
                    SyncBaseItem syncBaseItem = (SyncBaseItem) syncItem;
                    if (playerBase != null && syncBaseItem.getSyncFactory() != null && syncBaseItem.getSyncFactory().isWaitingForRazarion()
                            && playerBase.equals(syncBaseItem.getBase())) {
                        waitingFactoryIds.add(syncBaseItem.getId());
                    }
                    // The site, not the builder: that is what the player waits for and looks at
                    if (playerBase != null && syncBaseItem.getSyncBuilder() != null && syncBaseItem.getSyncBuilder().isWaitingForRazarion()
                            && playerBase.equals(syncBaseItem.getBase())
                            && !waitingFactoryIds.contains(syncBaseItem.getSyncBuilder().getCurrentBuildup().getId())) {
                        waitingFactoryIds.add(syncBaseItem.getSyncBuilder().getCurrentBuildup().getId());
                    }
                    NativeSyncBaseItemTickInfo tickInfo = syncBaseItem.createNativeSyncBaseItemTickInfo(terrainAnalyzer);
                    tmp.add(fixGwtStructureCloneArrayProblem(tickInfo));
                }
            } catch (Throwable t) {
                logger.log(Level.SEVERE, "onPostTick failed syncItem: " + syncItem, t);
            }
            return null;
        });
        nativeTickInfo.updatedNativeSyncBaseItemTickInfos = tmp.stream().toArray(value -> new NativeSyncBaseItemTickInfo[tmp.size()]);
        nativeTickInfo.killedSyncBaseItems = convertAndClearKilled();
        nativeTickInfo.removeSyncBaseItemIds = convertAndClearRemoved();
        if (playerBase != null) {
            nativeTickInfo.resources = (int) playerBase.getResources();
        }
        waitingFactoryIds.sort(null);
        StringBuilder ids = new StringBuilder();
        for (Integer id : waitingFactoryIds) {
            if (ids.length() > 0) {
                ids.append(',');
            }
            ids.append(id);
        }
        String waiting = ids.toString();
        if (!waiting.equals(factoriesWaitingForRazarionSent)) {
            factoriesWaitingForRazarionSent = waiting;
            sendToClient(GameEngineControlPackage.Command.FACTORY_WAITING_FOR_RAZARION, waiting);
        }
        return nativeTickInfo;
    }

    @Override
    public void onResourceCreated(SyncResourceItem syncResourceItem) {
        SyncResourceItemSimpleDto syncResourceItemSimpleDto = new SyncResourceItemSimpleDto();
        syncResourceItemSimpleDto.setId(syncResourceItem.getId());
        syncResourceItemSimpleDto.setItemTypeId(syncResourceItem.getItemType().getId());
        syncResourceItemSimpleDto.setPosition(terrainService.getTerrainAnalyzer().toPosition3d(syncResourceItem.getAbstractSyncPhysical().getPosition()));
        if (!terrainService.isHeightMapComplete()) {
            resourcesOnPartialMap.put(syncResourceItem, syncResourceItemSimpleDto.getPosition().getZ());
        }
        sendToClient(GameEngineControlPackage.Command.RESOURCE_CREATED, syncResourceItemSimpleDto);
    }

    @Override
    public void onResourceDeleted(SyncResourceItem syncResourceItem) {
        resourcesOnPartialMap.remove(syncResourceItem);
        sendToClient(GameEngineControlPackage.Command.RESOURCE_DELETED, syncResourceItem.getId());
    }

    @Override
    public void onBoxCreated(SyncBoxItem syncBoxItem) {
        SyncBoxItemSimpleDto syncBoxItemSimpleDto = new SyncBoxItemSimpleDto();
        syncBoxItemSimpleDto.setId(syncBoxItem.getId());
        syncBoxItemSimpleDto.setItemTypeId(syncBoxItem.getItemType().getId());
        syncBoxItemSimpleDto.setPosition(terrainService.getTerrainAnalyzer().toPosition3d(syncBoxItem.getAbstractSyncPhysical().getPosition()));
        if (!terrainService.isHeightMapComplete()) {
            boxesOnPartialMap.put(syncBoxItem, syncBoxItemSimpleDto.getPosition().getZ());
        }
        sendToClient(GameEngineControlPackage.Command.BOX_CREATED, syncBoxItemSimpleDto);
    }

    @Override
    public void onBoxPicked(String userId, BoxContent boxContent) {
        if (userContext.getUserId().equals(userId)) {
            sendToClient(GameEngineControlPackage.Command.BOX_PICKED, boxContent);
        }
    }

    @Override
    public void onSyncBoxDeleted(SyncBoxItem syncBoxItem, com.btxtech.shared.gameengine.planet.BoxDeletionReason reason) {
        boxesOnPartialMap.remove(syncBoxItem);
        sendToClient(GameEngineControlPackage.Command.BOX_DELETED, syncBoxItem.getId());
    }

    @Override
    public void onSyncBaseItemIdle(SyncBaseItem syncBaseItem) {
        sendToClient(GameEngineControlPackage.Command.SYNC_ITEM_IDLE, fixGwtStructureCloneArrayProblem(syncBaseItem.createNativeSyncBaseItemTickInfo(terrainService.getTerrainAnalyzer())));
    }

    @Override
    public void onSpawnSyncItemStart(SyncBaseItem syncBaseItem) {
        sendToClient(GameEngineControlPackage.Command.SYNC_ITEM_START_SPAWNED, fixGwtStructureCloneArrayProblem(syncBaseItem.createNativeSyncBaseItemTickInfo(terrainService.getTerrainAnalyzer())));
    }

    public void onSpawnSyncItemStartSlave(SyncItemSpawnStart syncItemSpawnStart) {
        Vertex terrainPosition = terrainService.getTerrainAnalyzer().toPosition3d(syncItemSpawnStart.getPosition());
        NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo = new NativeSyncBaseItemTickInfo();
        nativeSyncBaseItemTickInfo.itemTypeId = syncItemSpawnStart.getBaseItemTypeId();
        nativeSyncBaseItemTickInfo.x = terrainPosition.getX();
        nativeSyncBaseItemTickInfo.y = terrainPosition.getY();
        nativeSyncBaseItemTickInfo.z = terrainPosition.getZ();
        sendToClient(GameEngineControlPackage.Command.SYNC_ITEM_START_SPAWNED, nativeSyncBaseItemTickInfo);
    }

    @Override
    public void onBaseCreated(PlayerBaseFull playerBase) {
        if (playerBase.getUserId() != null && playerBase.getUserId().equals(userContext.getUserId())) {
            this.playerBase = playerBase;
        }
        sendBaseToClient(GameEngineControlPackage.Command.BASE_CREATED, playerBase);
    }

    @Override
    public void onBaseSlaveCreated(PlayerBase playerBase) {
        sendBaseToClient(GameEngineControlPackage.Command.BASE_CREATED, playerBase);
    }

    public void onServerBaseCreated(PlayerBaseInfo playerBaseInfo) {
        baseItemService.createBaseSlave(playerBaseInfo);
        if (playerBaseInfo.getUserId() != null && playerBaseInfo.getUserId().equals(userContext.getUserId())) {
            this.playerBase = baseItemService.getPlayerBase4BaseId(playerBaseInfo.getBaseId());
        }
    }

    public void onServerBaseDeleted(int baseId) {
        baseItemService.deleteBaseSlave(baseId);
    }

    public void onServerBaseNameChanged(PlayerBaseInfo playerBaseInfo) {
        PlayerBase playerBase = baseItemService.changeBaseNameChanged(playerBaseInfo.getBaseId(), playerBaseInfo.getName());
        sendBaseToClient(GameEngineControlPackage.Command.BASE_UPDATED, playerBase);
    }

    public void onServerBaseHumanPlayerIdChanged(PlayerBaseInfo playerBaseInfo) {
        PlayerBase playerBase = baseItemService.updateHumanPlayerId(playerBaseInfo.getBaseId(), playerBaseInfo.getUserId());
        sendBaseToClient(GameEngineControlPackage.Command.BASE_UPDATED, playerBase);
    }

    private void sendBaseToClient(GameEngineControlPackage.Command cmd, PlayerBase playerBase) {
        PlayerBaseDto playerBaseDto = new PlayerBaseDto();
        playerBaseDto.setBaseId(playerBase.getBaseId());
        playerBaseDto.setName(playerBase.getName());
        playerBaseDto.setCharacter(playerBase.getCharacter());
        playerBaseDto.setUserId(playerBase.getUserId());
        playerBaseDto.setBotId(playerBase.getBotId());
        playerBaseDto.setCreatedMillis(playerBase.getCreatedMillis());
        sendToClient(cmd, playerBaseDto);
    }

    @Override
    public void onBaseDeleted(PlayerBase playerBase, PlayerBase actorBase) {
        if (playerBase.getUserId() != null && playerBase.getUserId().equals(userContext.getUserId())) {
            this.playerBase = null;
        }
        sendToClient(GameEngineControlPackage.Command.BASE_DELETED, playerBase.getBaseId());
    }

    @Override
    public void onQuestPassed(String userId, QuestConfig questConfig) {
        if (userContext.getUserId().equals(userId)) {
            sendToClient(GameEngineControlPackage.Command.QUEST_PASSED);
        }
    }

    public UserContext getUserContext() {
        return userContext;
    }

    @Override
    public void onSyncBaseItemKilledMaster(SyncBaseItem target, SyncBaseItem actor) {
        killedSyncBaseItems.add(target);
    }

    @Override
    public void onSyncBaseItemKilledSlave(SyncBaseItem target) {
        killedSyncBaseItems.add(target);
    }

    @Override
    public void onSyncBaseItemRemoved(SyncBaseItem syncBaseItem) {
        removedSyncBaseItemIds.add(syncBaseItem.getId());
    }

    @Override
    public void onProjectileFired(SyncBaseItem syncBaseItem, int tagetSyncBaseItemId, DecimalPosition targetPosition) {
        sendToClient(GameEngineControlPackage.Command.PROJECTILE_FIRED, syncBaseItem.getId(), tagetSyncBaseItemId, targetPosition);
    }

    public void onServerProjectileFired(ProjectileFiredInfo info) {
        sendToClient(GameEngineControlPackage.Command.PROJECTILE_FIRED,
                info.getActorSyncBaseItemId(),
                info.getTargetSyncBaseItemId(),
                info.getTargetPosition());
    }

    @Override
    public void onProjectileDetonation(int baseItemTypeId, DecimalPosition position) {
        sendToClient(GameEngineControlPackage.Command.PROJECTILE_DETONATION, baseItemTypeId, position);
    }

    @Override
    public void onSlaveCommandSent(SyncBaseItem syncBaseItemSave, BaseCommand baseCommand) {
        if (serverConnection != null) {
            serverConnection.onCommandSent(baseCommand);
        }
    }


    /**
     * The rest of the height map has arrived. What was handed out from stand-in heights is put right:
     * the tiles the renderer had to wait for are built now, and resources and boxes whose height was
     * wrong are sent again (the client replaces an item it already has).
     */
    private void onHeightMapComplete() {
        int resent = 0;
        for (Map.Entry<SyncResourceItem, Double> entry : resourcesOnPartialMap.entrySet()) {
            if (resendIfMoved(entry.getKey().getAbstractSyncPhysical().getPosition(), entry.getValue())) {
                onResourceCreated(entry.getKey());
                resent++;
            }
        }
        for (Map.Entry<SyncBoxItem, Double> entry : boxesOnPartialMap.entrySet()) {
            if (resendIfMoved(entry.getKey().getAbstractSyncPhysical().getPosition(), entry.getValue())) {
                onBoxCreated(entry.getKey());
                resent++;
            }
        }
        int tiles = deferredTerrainTiles.size() + deferredTerrainTypeOrdinals.size();
        // A warning so it reaches the server log (WorkerLogForwarder) - it is the field measurement.
        logger.warning("[HeightGate] height map complete: " + resourcesOnPartialMap.size() + " resources and "
                + boxesOnPartialMap.size() + " boxes placed before, " + resent + " re-sent, " + tiles + " tiles deferred");
        resourcesOnPartialMap.clear();
        boxesOnPartialMap.clear();
        List<Index> tilesToBuild = new ArrayList<>(deferredTerrainTiles);
        deferredTerrainTiles.clear();
        tilesToBuild.forEach(this::getTerrainTile);
        List<Index> ordinalsToBuild = new ArrayList<>(deferredTerrainTypeOrdinals);
        deferredTerrainTypeOrdinals.clear();
        ordinalsToBuild.forEach(this::getTerrainTypeOrdinals);
    }

    private boolean resendIfMoved(DecimalPosition position, double sentZ) {
        return position != null && Math.abs(terrainService.getTerrainAnalyzer().toPosition3d(position).getZ() - sentZ) > 0.001;
    }

    private void getTerrainTile(Index terrainTileIndex) {
        if (!terrainService.isTileDrawable(terrainTileIndex)) {
            // Built from stand-in heights it would be drawn the wrong shape and kept that way.
            deferredTerrainTiles.add(terrainTileIndex);
            return;
        }
        long time = System.currentTimeMillis();
        TerrainTile terrainTile = terrainService.generateTerrainTile(terrainTileIndex);
        try {
            // The terrain objects' blocked nodes go with the tile. The client asked for the full
            // terrain types only for the tile under the mouse cursor - never on a phone - and its
            // placer judged the ground from the heights alone, blind to terrain objects: a small
            // plant or rock under the building showed green and the master refused the build (PROD
            // 18.-25.11.2026, 20 times, every one on a node blocked by a terrain object). The mask is
            // cheap and cached; the full terrain types are not (about a second on a tile with bot
            // ground plates).
            terrainTile.setBlockedNodeMask(terrainService.getTerrainAnalyzer().getBlockedNodeMask(terrainTileIndex));
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "GameEngineWorker.getTerrainTile() blocked node mask failed for " + terrainTileIndex, t);
        }
        long generationMs = System.currentTimeMillis() - time;
        // Forward the worker generation time alongside the tile so the F8 perf overlay can show it
        // next to the client-side mesh-build time.
        sendToClient(GameEngineControlPackage.Command.TERRAIN_TILE_RESPONSE, terrainTile, (double) generationMs);
    }

    private void sellItems(IdsDto items) {
        if (gameEngineMode == GameEngineMode.MASTER) {
            baseItemService.sellItems(items.getIds(), playerBase);
        } else if (gameEngineMode == GameEngineMode.SLAVE) {
            if (serverConnection != null) {
                serverConnection.sellItems(items);
            }
        } else {
            throw new IllegalStateException("GameEngineWorker.sellItems() illegal gameEngineMode: " + gameEngineMode);
        }
    }

    private void surrenderBase() {
        if (gameEngineMode == GameEngineMode.MASTER) {
            baseItemService.surrenderHumanBase(userContext.getUserId());
        } else if (gameEngineMode == GameEngineMode.SLAVE) {
            if (serverConnection != null) {
                serverConnection.surrenderBase();
            }
        } else {
            throw new IllegalStateException("GameEngineWorker.surrenderBase() illegal gameEngineMode: " + gameEngineMode);
        }
    }

    private void useInventoryItem(UseInventoryItem useInventoryItem) {
        if (gameEngineMode == GameEngineMode.MASTER) {
            baseItemService.useInventoryItem(useInventoryItem, (PlayerBaseFull) playerBase);
        } else if (gameEngineMode == GameEngineMode.SLAVE) {
            if (serverConnection != null) {
                serverConnection.useInventoryItem(useInventoryItem);
            }
        } else {
            throw new IllegalStateException("GameEngineWorker.useInventoryItem() illegal gameEngineMode: " + gameEngineMode);
        }
    }

    public void onServerSyncItemDeleted(SyncItemDeletedInfo syncItemDeletedInfo) {
        SyncItem syncItem = syncItemContainerService.getSyncItem(syncItemDeletedInfo.getId());
        if (syncItem instanceof SyncBaseItem) {
            baseItemService.onSlaveSyncBaseItemDeleted((SyncBaseItem) syncItem, syncItemDeletedInfo);
        } else if (syncItem instanceof SyncResourceItem) {
            resourceService.removeSyncResourceItem((SyncResourceItem) syncItem);
        } else if (syncItem instanceof SyncBoxItem) {
            boxService.removeSyncBoxSlave((SyncBoxItem) syncItem);
        } else {
            // Not known yet: the delete overtook the tick info that creates the item. Remembered, so that
            // tick info does not create it after all (BaseItemService.deletedSlaveIds). Used to throw
            // "unknown type: null", and the item then appeared and stayed.
            baseItemService.rememberDeletedSlave(syncItemDeletedInfo.getId());
        }
    }

    private void updateLevel(int levelId) {
        userContext.levelId(levelId);
        baseItemService.updateLevel(userContext.getUserId(), levelId);
    }

    @Override
    public void onQuestProgressUpdate(String userId, QuestProgressInfo questProgressInfo) {
        if (questProgressInfo != null) {
            sendToClient(GameEngineControlPackage.Command.QUEST_PROGRESS, questProgressInfo);
        }
    }

    @Override
    public void onEnergyStateChanged(PlayerBase base, int consuming, int generating) {
        if (playerBase != null && playerBase.equals(base)) {
            sendToClient(GameEngineControlPackage.Command.ENERGY_CHANGED, consuming, generating);
        }
    }

    public void onConnectionLost() {
        sendToClient(GameEngineControlPackage.Command.CONNECTION_LOST);
    }

    public void updateResourceSlave(Integer resources) {
        if (playerBase != null) {
            playerBase.setResources(resources);
        }
    }

    public String getGameSessionUuid() {
        return gameSessionUuid;
    }

    private NativeSimpleSyncBaseItemTickInfo[] convertAndClearKilled() {
        if (killedSyncBaseItems.isEmpty()) {
            return null;
        }
        NativeSimpleSyncBaseItemTickInfo[] killed = killedSyncBaseItems.stream().map(item -> {
            NativeSimpleSyncBaseItemTickInfo nativeSimpleSyncBaseItemTickInfo = new NativeSimpleSyncBaseItemTickInfo();
            nativeSimpleSyncBaseItemTickInfo.id = item.getId();
            nativeSimpleSyncBaseItemTickInfo.itemTypeId = item.getBaseItemType().getId();
            nativeSimpleSyncBaseItemTickInfo.contained = item.isContainedIn();
            if (!nativeSimpleSyncBaseItemTickInfo.contained) {
                nativeSimpleSyncBaseItemTickInfo.x = item.getAbstractSyncPhysical().getPosition().getX();
                nativeSimpleSyncBaseItemTickInfo.y = item.getAbstractSyncPhysical().getPosition().getY();
            }
            return nativeSimpleSyncBaseItemTickInfo;
        }).toArray(value -> new NativeSimpleSyncBaseItemTickInfo[killedSyncBaseItems.size()]);
        killedSyncBaseItems.clear();
        return killed;
    }

    private int[] convertAndClearRemoved() {
        if (removedSyncBaseItemIds.isEmpty()) {
            return null;
        }
        int[] removedIds = removedSyncBaseItemIds.stream().mapToInt(integer -> integer).toArray();
        removedSyncBaseItemIds.clear();
        return convertIntArray(removedIds);
    }


    private void getTerrainTypeOrdinals(Index terrainTileIndex) {
        if (!terrainService.isTileDrawable(terrainTileIndex)) {
            deferredTerrainTypeOrdinals.add(terrainTileIndex);
            return;
        }
        try {
            sendToClient(GameEngineControlPackage.Command.TERRAIN_TYPE_ORDINALS_RESPONSE,
                    terrainTileIndex,
                    terrainService.generateTerrainTypeOrdinals(terrainTileIndex));
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "GameEngineWorker.getTerrainTypeOrdinals() failed", t);
        }
    }

    private NativeSyncBaseItemTickInfo fixGwtStructureCloneArrayProblem(NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo) {
        if (nativeSyncBaseItemTickInfo.containingItemTypeIds != null) {
            nativeSyncBaseItemTickInfo.containingItemTypeIds = convertIntArray(nativeSyncBaseItemTickInfo.containingItemTypeIds);
        }
        return nativeSyncBaseItemTickInfo;
    }
}
