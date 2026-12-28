package com.btxtech.uiservice.control;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.dto.BoxItemPosition;
import com.btxtech.shared.dto.ColdGameUiContext;
import com.btxtech.shared.dto.ResourceItemPosition;
import com.btxtech.shared.dto.UseInventoryItem;
import com.btxtech.shared.gameengine.GameEngineControlPackage;
import com.btxtech.shared.gameengine.datatypes.BoxContent;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.datatypes.config.QuestConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.packets.QuestProgressInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.IntIntMap;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeSyncBaseItemTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.PlayerBaseDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.SyncBaseItemSimpleDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.SyncBoxItemSimpleDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.SyncItemSimpleDtoUtils;
import com.btxtech.shared.gameengine.datatypes.workerdto.SyncResourceItemSimpleDto;
import com.btxtech.shared.gameengine.planet.terrain.TerrainTile;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.system.alarm.Alarm;
import com.btxtech.shared.system.alarm.AlarmRaisedException;
import com.btxtech.uiservice.inventory.InventoryUiService;
import com.btxtech.uiservice.item.BaseItemUiService;
import com.btxtech.uiservice.item.BoxUiService;
import com.btxtech.uiservice.item.ResourceUiService;
import com.btxtech.uiservice.renderer.BabylonRendererService;
import com.btxtech.uiservice.system.boot.Boot;
import com.btxtech.uiservice.system.boot.DeferredStartup;
import com.btxtech.uiservice.terrain.InputService;
import com.btxtech.uiservice.terrain.TerrainUiService;
import com.btxtech.uiservice.user.UserUiService;

