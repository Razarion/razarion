package com.btxtech.uiservice.control;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.BaseItemPlacerConfig;
import com.btxtech.shared.dto.ColdGameUiContext;
import com.btxtech.shared.dto.SceneConfig;
import com.btxtech.shared.dto.SlaveQuestInfo;
import com.btxtech.shared.dto.ViewFieldConfig;
import com.btxtech.shared.dto.WarmGameUiContext;
import com.btxtech.shared.gameengine.InitializeService;
import com.btxtech.shared.gameengine.InventoryTypeService;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.LevelService;
import com.btxtech.shared.gameengine.TerrainTypeService;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.datatypes.config.QuestConfig;
import com.btxtech.shared.gameengine.datatypes.packets.QuestProgressInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeTickInfo;
import com.btxtech.shared.system.alarm.Alarm;
import com.btxtech.shared.system.alarm.AlarmRaisedException;
import com.btxtech.shared.system.alarm.AlarmRaiser;
import com.btxtech.shared.utils.GeometricUtil;
import com.btxtech.uiservice.cockpit.ChatCockpitService;
import com.btxtech.uiservice.cockpit.MainCockpitService;
import com.btxtech.uiservice.cockpit.ScreenCover;
import com.btxtech.uiservice.dialog.ModalDialogManager;
import com.btxtech.uiservice.renderer.BabylonRendererService;
import com.btxtech.uiservice.item.BaseItemUiService;
import com.btxtech.uiservice.system.boot.Boot;
import com.btxtech.uiservice.user.UserUiService;
import jakarta.inject.Inject;
import jakarta.inject.Provider;
import jakarta.inject.Singleton;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Created by Beat
 * 05.07.2016.
 */
@Singleton // @Singleton lead to crashes with errai CDI
public class GameUiControl { // Equivalent worker class is PlanetService
    private final Logger logger = Logger.getLogger(GameUiControl.class.getName());
    private final Provider<Scene> sceneInstance;
    private final BabylonRendererService babylonRendererService;
    private final BaseItemUiService baseItemUiService;
    private final MainCockpitService cockpitService;
    private final ChatCockpitService chatUiService;
    private final ItemTypeService itemTypeService;
    private final TerrainTypeService terrainTypeService;
    private final LevelService levelService;
    private final InventoryTypeService inventoryTypeService;
    private final Provider<UserUiService> userUiService;
    private final Provider<Boot> boot;
    private final InitializeService initializeService;
    private final ModalDialogManager modalDialogManager;
    private final Provider<ScreenCover> screenCover;
    private final Provider<AbstractServerSystemConnection> serverSystemConnectionInstance;
    private ColdGameUiContext coldGameUiContext;
    private int nextSceneNumber;
    private Scene currentScene;
    private Date sceneStartTimeStamp;
    private List<SceneConfig> scenes;
    /** The world was handed over once in this game - see onInitialSlaveSynchronized. */
    private boolean initialSlaveSynchronized;
    private AbstractServerSystemConnection abstractServerSystemConnection;
    private GameEngineMode gameEngineMode;
    private int consuming;
    private int generating;
    private QuestConfig serverQuest;
    private QuestProgressInfo serverQuestProgress;
    /** The player is on his way to another planet - see onPlanetChange. */
    private boolean leavingPlanet;

    @Inject
    public GameUiControl(Provider<AbstractServerSystemConnection> serverSystemConnectionInstance,
                         Provider<ScreenCover> screenCover,
                         ModalDialogManager modalDialogManager,
                         InitializeService initializeService,
                         Provider<Boot> boot,
                         Provider<UserUiService> userUiService,
                         InventoryTypeService inventoryTypeService,
                         LevelService levelService,
                         TerrainTypeService terrainTypeService,
                         ItemTypeService itemTypeService,
                         ChatCockpitService chatUiService,
                         MainCockpitService cockpitService,
                         BaseItemUiService baseItemUiService,
                         Provider<Scene> sceneInstance,
                         BabylonRendererService babylonRendererService) {
        this.serverSystemConnectionInstance = serverSystemConnectionInstance;
        this.screenCover = screenCover;
        this.modalDialogManager = modalDialogManager;
        this.initializeService = initializeService;
        this.boot = boot;
        this.userUiService = userUiService;
        this.inventoryTypeService = inventoryTypeService;
        this.levelService = levelService;
        this.terrainTypeService = terrainTypeService;
        this.itemTypeService = itemTypeService;
        this.chatUiService = chatUiService;
        this.cockpitService = cockpitService;
        this.baseItemUiService = baseItemUiService;
        this.sceneInstance = sceneInstance;
        this.babylonRendererService = babylonRendererService;
    }