import jakarta.inject.Provider;
import java.util.Collection;
import java.util.List;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Created by Beat
 * 02.01.2017.
 */
    public abstract class GameEngineControl {
    private final Logger logger = Logger.getLogger(GameEngineControl.class.getName());
    private final BaseItemUiService baseItemUiService;
    private final ResourceUiService resourceUiService;
    private final BoxUiService boxUiService;
    private final GameUiControl gameUiControl;
    private final UserUiService userUiService;
    private final InventoryUiService inventoryUiService;
    private final TerrainUiService terrainUiService;
    private final Provider<Boot> boot;
    private final Provider<InputService> inputServices;
    private final BabylonRendererService babylonRendererService;
    private boolean tickUpdateInProgress;
    private boolean tickUpdateBrokenReported;
    private DeferredStartup deferredStartup;
    private Runnable stopCallback;

    public GameEngineControl(Provider<InputService> inputServices,
                             Provider<Boot> boot,
                             TerrainUiService terrainUiService,
                             InventoryUiService inventoryUiService,
                             UserUiService userUiService,
                             GameUiControl gameUiControl,
                             BoxUiService boxUiService,
                             ResourceUiService resourceUiService,
                             BaseItemUiService baseItemUiService,
                             BabylonRendererService babylonRendererService) {
        this.inputServices = inputServices;
        this.boot = boot;
        this.terrainUiService = terrainUiService;
        this.inventoryUiService = inventoryUiService;
        this.userUiService = userUiService;
        this.gameUiControl = gameUiControl;
        this.boxUiService = boxUiService;
        this.resourceUiService = resourceUiService;
        this.baseItemUiService = baseItemUiService;
        this.babylonRendererService = babylonRendererService;
    }

    protected abstract void sendToWorker(GameEngineControlPackage.Command command, Object... data);

    protected abstract void onLoaded();

    public abstract boolean isStarted();

    protected abstract NativeTickInfo castToNativeTickInfo(Object javaScriptObject);

    protected abstract NativeSyncBaseItemTickInfo castToNativeSyncBaseItemTickInfo(Object singleData);

    protected abstract void onConnectionLost();

    public void enableTracking() {
    }

    public void start(String bearerToken) {
        sendToWorker(GameEngineControlPackage.Command.START, bearerToken);
        if (!isSharedBufferMode()) {
            sendToWorker(GameEngineControlPackage.Command.TICK_UPDATE_REQUEST);
        }
    }

    /**
     * Lets a SLAVE worker open its game connection now rather than at #start, so the world the
     * server sends is in by the time the engine starts. Must follow #init: the worker reads the
     * mode from INITIALIZE, and ignores this for a MASTER.
     */
    public void preconnect(String bearerToken) {
        sendToWorker(GameEngineControlPackage.Command.PRECONNECT, bearerToken);
    }

    protected boolean isSharedBufferMode() {
        return false;
    }

    public void stop(Runnable stopCallback) {
        this.stopCallback = stopCallback;
        sendToWorker(GameEngineControlPackage.Command.STOP_REQUEST);
    }

    public void init(ColdGameUiContext coldGameUiContext, DeferredStartup initializationReferredStartup) {
        this.terrainUiService.setPlanetConfig(coldGameUiContext.getWarmGameUiContext().getPlanetConfig());
        this.baseItemUiService.setPvp(coldGameUiContext.getWarmGameUiContext().getPlanetConfig().isPvp());
        this.deferredStartup = initializationReferredStartup;
        sendToWorker(GameEngineControlPackage.Command.INITIALIZE,
                coldGameUiContext.getStaticGameConfig(),
                coldGameUiContext.getWarmGameUiContext().getPlanetConfig(),
                userUiService.getUserContext(),
                coldGameUiContext.getWarmGameUiContext().getGameEngineMode(),
                boot.get().getGameSessionUuid(),
                // Where this player will be put down. It is the only thing that says which corner
                // of the height map has to arrive before the game may start, and the server has
                // already chosen it - see GameUiContextService. Null for a player who already has
                // a base: the engine learns that position later, and the map then loads whole, the
                // way it always did.
                noBaseViewPosition(coldGameUiContext));
    }

    /**
     * The spot the camera will fly to for a player without a base, as the server picked it.
     * <p>
     * Guarded end to end because every step of it can be absent: a warm context without a slave
     * config, a planet that does not place new players by itself. A missing position is not a
     * failure, it is the old behaviour.
     */
    private static DecimalPosition noBaseViewPosition(ColdGameUiContext coldGameUiContext) {
        try {
            return coldGameUiContext.getWarmGameUiContext().getSlavePlanetConfig().getNoBaseViewPosition();
        } catch (Throwable t) {
            return null;
        }
    }

    public void initWarm(PlanetConfig planetConfig, GameEngineMode gameEngineMode, DeferredStartup deferredStartup) {
        this.terrainUiService.setPlanetConfig(planetConfig);
        this.deferredStartup = deferredStartup;
        sendToWorker(GameEngineControlPackage.Command.INITIALIZE_WARM, planetConfig, userUiService.getUserContext(), gameEngineMode, boot.get().getGameSessionUuid());
    }

    void createResources(List<ResourceItemPosition> resourceItemTypePositions) {
        sendToWorker(GameEngineControlPackage.Command.CREATE_RESOURCES, resourceItemTypePositions);
    }

    // Needs to be public or userUiService is not set
    public void createHumanBaseWithBaseItem(DecimalPosition position) {
        sendToWorker(GameEngineControlPackage.Command.CREATE_HUMAN_BASE_WITH_BASE_ITEM,
                userUiService.getUserContext().getLevelId(),
                new IntIntMap().map(userUiService.getUserContext().getUnlockedItemLimit()),
                userUiService.getUserContext().getUserId(),
                userUiService.getUserContext().getName() == null ? "" : userUiService.getUserContext().getName(), // Errai demarsheller is not able to handle top level null JSON object
                position);
    }

    public void useInventoryItem(UseInventoryItem useInventoryItem) {
        sendToWorker(GameEngineControlPackage.Command.USE_INVENTORY_ITEM, useInventoryItem);
    }

    public void moveCmd(Collection<SyncBaseItemSimpleDto> items, DecimalPosition terrainPosition) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_MOVE, SyncItemSimpleDtoUtils.toIds(items), terrainPosition);
        // TODO gameTipService.onCommandSent(new CommandInfo(CommandInfo.Type.MOVE));
    }

    public void attackCmd(Collection<SyncBaseItemSimpleDto> attackers, SyncBaseItemSimpleDto target) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_ATTACK, SyncItemSimpleDtoUtils.toIds(attackers), target.getId());
        // TODO gameTipService.onCommandSent(new CommandInfo(CommandInfo.Type.ATTACK));
    }

    public void harvestCmd(Collection<SyncBaseItemSimpleDto> harvesters, SyncResourceItemSimpleDto resource) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_HARVEST, SyncItemSimpleDtoUtils.toIds(harvesters), resource.getId());
        // TODO gameTipService.onCommandSent(new CommandInfo(CommandInfo.Type.HARVEST));
    }

    public void pickBoxCmd(Collection<SyncBaseItemSimpleDto> pickers, SyncBoxItemSimpleDto box) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_PICK_BOX, SyncItemSimpleDtoUtils.toIds(pickers), box.getId());
        // TODO gameTipService.onCommandSent(new CommandInfo(CommandInfo.Type.PICK_BOX).setSynBoxItemId(box.getId()));
    }

    public void loadContainerCmd(Collection<SyncBaseItemSimpleDto> contained, SyncBaseItemSimpleDto container) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_LOAD_CONTAINER, SyncItemSimpleDtoUtils.toIds(contained), container.getId());
        // gameTipService.onCommandSent(new CommandInfo(CommandInfo.Type.LOAD_CONTAINER).setSynBoxItemId(box.getId()));
    }

    public void unloadContainerCmd(int containerId, DecimalPosition unloadPosition) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_UNLOAD_CONTAINER, containerId, unloadPosition);
        // gameTipService.onCommandSent(new CommandInfo(CommandInfo.Type.UNLOAD_CONTAINER).setSynBoxItemId(box.getId()));
    }

    public void finalizeBuildCmd(Collection<SyncBaseItemSimpleDto> builders, SyncBaseItemSimpleDto toBeFinalized) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_FINALIZE_BUILD, SyncItemSimpleDtoUtils.toIds(builders), toBeFinalized.getId());
        // TODO gameTipService.onCommandSent(new CommandInfo(CommandInfo.Type.FINALIZE_BUILD).setToBeFinalizedId(toBeFinalized.getId()));
    }

    public void fabricateCmd(int factoryId, BaseItemType toBeBuild) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_FABRICATE, factoryId, toBeBuild.getId());
        // TODO gameTipService.onCommandSent(new CommandInfo(CommandInfo.Type.FABRICATE).setToBeBuiltId(toBeBuild.getId()));
    }

    public void sellItems(Collection<SyncBaseItemSimpleDto> items) {
        sendToWorker(GameEngineControlPackage.Command.SELL_ITEMS, SyncItemSimpleDtoUtils.toIds(items));
    }

    // --- Direct ID-based command methods (called from TS via GameCommandService bridge) ---

    public void moveCmdIds(int[] itemIds, double x, double y) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_MOVE, intArrayToIdsDto(itemIds), new DecimalPosition(x, y));
    }

    public void attackCmdIds(int[] itemIds, int targetId) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_ATTACK, intArrayToIdsDto(itemIds), targetId);
    }

    public void harvestCmdIds(int[] itemIds, int resourceId) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_HARVEST, intArrayToIdsDto(itemIds), resourceId);
    }

    public void pickBoxCmdIds(int[] itemIds, int boxId) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_PICK_BOX, intArrayToIdsDto(itemIds), boxId);
    }

    public void loadContainerCmdIds(int[] itemIds, int containerId) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_LOAD_CONTAINER, intArrayToIdsDto(itemIds), containerId);
    }

    public void finalizeBuildCmdIds(int[] itemIds, int toBeFinalizedId) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_FINALIZE_BUILD, intArrayToIdsDto(itemIds), toBeFinalizedId);
    }

    public void buildCmdIds(int builderId, DecimalPosition position, int toBeBuildTypeId, DecimalPosition rallyPoint) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_BUILD, builderId, position, toBeBuildTypeId, rallyPoint);
    }

    public void fabricateCmdIds(int factoryId, int toBeBuildTypeId) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_FABRICATE, factoryId, toBeBuildTypeId);
    }

    public void cancelFactoryQueueCmdIds(int factoryId, int queueIndex) {
        sendToWorker(GameEngineControlPackage.Command.COMMAND_CANCEL_FACTORY_QUEUE, factoryId, queueIndex);
    }

    public void sellItemIds(int[] itemIds) {
        sendToWorker(GameEngineControlPackage.Command.SELL_ITEMS, intArrayToIdsDto(itemIds));
    }

    public void surrenderBase() {
        sendToWorker(GameEngineControlPackage.Command.SURRENDER_BASE);
    }

    private IdsDto intArrayToIdsDto(int[] ids) {
        java.util.List<Integer> list = new java.util.ArrayList<>(ids.length);
        for (int id : ids) {
            list.add(id);
        }
        return new IdsDto().ids(list);
    }

    public void activateQuest(QuestConfig questConfig) {
        sendToWorker(GameEngineControlPackage.Command.ACTIVATE_QUEST, questConfig);
    }

    public void dropBoxes(List<BoxItemPosition> boxItemPositions) {
        sendToWorker(GameEngineControlPackage.Command.CREATE_BOXES, boxItemPositions);
    }

    public void updateLevel(int levelId) {
        sendToWorker(GameEngineControlPackage.Command.UPDATE_LEVEL, levelId);
    }

    public void requestTerrainTile(Index terrainTileIndex) {
        sendToWorker(GameEngineControlPackage.Command.TERRAIN_TILE_REQUEST, terrainTileIndex);
    }

    public void requestTerrainTypeOrdinals(Index terrainTileIndex) {
        sendToWorker(GameEngineControlPackage.Command.TERRAIN_TYPE_ORDINALS_REQUEST, terrainTileIndex);
    }

    protected void onTickUpdate(NativeTickInfo nativeTickInfo) {
        long tickApplyStart = System.currentTimeMillis();
        // A tick that never reaches the end of this method leaves the flag set, and the next one
        // says so. This used to be reported by accident, through PerfmonService complaining that
        // onEntered had been called twice - which is how the WASM traps of 2026-08-01 became
        // visible in the first place. Kept deliberately now that perfmon is gone. Logged once per
        // run of broken ticks, because the condition repeats on every tick until it recovers.
        if (tickUpdateInProgress) {
            if (!tickUpdateBrokenReported) {
                tickUpdateBrokenReported = true;
                logger.severe("onTickUpdate did not complete - the previous tick died between start and end");
                babylonRendererService.reportEngineError("tick did not complete");
            }
        } else {
            tickUpdateBrokenReported = false;
        }
        tickUpdateInProgress = true;
        try {
            if (nativeTickInfo.killedSyncBaseItems != null) {
                baseItemUiService.onSyncBaseItemsExplode(nativeTickInfo.killedSyncBaseItems);
            }
            baseItemUiService.updateSyncBaseItems(nativeTickInfo.updatedNativeSyncBaseItemTickInfos);
            gameUiControl.setGameInfo(nativeTickInfo);
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "Exception in onTickUpdate", t);
            // The tick arrived and applying it threw. Everything the tick carries - units,
            // buildings, bots - is then missing while the game otherwise runs, which is exactly
            // what the Meta cohort sees, and until now this line was the only trace of it.
            babylonRendererService.reportEngineError("onTickUpdate: " + t.getMessage());
        }
        if (!isSharedBufferMode()) {
            sendToWorker(GameEngineControlPackage.Command.TICK_UPDATE_REQUEST);
        }
        tickUpdateInProgress = false;
        // Authoritative per-tick heartbeat for the F8 perf overlay (fires every tick, even idle).
        babylonRendererService.onGameEngineTick(System.currentTimeMillis() - tickApplyStart);
    }

    /**
     * The worker could not build a tick. It answers this way rather than not at all, so the pull
     * loop below keeps running - and the game keeps rendering terrain while no unit, building or
     * bot ever appears, because those are the only things the tick carries. Silent until now.
     */
    private void onTickUpdateFailed() {
        babylonRendererService.reportEngineError("tick update failed");
        sendToWorker(GameEngineControlPackage.Command.TICK_UPDATE_REQUEST);
    }


    private void onInitialized() {
        if (deferredStartup != null) {
            deferredStartup.finished();
            deferredStartup = null;
        }
    }

    private void onInitialisingFailed(String errorText) {
        if (deferredStartup != null) {
            deferredStartup.failed(new AlarmRaisedException(Alarm.Type.FAIL_START_GAME_ENGINE, errorText));
            deferredStartup = null;
        }
    }

    /** Must match WorkerLogForwarder.TELEMETRY_PREFIX in the worker. */
    private static final String TELEMETRY_PREFIX = "TELEMETRY ";

    /**
     * A tick diagnostic line from the worker (TickTelemetry). Not a console line: the TeaVM client
     * posts it to the telemetry endpoint. Here, without a page, it only goes to the log.
     */
    protected void onWorkerTelemetry(String line) {
        logger.fine("[WORKER] " + line);
    }

    /**
     * A line the worker wrote to its own console, which nobody reads. Repeating it here puts it in
     * front of the Angular console hook and from there into the server log, with the origin kept
     * visible so it cannot be mistaken for something the main thread did.
     */
    private void onWorkerLog(String message) {
        if (message == null) {
            return;
        }
        if (message.startsWith(TELEMETRY_PREFIX)) {
            onWorkerTelemetry(message.substring(TELEMETRY_PREFIX.length()));
        } else if (message.startsWith("ERROR ")) {
            logger.severe("[WORKER] " + message.substring("ERROR ".length()));
            // The worker's own failures used to end here, in a console nobody can open on a phone.
            babylonRendererService.reportEngineError("worker: " + message.substring("ERROR ".length()));
        } else if (message.startsWith("WARN ")) {
            logger.warning("[WORKER] " + message.substring("WARN ".length()));
        } else {
            logger.warning("[WORKER] " + message);
        }
    }

    private void onStopped() {
        if (stopCallback != null) {
            stopCallback.run();
            stopCallback = null;
        }
    }

    protected void dispatch(GameEngineControlPackage controlPackage) {
        switch (controlPackage.getCommand()) {
            case LOADED:
                onLoaded();
                break;
            case INITIALIZED:
                onInitialized();
                break;
            case INITIALISING_FAILED:
                onInitialisingFailed((String) controlPackage.getSingleData());
                break;
            case TICK_UPDATE_RESPONSE:
                onTickUpdate(castToNativeTickInfo(controlPackage.getData(0)));
                break;
            case TICK_UPDATE_RESPONSE_FAIL:
                onTickUpdateFailed();
                break;
            case SYNC_ITEM_START_SPAWNED:
                NativeSyncBaseItemTickInfo spawned = castToNativeSyncBaseItemTickInfo(controlPackage.getSingleData());
                babylonRendererService.startSpawn(spawned, baseItemUiService.isPlayerProperty(spawned));
                break;
            case SYNC_ITEM_IDLE:
                // TODO gameTipService.onSyncBaseItemIdle(castToNativeSyncBaseItemTickInfo(controlPackage.getSingleData()));
                break;
            case RESOURCE_CREATED:
                resourceUiService.addResource((SyncResourceItemSimpleDto) controlPackage.getSingleData());
                break;
            case RESOURCE_DELETED:
                resourceUiService.removeResource((Integer) controlPackage.getSingleData());
                break;
            case ENERGY_CHANGED:
                gameUiControl.onEnergyChanged((Integer) controlPackage.getData(0), (Integer) controlPackage.getData(1));
                break;
            case FACTORY_WAITING_FOR_RAZARION:
                gameUiControl.onFactoryWaitingForRazarion((String) controlPackage.getSingleData());
                break;
            case BOX_CREATED:
                boxUiService.addBox((SyncBoxItemSimpleDto) controlPackage.getSingleData());
                break;
            case BOX_DELETED:
                boxUiService.removeBox((Integer) controlPackage.getSingleData());
                break;
            case BASE_CREATED:
                baseItemUiService.addBase((PlayerBaseDto) controlPackage.getSingleData());
                break;
            case BASE_DELETED:
                baseItemUiService.removeBase((Integer) controlPackage.getSingleData());
                break;
            case BASE_UPDATED:
                baseItemUiService.updateBase((PlayerBaseDto) controlPackage.getSingleData());
                break;
            case QUEST_PASSED:
                gameUiControl.onQuestPassed();
                break;
            case BOX_PICKED:
                inventoryUiService.onOnBoxPicked((BoxContent) controlPackage.getSingleData());
                break;
            case PROJECTILE_FIRED:
                baseItemUiService.onProjectileFired((int) controlPackage.getData(0), (int) controlPackage.getData(1), (DecimalPosition) controlPackage.getData(2));
                break;
            case PROJECTILE_DETONATION:
                //effectVisualizationService.onProjectileDetonation((int) controlPackage.getData(0), (DecimalPosition) controlPackage.getData(1));
                break;
            case TERRAIN_TILE_RESPONSE: {
                Double workerMs = (Double) controlPackage.getData(1);
                long clientStart = System.currentTimeMillis();
                // Synchronously builds the Babylon tile mesh (Phase-1 vertex data) on the main thread —
                // this is the part that can stutter while scrolling into new terrain.
                terrainUiService.onTerrainTileResponse((TerrainTile) controlPackage.getData(0));
                babylonRendererService.onTerrainTileBuilt(workerMs != null ? workerMs : 0.0, System.currentTimeMillis() - clientStart);
                break;
            }
            case TERRAIN_TYPE_ORDINALS_RESPONSE:
                terrainUiService.onTerrainTypeOrdinalsResponse((Index) controlPackage.getData(0), (int[]) controlPackage.getData(1));
                break;
            case STOP_RESPONSE:
                onStopped();
                break;
            case QUEST_PROGRESS:
                gameUiControl.onQuestProgress((QuestProgressInfo) controlPackage.getData(0), false);
                break;
            case CONNECTION_LOST:
                onConnectionLost();
                break;
            case INITIAL_SLAVE_SYNCHRONIZED:
                gameUiControl.onInitialSlaveSynchronized((DecimalPosition) controlPackage.getData(0));
                break;
            case INITIAL_SLAVE_SYNCHRONIZED_NO_BASE: // Marshaller can not handle null value
                gameUiControl.onInitialSlaveSynchronized(null);
                break;
            case COMMAND_MOVE_ACK:
                inputServices.get().onMoveCommandAck();
                break;
            case WORKER_LOG:
                onWorkerLog((String) controlPackage.getSingleData());
                break;
            default:
                throw new IllegalArgumentException("Unsupported command: " + controlPackage.getCommand());
        }
    }
}