    public void onWarmGameConfigLoaded(WarmGameUiContext warmGameUiContext) {
        this.coldGameUiContext.setWarmGameUiContext(warmGameUiContext);
        gameEngineMode = warmGameUiContext.getGameEngineMode();
        cockpitService.blinkAvailableUnlock(coldGameUiContext.getWarmGameUiContext().isAvailableUnlocks());
        initServerQuest(warmGameUiContext.getSlaveQuestInfo());
    }

    public void onBuildRejected(Integer itemTypeId) {
        cockpitService.buildRejected(itemTypeId != null ? itemTypeId : 0);
    }

    public void onUnitGiven(Integer itemTypeId) {
        cockpitService.unitGiven(itemTypeId != null ? itemTypeId : 0);
    }

    public void onNewBaseOffer(boolean offer) {
        cockpitService.offerNewBase(offer);
    }

    public void init() {
        abstractServerSystemConnection = serverSystemConnectionInstance.get();
        abstractServerSystemConnection.init();
        itemTypeService.init(coldGameUiContext.getStaticGameConfig());
        terrainTypeService.init(coldGameUiContext.getStaticGameConfig());
        levelService.init(coldGameUiContext.getStaticGameConfig());
        inventoryTypeService.init(coldGameUiContext.getStaticGameConfig());
        initializeService.setColdGameUiContext(coldGameUiContext);
        AlarmRaiser.onNull(getPlanetConfig(),
                Alarm.Type.INVALID_GAME_UI_CONTEXT,
                "No planet",
                coldGameUiContext.getWarmGameUiContext().getGameUiControlConfigId());
        // TODO terrainScrollHandler.setPlanetSize(getPlanetConfig().getSize());
    }

    public void closeConnection() {
        if (abstractServerSystemConnection != null) {
            abstractServerSystemConnection.close();
            abstractServerSystemConnection = null;
        }
    }

    public void initWarm() {
        abstractServerSystemConnection.sendGameSessionUuid();
        gameEngineMode = coldGameUiContext.getWarmGameUiContext().getGameEngineMode();
        // TODO terrainScrollHandler.setPlanetSize(getPlanetConfig().getSize());
        cockpitService.blinkAvailableUnlock(coldGameUiContext.getWarmGameUiContext().isAvailableUnlocks());
    }

    public void start() {
        cockpitService.show(userUiService.get().getUserContext());
        nextSceneNumber = 0;
        initialSlaveSynchronized = false;
        /*
         * Reported before the branch below, and carrying the mode, because the branch is where the
         * two outcomes part: a MASTER runs a scene on the next line, a SLAVE returns and waits.
         * Measured on PROD over seven days, five sessions a day report every startup task complete
         * and are never shown the base placer - with no engine error and no field that separates
         * them from a session that works. Everything after RUN_GAME was unmeasured, so "no scene
         * ever ran" and "a scene ran without a placer" looked the same: like nothing.
         */
        reportStartupStage("GAME_START", "mode=" + gameEngineMode);
        if (gameEngineMode == GameEngineMode.SLAVE) {
            // Scene started if slave synchronized (from GameEngine)
            return;
        }
        if (gameEngineMode == GameEngineMode.MASTER) {
            scenes = coldGameUiContext.getWarmGameUiContext().getSceneConfigs();
            if (scenes.isEmpty()) {
                throw new AlarmRaisedException(Alarm.Type.INVALID_GAME_UI_CONTEXT, "No scenes defined", coldGameUiContext.getWarmGameUiContext().getGameUiControlConfigId());
            }
            runScene();
            return;
        }
        throw new IllegalArgumentException("Unknown GameEngineMode: " + coldGameUiContext.getWarmGameUiContext().getGameEngineMode());
    }

    /**
     * Rethrows without building a new exception around it.
     * <p>
     * Wrapping named the step, which is how "runScene.run(Multiplayer wait for base created)" was
     * found - but a wrapped exception carries the wrapper's stack, and in TeaVM WASM-GC that
     * stack is the only thing that ever names the failing call. The step is known now; the frames
     * are what is missing. So the original goes back up untouched and the name goes to the log.
     */
    private RuntimeException rethrow(String step, Throwable t) {
        if (t instanceof Error) {
            throw (Error) t;
        }
        if (t instanceof RuntimeException) {
            throw (RuntimeException) t;
        }
        return new IllegalStateException(step + ": " + t.getMessage(), t);
    }

    /**
     * Never at the expense of the start: a beacon that throws would take down the very sequence it
     * is there to observe, and this runs on the path that decides whether the player sees anything
     * at all.
     */
    private void reportStartupStage(String stage, String detail) {
        try {
            babylonRendererService.reportStartupStage(stage, detail);
        } catch (Throwable ignored) {
            // Deliberately silent.
        }
    }

    private void runScene() {
        if (nextSceneNumber == 0) {
            // The chain got off the ground. Its absence after GAME_START is the thing being
            // measured, so it is reported before anything here can throw.
            reportStartupStage("SCENE_FIRST", null);
        }
        try {
            if (currentScene != null) {
                sceneFinished();
                currentScene.cleanup();
            }
            currentScene = sceneInstance.get();
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "runScene.previous", t);
            throw rethrow("runScene.previous", t);
        }
        SceneConfig sceneConfig;
        try {
            sceneConfig = scenes.get(nextSceneNumber);
            currentScene.init(sceneConfig);
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "runScene.init[" + nextSceneNumber + "]", t);
            throw rethrow("runScene.init[" + nextSceneNumber + "]", t);
        }
        sceneStartTimeStamp = new Date();
        try {
            currentScene.run();
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "runScene.run(" + sceneConfig.getInternalName() + ")", t);
            throw rethrow("runScene.run(" + sceneConfig.getInternalName() + ")", t);
        }
    }

    void onSceneCompleted() {
        if (nextSceneNumber + 1 < scenes.size()) {
            nextSceneNumber++;
            runScene();
        } else {
            if (currentScene != null) {
                sceneFinished();
                currentScene.cleanup();
                currentScene = null;
            }
            finished();
        }
    }

    private void sceneFinished() {
        if (sceneStartTimeStamp == null) {
            logger.warning("sceneStartTimeStamp == null");
            return;
        }
        sceneStartTimeStamp = null;
    }

    public void finished() {
        if (gameEngineMode == GameEngineMode.MASTER) {
            // TODO Temporary fix for showing move to first multiplayer planet. Pervents loading new planet if multiplayer planet is done. Because there is no new planet
            modalDialogManager.showLeaveStartTutorial(() -> {
                screenCover.get().fadeInLoadingCover();
                boot.get().startWarm(); // Replace by LifecycleService. Move boot back to client package. Not needed in DevTools.
            });
        }
    }

    public ColdGameUiContext getColdGameUiContext() {
        return coldGameUiContext;
    }

    public void setColdGameUiContext(ColdGameUiContext coldGameUiContext) {
        this.coldGameUiContext = coldGameUiContext;
        userUiService.get().init(coldGameUiContext.getUserContext());
        cockpitService.blinkAvailableUnlock(coldGameUiContext.getWarmGameUiContext().isAvailableUnlocks());

        AlarmRaiser.onNull(coldGameUiContext.getWarmGameUiContext(), Alarm.Type.NO_WARM_GAME_UI_CONTEXT);
        gameEngineMode = coldGameUiContext.getWarmGameUiContext().getGameEngineMode();
        AlarmRaiser.onNull(gameEngineMode, Alarm.Type.INVALID_GAME_UI_CONTEXT, "No engine mode", coldGameUiContext.getWarmGameUiContext().getGameUiControlConfigId());
        initServerQuest(coldGameUiContext.getWarmGameUiContext().getSlaveQuestInfo());
    }

    public PlanetConfig getPlanetConfig() {
        return coldGameUiContext.getWarmGameUiContext().getPlanetConfig();
    }

    public void onQuestPassed() {
        if (currentScene != null) {
            currentScene.onQuestPassed();
        }
    }

    public void onOwnBaseCreated() {
        if (currentScene != null) {
            currentScene.onOwnBaseCreated();
        }
    }

    public void setGameInfo(NativeTickInfo nativeTickInfo) {
        baseItemUiService.updateGameInfo(nativeTickInfo);
    }

    public int getMyLimitation4ItemType(int itemTypeId) {
        int unlockedCount = userUiService.get().getUserContext().getUnlockedItemLimit().getOrDefault(itemTypeId, 0);
        int levelCount = levelService.getLevel(userUiService.get().getUserContext().getLevelId()).limitation4ItemType(itemTypeId);
        int planetCount = getPlanetConfig().imitation4ItemType(itemTypeId);
        return Math.min(levelCount + unlockedCount, planetCount);
    }

    /**
     * The steps are named on the way out because the only trace of a failure here is a WASM trap
     * with no stack: "dereferencing a null pointer" and nothing else. On PROD this is where the
     * Meta cohort loses its units - the handover reaches the base placer and dies, and the tick
     * stream stops with it.
     */
    public void onInitialSlaveSynchronized(DecimalPosition scrollToPosition) {
        // A second hand-over is the worker's game connection coming back after a drop: the world in
        // the worker has been replaced, the scenes here are still the right ones. Running them again
        // tore the quest line down and the new chain broke on the way up - the reason a dropped
        // connection reloaded the whole page until 2026-10-18.
        if (initialSlaveSynchronized) {
            logger.warning("[Reconnect] world handed over again, scenes kept");
            return;
        }
        initialSlaveSynchronized = true;
        try {
            if (scrollToPosition != null) {
                scenes = setupSlaveExistingScenes(scrollToPosition);
            } else {
                scenes = setupSlaveSpawnScenes();
            }
        } catch (Throwable t) {
            logger.log(Level.SEVERE, "onInitialSlaveSynchronized.setupScenes", t);
            throw rethrow("setupScenes", t);
        }
        runScene();
    }

    private List<SceneConfig> setupSlaveExistingScenes(DecimalPosition scrollToPosition) {
        List<SceneConfig> sceneConfigs = new ArrayList<>();

        sceneConfigs.add(new SceneConfig().internalName("script: Multiplayer Planet viewfield").viewFieldConfig(new ViewFieldConfig().toPosition(scrollToPosition)));
        sceneConfigs.add(new SceneConfig().internalName("script: Process Server Quests").processServerQuests(true));
        return sceneConfigs;
    }

    private List<SceneConfig> setupSlaveSpawnScenes() {
        List<SceneConfig> sceneConfigs = new ArrayList<>();
        DecimalPosition position = null;
        // Set camera Position
        if (coldGameUiContext.getWarmGameUiContext().getSlavePlanetConfig().getStartRegion() != null) {
            if (coldGameUiContext.getWarmGameUiContext().getSlavePlanetConfig().getNoBaseViewPosition() != null) {
                position = coldGameUiContext.getWarmGameUiContext().getSlavePlanetConfig().getNoBaseViewPosition();
            } else {
                position = GeometricUtil.findFreeRandomPosition(coldGameUiContext.getWarmGameUiContext().getSlavePlanetConfig().getStartRegion());
            }
            sceneConfigs.add(new SceneConfig().internalName("script: Multiplayer Planet viewfield").viewFieldConfig(new ViewFieldConfig().toPosition(position)));
        } else {
            logger.warning("No StartRegion defined. Scroll to 0:0 position");
            sceneConfigs.add(new SceneConfig().internalName("script: Multiplayer Planet viewfield default").viewFieldConfig(new ViewFieldConfig().toPosition(DecimalPosition.NULL)));
        }
        // User Spawn
        sceneConfigs.add(new SceneConfig().internalName("Multiplayer wait for base created").waitForBaseCreated(true).startPointPlacerConfig(startPointPlacerConfig().suggestedPosition(position)));
        sceneConfigs.add(new SceneConfig().internalName("script: Process Server Quests").processServerQuests(true));
        return sceneConfigs;
    }

    public void onQuestProgress(QuestProgressInfo questProgressInfo, boolean fromServer) {
        if (fromServer) {
            serverQuestProgress = questProgressInfo;
        }
        if (currentScene != null) {
            currentScene.onQuestProgress(questProgressInfo);
        }
    }

    public void onQuestActivatedServer(QuestConfig quest) {
        // The server repeats the active quest on every system connection, a reconnect included
        // (ClientSystemConnectionService#sendQuestState). The one already shown stays as it is:
        // activating it again would restart its tip and its markers.
        if (quest != null && serverQuest != null && serverQuest.getId() == quest.getId()) {
            return;
        }
        serverQuest = quest;
        if (currentScene != null) {
            currentScene.onQuestActivatedServer(quest);
        }
    }

    public void onQuestPassedServer(QuestConfig quest) {
        serverQuest = null;
        if (currentScene != null) {
            currentScene.onQuestPassedServer(quest);
        }
    }

    public void onAllQuestsCompleted() {
        modalDialogManager.showAllQuestsCompleted();
    }

    public boolean hasActiveServerQuest() {
        return currentScene != null && serverQuest != null;
    }

    public void onEnergyChanged(int consuming, int generating) {
        cockpitService.onEnergyChanged(consuming, generating);
        this.consuming = consuming;
        this.generating = generating;
        handleRadarState(baseItemUiService.hasRadar());
    }

    public void onFactoryWaitingForRazarion(String factoryIds) {
        cockpitService.displayFactoryWaitingForRazarion(factoryIds != null ? factoryIds : "");
    }

    public void onRadarStateChanged(boolean hasRadar) {
        handleRadarState(hasRadar);
    }

    private void handleRadarState(boolean hasRadar) {
        RadarState radarState;
        if (!hasRadar) {
            radarState = RadarState.NONE;
        } else {
            if (consuming <= generating) {
                radarState = RadarState.WORKING;
            } else {
                radarState = RadarState.NO_POWER;
            }
        }
        cockpitService.showRadar(radarState);
        cockpitService.displayRadarsWithoutPower(radarState == RadarState.NO_POWER ? baseItemUiService.getRadarIds() : "");
    }

    /**
     * The new level belongs to another planet. The base here goes while the departure is on screen:
     * that is no base lost, and no new one is started on this planet.
     */
    public void onPlanetChange() {
        leavingPlanet = true;
    }

    public boolean isLeavingPlanet() {
        return leavingPlanet;
    }

    public void onBaseLost() {
        if (gameEngineMode == GameEngineMode.SLAVE) {
            if (currentScene != null) {
                currentScene.cleanup();
            }
            cockpitService.onEnergyChanged(0, 0);
            scenes = new ArrayList<>();
            scenes.add(new SceneConfig().internalName("Multiplayer wait for base created").waitForBaseCreated(true).startPointPlacerConfig(startPointPlacerConfig()));
            scenes.add(new SceneConfig().internalName("script: Process Server Quests").processServerQuests(true));
            nextSceneNumber = 0;
            runScene();
        }
    }

    /**
     * The placer of the start base: the same for a new player and for one whose base is gone. The
     * base lost one used to add an enemy free radius of 10 m, so its disc was 10 m wider than the
     * one the player had seen at the start (user 2026-12-24, base given up by selling the builder).
     * The server checks no such radius when it creates the base.
     */
    private BaseItemPlacerConfig startPointPlacerConfig() {
        return new BaseItemPlacerConfig().allowedArea(coldGameUiContext.getWarmGameUiContext().getSlavePlanetConfig().getStartRegion());
    }

    public boolean isSellSuppressed() {
        return currentScene != null && currentScene.getSceneConfig().getSuppressSell() != null && currentScene.getSceneConfig().getSuppressSell();
    }

    public GameEngineMode getGameEngineMode() {
        return gameEngineMode;
    }

    public Scene getCurrentScene() {
        return currentScene;
    }

    private void initServerQuest(SlaveQuestInfo slaveQuestInfo) {
        if (slaveQuestInfo != null) {
            serverQuest = slaveQuestInfo.getActiveQuest();
            serverQuestProgress = slaveQuestInfo.getQuestProgressInfo();
        } else {
            serverQuest = null;
            serverQuestProgress = null;
        }
    }

    public QuestConfig getServerQuest() {
        return serverQuest;
    }

    public QuestProgressInfo getServerQuestProgress() {
        return serverQuestProgress;
    }

    public enum RadarState {
        NONE,
        NO_POWER,
        WORKING
    }
}
