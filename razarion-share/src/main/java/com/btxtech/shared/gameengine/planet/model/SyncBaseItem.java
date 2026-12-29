package com.btxtech.shared.gameengine.planet.model;


import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Vertex;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.command.AttackCommand;
import com.btxtech.shared.gameengine.datatypes.command.BaseCommand;
import com.btxtech.shared.gameengine.datatypes.command.BuilderCommand;
import com.btxtech.shared.gameengine.datatypes.command.BuilderFinalizeCommand;
import com.btxtech.shared.gameengine.datatypes.command.FactoryCancelQueueCommand;
import com.btxtech.shared.gameengine.datatypes.command.FactoryCommand;
import com.btxtech.shared.gameengine.datatypes.command.HarvestCommand;
import com.btxtech.shared.gameengine.datatypes.command.LoadContainerCommand;
import com.btxtech.shared.gameengine.datatypes.command.MoveCommand;
import com.btxtech.shared.gameengine.datatypes.command.PickupBoxCommand;
import com.btxtech.shared.gameengine.datatypes.command.UnloadContainerCommand;
import com.btxtech.shared.gameengine.datatypes.exception.HouseSpaceExceededException;
import com.btxtech.shared.gameengine.datatypes.exception.InsufficientFundsException;
import com.btxtech.shared.gameengine.datatypes.exception.ItemDoesNotExistException;
import com.btxtech.shared.gameengine.datatypes.exception.ItemLimitExceededException;
import com.btxtech.shared.gameengine.datatypes.exception.NoSuchItemTypeException;
import com.btxtech.shared.gameengine.datatypes.exception.TargetHasNoPositionException;
import com.btxtech.shared.gameengine.datatypes.exception.WrongOperationSurfaceException;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBaseItemInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeSyncBaseItemTickInfo;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.BoxService;
import com.btxtech.shared.gameengine.planet.CommandService;
import com.btxtech.shared.gameengine.planet.GameLogicService;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.SyncItemContainerServiceImpl;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainAnalyzer;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;

import jakarta.inject.Inject;
import jakarta.inject.Provider;

import java.util.logging.Level;
import java.util.logging.Logger;

import static com.btxtech.shared.gameengine.datatypes.workerdto.NativeUtil.toNativeDecimalPosition;
import static com.btxtech.shared.gameengine.planet.terrain.TerrainUtil.WATER_LEVEL;

/**
 * User: Razarion contributors
 * Date: 04.12.2009
 * Time: 19:11:49
 */

public class SyncBaseItem extends SyncItem {
    private static final Logger logger = Logger.getLogger(SyncBaseItem.class.getName());
    private final Provider<SyncWeapon> syncWeaponProvider;
    private final Provider<SyncFactory> syncFactoryProvider;
    private final Provider<SyncBuilder> syncBuilderProvider;
    private final Provider<SyncHarvester> syncHarvesterProvider;
    private final Provider<SyncGenerator> syncGeneratorProvider;
    private final Provider<SyncConsumer> syncConsumerProvider;
    private final Provider<SyncItemContainer> syncItemContainerProvider;
    private final Provider<SyncHouse> syncHouseProvider;
    private final BaseItemService baseItemService;
    private final CommandService commandService;
    private final GameLogicService gameLogicService;
    private final BoxService boxService;
    private final SyncItemContainerServiceImpl syncItemContainerService;

    private PlayerBase base;
    private double buildup;
    private double health;
    private SyncWeapon syncWeapon;
    private SyncFactory syncFactory;
    private SyncBuilder syncBuilder;
    private SyncHarvester syncHarvester;
    private SyncGenerator syncGenerator;
    private SyncConsumer syncConsumer;
    private SyncItemContainer syncItemContainer;
    private SyncHouse syncHouse;
    private boolean isRazarionEarningOrConsuming = false;
    private double spawnProgress;
    private SyncBoxItem syncBoxItemToPick;
    private SyncBaseItem targetContainer;
    /**
     * How often the way to targetContainer was planned again since the load order, see putInContainer().
     * MASTER only, not serialized.
     */
    private int loadReplans;
    static final int MAX_LOAD_REPLANS = 2;
    /** The same as {@link #loadReplans} for the way to syncBoxItemToPick, see pickSyncBoxItem(). */
    private int boxReplans;
    static final int MAX_BOX_REPLANS = 3;
    /** The MASTER changed this item outside a command, the next tick syncs it (BaseItemService.tick). */
    private boolean syncRequested;
    private SyncBaseItem containedIn;

    @Inject
    public SyncBaseItem(SyncItemContainerServiceImpl syncItemContainerService,
                        BoxService boxService,
                        GameLogicService gameLogicService,
                        CommandService commandService,
                        BaseItemService baseItemService,
                        Provider<SyncHouse> syncHouseProvider,
                        Provider<SyncItemContainer> syncItemContainerProvider,
                        Provider<SyncConsumer> syncConsumerProvider,
                        Provider<SyncGenerator> syncGeneratorProvider,
                        Provider<SyncHarvester> syncHarvesterProvider,
                        Provider<SyncBuilder> syncBuilderProvider,
                        Provider<SyncFactory> syncFactoryProvider,
                        Provider<SyncWeapon> syncWeaponProvider) {
        this.syncItemContainerService = syncItemContainerService;
        this.boxService = boxService;
        this.gameLogicService = gameLogicService;
        this.commandService = commandService;
        this.baseItemService = baseItemService;
        this.syncHouseProvider = syncHouseProvider;
        this.syncItemContainerProvider = syncItemContainerProvider;
        this.syncConsumerProvider = syncConsumerProvider;
        this.syncGeneratorProvider = syncGeneratorProvider;
        this.syncHarvesterProvider = syncHarvesterProvider;
        this.syncBuilderProvider = syncBuilderProvider;
        this.syncFactoryProvider = syncFactoryProvider;
        this.syncWeaponProvider = syncWeaponProvider;
    }


    public void setup(PlayerBase base) throws NoSuchItemTypeException {
        this.base = base;

        BaseItemType baseItemType = getBaseItemType();
        health = baseItemType.getHealth();

        if (baseItemType.getWeaponType() != null) {
            syncWeapon = syncWeaponProvider.get();
            syncWeapon.init(baseItemType.getWeaponType(), this);
        } else {
            syncWeapon = null;
        }

        if (baseItemType.getFactoryType() != null) {
            syncFactory = syncFactoryProvider.get();
            syncFactory.init(baseItemType.getFactoryType(), this);
            isRazarionEarningOrConsuming = true;
        } else {
            syncFactory = null;
        }

        if (baseItemType.getBuilderType() != null) {
            syncBuilder = syncBuilderProvider.get();
            syncBuilder.init(baseItemType.getBuilderType(), this);
            isRazarionEarningOrConsuming = true;
        } else {
            syncBuilder = null;
        }

        if (baseItemType.getHarvesterType() != null) {
            syncHarvester = syncHarvesterProvider.get();
            syncHarvester.init(baseItemType.getHarvesterType(), this);
            isRazarionEarningOrConsuming = true;
        } else {
            syncHarvester = null;
        }

        if (baseItemType.getGeneratorType() != null) {
            syncGenerator = syncGeneratorProvider.get();
            syncGenerator.init(baseItemType.getGeneratorType(), this);
        } else {
            syncGenerator = null;
        }

        if (baseItemType.getConsumerType() != null) {
            syncConsumer = syncConsumerProvider.get();
            syncConsumer.init(baseItemType.getConsumerType(), this);
        } else {
            syncConsumer = null;
        }

        if (baseItemType.getItemContainerType() != null) {
            syncItemContainer = syncItemContainerProvider.get();
            syncItemContainer.init(baseItemType.getItemContainerType(), this);
        } else {
            syncItemContainer = null;
        }

        if (baseItemType.getHouseType() != null) {
            syncHouse = syncHouseProvider.get();
            syncHouse.init(baseItemType.getHouseType(), this);
        } else {
            syncHouse = null;
        }
    }

    public PlayerBase getBase() {
        return base;
    }

    public void synchronize(SyncBaseItemInfo syncBaseItemInfo) throws ItemDoesNotExistException {
        // TeaVM WASM-GC traps on null-deref instead of throwing Java NPE — bypasses any
        // try/catch in the caller. Convert to explicit Java exceptions with context so
        // the caller's exception handling fires.
        if (getAbstractSyncPhysical() == null) {
            throw new IllegalStateException("SyncBaseItem.synchronize: abstractSyncPhysical is null for id=" + getId()
                    + " itemTypeId=" + getBaseItemType().getId());
        }
        if (syncBaseItemInfo.getSyncPhysicalAreaInfo() == null) {
            throw new IllegalStateException("SyncBaseItem.synchronize: syncBaseItemInfo.syncPhysicalAreaInfo is null for id=" + getId()
                    + " itemTypeId=" + getBaseItemType().getId());
        }
        health = syncBaseItemInfo.getHealth();
        spawnProgress = syncBaseItemInfo.getSpawnProgress();
        setBuildup(syncBaseItemInfo.getBuildup());
        getAbstractSyncPhysical().synchronize(syncBaseItemInfo.getSyncPhysicalAreaInfo());

        if (syncBaseItemInfo.getSyncBoxItemId() != null) {
            // Null if the box is gone here already: one of a group picked it, and the others' info was still
            // on its way. This threw, and everything after it in the info was lost for the unit.
            syncBoxItemToPick = boxService.findSyncBoxItem(syncBaseItemInfo.getSyncBoxItemId());
        } else {
            syncBoxItemToPick = null;
        }

        if (syncBaseItemInfo.getTargetContainer() != null) {
            targetContainer = syncItemContainerService.getSyncBaseItemSave(syncBaseItemInfo.getTargetContainer());
        } else {
            targetContainer = null;
        }

        if (syncBaseItemInfo.getContainedIn() != null) {
            containedIn = syncItemContainerService.getSyncBaseItemSave(syncBaseItemInfo.getContainedIn());
        } else {
            containedIn = null;
        }

        if (syncWeapon != null) {
            syncWeapon.synchronize(syncBaseItemInfo);
        }

        if (syncFactory != null) {
            syncFactory.synchronize(syncBaseItemInfo);
        }

        if (syncBuilder != null) {
            syncBuilder.synchronize(syncBaseItemInfo);
        }

        if (syncHarvester != null) {
            syncHarvester.synchronize(syncBaseItemInfo);
        }

        if (syncConsumer != null) {
            syncConsumer.synchronize(syncBaseItemInfo);
        }

        if (syncGenerator != null) {
            syncGenerator.synchronize(syncBaseItemInfo);
        }

        if (syncItemContainer != null) {
            syncItemContainer.synchronize(syncBaseItemInfo);
        }
    }

    public SyncBaseItemInfo getSyncInfo() {
        SyncBaseItemInfo syncBaseItemInfo = new SyncBaseItemInfo();
        syncBaseItemInfo.setId(getId());
        syncBaseItemInfo.setSyncPhysicalAreaInfo(getAbstractSyncPhysical().getSyncPhysicalAreaInfo());
        syncBaseItemInfo.setItemTypeId(getItemType().getId());
        syncBaseItemInfo.setBaseId(base.getBaseId());
        syncBaseItemInfo.setHealth(health);
        syncBaseItemInfo.setBuildup(buildup);
        syncBaseItemInfo.setSpawnProgress(spawnProgress);

        if (syncBoxItemToPick != null) {
            syncBaseItemInfo.setSyncBoxItemId(syncBoxItemToPick.getId());
        }

        if (targetContainer != null) {
            syncBaseItemInfo.setTargetContainer(targetContainer.getId());
        }

        if (containedIn != null) {
            syncBaseItemInfo.setContainedIn(containedIn.getId());
        }

        if (syncWeapon != null) {
            syncWeapon.fillSyncItemInfo(syncBaseItemInfo);
        }

        if (syncFactory != null) {
            syncFactory.fillSyncItemInfo(syncBaseItemInfo);
        }

        if (syncBuilder != null) {
            syncBuilder.fillSyncItemInfo(syncBaseItemInfo);
        }

        if (syncHarvester != null) {
            syncHarvester.fillSyncItemInfo(syncBaseItemInfo);
        }

        if (syncConsumer != null) {
            syncConsumer.fillSyncItemInfo(syncBaseItemInfo);
        }

        if (syncGenerator != null) {
            syncGenerator.fillSyncItemInfo(syncBaseItemInfo);
        }

        if (syncItemContainer != null) {
            syncItemContainer.fillSyncItemInfo(syncBaseItemInfo);
        }

        return syncBaseItemInfo;
    }

    public boolean isIdle() {
        return isBuildup() && !isSpawning() && !getAbstractSyncPhysical().hasDestination() && !isAbilityActive() && syncBoxItemToPick == null && targetContainer == null;
    }

    private boolean isAbilityActive() {
        return (syncWeapon != null && syncWeapon.isActive())
                || (syncFactory != null && syncFactory.isActive())
                || (syncBuilder != null && syncBuilder.isActive())
                || (syncHarvester != null && syncHarvester.isActive())
                || (syncItemContainer != null && syncItemContainer.isActive());
    }

    /**
     * @return false if this item consumes power and its base is currently in a power deficit.
     * Abilities (weapon/factory/builder/harvester) are then suspended; movement stays allowed.
     * Items without a consumer are always operating.
     */
    public boolean isEnergyOperating() {
        return syncConsumer == null || syncConsumer.isOperating();
    }

    /**
     * Ticks this sync item
     *
     * @return true if more tick are needed to fullfil the job
     * @throws ItemDoesNotExistException if the target item does no exist any longer
     * @throws NoSuchItemTypeException   if the target item type does not exist
     */
    public boolean tick() throws ItemDoesNotExistException, NoSuchItemTypeException {
        if (isSpawning()) {
            spawnProgress += PlanetService.TICK_FACTOR / (getBaseItemType().getSpawnDurationMillis() / 1000.0);
            if (spawnProgress >= 1.0) {
                spawnProgress = 1.0;
                handleIfItemBecomesReady();
                gameLogicService.onSpawnSyncItemFinished(this);
            } else {
                return true;
            }
        }

        if (syncBoxItemToPick != null) {
            return pickSyncBoxItem();
        }

        if (targetContainer != null) {
            return putInContainer();
        }

        // Power gate: an item whose base lacks power keeps all abilities suspended but may still move.
        if (!isEnergyOperating()) {
            return getAbstractSyncPhysical().hasDestination();
        }

        if (syncWeapon != null && syncWeapon.isActive()) {
            return syncWeapon.tick();
        }

        if (syncFactory != null && syncFactory.isActive()) {
            return syncFactory.tick();
        }

        if (syncBuilder != null && syncBuilder.isActive()) {
            return syncBuilder.tick();
        }

        if (syncHarvester != null && syncHarvester.isActive()) {
            return syncHarvester.tick();
        }

        if (syncItemContainer != null && syncItemContainer.isActive()) {
            return syncItemContainer.tick();
        }

        return getAbstractSyncPhysical().hasDestination();
    }

    public void stop(boolean stopMovable) {
        if (stopMovable) {
            getAbstractSyncPhysical().stop();
        }

        syncBoxItemToPick = null;
        if (targetContainer != null) {
            // Reached here with a container still set means the load did not happen: a new command
            // came in, the unit died, or the movement layer gave up. putInContainer() clears it
            // itself on success, so this line never fires for a load that worked.
            logContainer("load given up", targetContainer);
            targetContainer = null;
        }

        if (syncWeapon != null) {
            syncWeapon.stop();
        }

        if (syncFactory != null) {
            syncFactory.stop();
        }

        if (syncBuilder != null) {
            syncBuilder.stop();
        }

        if (syncHarvester != null) {
            syncHarvester.stop();
        }

        if (syncItemContainer != null) {
            syncItemContainer.stop();
        }
    }

    public void executeCommand(BaseCommand baseCommand) throws ItemDoesNotExistException, InsufficientFundsException, NoSuchItemTypeException, ItemLimitExceededException, HouseSpaceExceededException, WrongOperationSurfaceException {
        checkId(baseCommand);

        if (!isBuildup()) {
            throw new java.lang.IllegalStateException("SyncBaseItem is not buildup: " + this);
        }

        if (baseCommand instanceof AttackCommand) {
            getSyncWeapon().executeCommand((AttackCommand) baseCommand);
            return;
        }

        if (baseCommand instanceof MoveCommand) {
            ((SyncPhysicalMovable) getAbstractSyncPhysical()).setPath(((MoveCommand) baseCommand).getSimplePath());
            return;
        }

        if (baseCommand instanceof HarvestCommand) {
            getSyncHarvester().executeCommand((HarvestCommand) baseCommand);
            return;
        }

        if (baseCommand instanceof BuilderCommand) {
            getSyncBuilder().executeCommand((BuilderCommand) baseCommand);
            return;
        }

        if (baseCommand instanceof BuilderFinalizeCommand) {
            getSyncBuilder().executeCommand((BuilderFinalizeCommand) baseCommand);
            return;
        }

        if (baseCommand instanceof FactoryCommand) {
            getSyncFactory().executeCommand((FactoryCommand) baseCommand);
            return;
        }

        if (baseCommand instanceof FactoryCancelQueueCommand) {
            getSyncFactory().cancelQueueEntry(((FactoryCancelQueueCommand) baseCommand).getQueueIndex());
            return;
        }

        if (baseCommand instanceof LoadContainerCommand) {
            executeLoadContainerCommand((LoadContainerCommand) baseCommand);
            return;
        }

        if (baseCommand instanceof UnloadContainerCommand) {
            getSyncItemContainer().executeCommand((UnloadContainerCommand) baseCommand);
            return;
        }

        if (baseCommand instanceof PickupBoxCommand) {
            PickupBoxCommand pickupBoxCommand = (PickupBoxCommand) baseCommand;
            getSyncPhysicalMovable().setPath(pickupBoxCommand.getSimplePath());
            syncBoxItemToPick = boxService.getSyncBoxItem(pickupBoxCommand.getSynBoxItemId());
            boxReplans = 0;
            return;
        }

        throw new IllegalArgumentException("Command not supported: " + baseCommand);
    }

    private void checkId(BaseCommand baseCommand) {
        if (baseCommand.getId() != getId()) {
            throw new IllegalArgumentException(this + "Id do not match: " + getId() + " command: " + baseCommand.getId());
        }
    }

    private void executeLoadContainerCommand(LoadContainerCommand loadContainerCommand) {
        if (loadContainerCommand.getId() == (loadContainerCommand.getItemContainer())) {
            throw new IllegalArgumentException("Can not contain oneself: " + this);
        }
        targetContainer = syncItemContainerService.getSyncBaseItemSave(loadContainerCommand.getItemContainer());
        loadReplans = 0;
        ((SyncPhysicalMovable) getAbstractSyncPhysical()).setPath(loadContainerCommand.getSimplePath());
        logContainer("load ordered", targetContainer);
    }

    public SyncItem getTarget() {
        if (syncWeapon != null && syncWeapon.isActive()) {
            return syncWeapon.getTarget();
        }

        if (syncBuilder != null && syncBuilder.isActive()) {
            return syncBuilder.getCurrentBuildup();
        }

        if (syncHarvester != null && syncHarvester.isActive()) {
            return syncHarvester.getResource();
        }

        if (syncBoxItemToPick != null) {
            return syncBoxItemToPick;
        }

        if (targetContainer != null) {
            return targetContainer;
        }

        return null;
    }

    public SyncHarvester getSyncHarvester() {
        return syncHarvester;
    }

    public SyncFactory getSyncFactory() {
        return syncFactory;
    }

    public SyncWeapon getSyncWeapon() {
        return syncWeapon;
    }

    public SyncBuilder getSyncBuilder() {
        return syncBuilder;
    }

    public SyncGenerator getSyncGenerator() {
        return syncGenerator;
    }

    public SyncConsumer getSyncConsumer() {
        return syncConsumer;
    }

    public SyncItemContainer getSyncItemContainer() {
        return syncItemContainer;
    }

    public SyncHouse getSyncHouse() {
        return syncHouse;
    }

    public boolean isEnemy(SyncBaseItem syncBaseItem) {
        return baseItemService.isEnemy(this, syncBaseItem);
    }

    public boolean isEnemy(PlayerBase playerBase) {
        return baseItemService.isEnemy(getBase(), playerBase);
    }

    private void decreaseHealth(double damage, SyncBaseItem actor) {
        health -= damage;
        if (health <= 0) {
            health = 0;
            baseItemService.killSyncItem(this, actor);
        }
    }

    public void increaseHealth(double progress) {
        health += progress;
        gameLogicService.onHealthIncreased(this);
        if (health >= getBaseItemType().getHealth()) {
            health = getBaseItemType().getHealth();
        }
    }

    public void clearHealth() {
        health = 0;
    }

    public boolean isBuildup() {
        return buildup >= 1.0;
    }

    public double getBuildup() {
        return buildup;
    }

    public void setBuildup(double buildup) {
        if (buildup > 1.0) {
            this.buildup = 1.0;
        } else if (buildup < 0.0) {
            this.buildup = 0.0;
        } else {
            this.buildup = buildup;
        }
    }

    public boolean isAlive() {
        return health > 0.0;
    }

    public boolean isHealthy() {
        return health >= getBaseItemType().getHealth();
    }

    public double getNormalizedHealth() {
        return Math.min(1.0, health / (double) getBaseItemType().getHealth());
    }

    public void addBuildup(double deltaBuildup) {
        double newBuildup = buildup + deltaBuildup;
        if (buildup < 1.0 && newBuildup >= 1.0) {
            setBuildup(newBuildup);
            handleIfItemBecomesReady();
        } else {
            setBuildup(newBuildup);
        }
    }

    public void handleIfItemBecomesReady() {
        if (isSpawning() || !isBuildup()) {
            return;
        }
        if (syncConsumer != null) {
            syncConsumer.onReady();
        }
        if (syncGenerator != null) {
            syncGenerator.onReady();
        }
        gameLogicService.onBuildup(this);
    }

    public BaseItemType getBaseItemType() {
        return (BaseItemType) getItemType();
    }

    public double getHealth() {
        return health;
    }

    public void setContained(SyncBaseItem itemContainer) {
        this.containedIn = itemContainer;
        getAbstractSyncPhysical().setPosition2d(null, false);
        if (getAbstractSyncPhysical().canMove()) {
            getSyncPhysicalMovable().stop();
        }
    }

    public void clearContained(DecimalPosition position) {
        containedIn = null;
        getAbstractSyncPhysical().setPosition2d(position, false);
    }

    public SyncBaseItem getContainedIn() {
        return containedIn;
    }

    public boolean isContainedIn() {
        return containedIn != null;
    }

    /** On the way to this box to pick it up. */
    public boolean isPicking(SyncBoxItem syncBoxItem) {
        return syncBoxItemToPick == syncBoxItem;
    }

    private boolean pickSyncBoxItem() {
        if (!syncBoxItemToPick.isAlive()) {
            stop(true);
            return false;
        }
        if (!getAbstractSyncPhysical().isInRange(getBaseItemType().getBoxPickupRange(), syncBoxItemToPick)) {
            if (!getAbstractSyncPhysical().canMove()) {
                throw new IllegalStateException("SyncBaseItem out of range from Box and getSyncPhysicalArea can not move");
            }
            if (getSyncPhysicalMovable().hasDestination()) {
                return true;
            }
            // At the end of the way, or the movement layer gave up, and still out of range. This threw
            // in the browser and ended the pick on the server: the unit stood beside the box and the
            // player clicked again until it worked (playtest Orion-94, 2026-12-28). Like a load
            // (putInContainer) the server plans again from where the unit stands, a few times per
            // order; the browser waits for its way or its give-up.
            if (baseItemService.getGameEngineMode() != GameEngineMode.MASTER) {
                return true;
            }
            if (boxReplans >= MAX_BOX_REPLANS || !commandService.replanPickupBox(this, syncBoxItemToPick)) {
                return false; // the caller stops the item
            }
            boxReplans++;
            syncRequested = true;
            return true;
        }
        boxService.onSyncBoxItemPicked(syncBoxItemToPick, this);
        stop(true);
        return false;
    }


    private boolean putInContainer() {
        if (!targetContainer.isAlive()) {
            logContainer("load abandoned, the container is gone", targetContainer);
            stop(true);
            return false;
        }
        if (getAbstractSyncPhysical().isInRange(targetContainer.getSyncItemContainer().getRange(), targetContainer)) {
            SyncBaseItem container = targetContainer;
            // Cleared before stop(), so the give-up line in stop() can tell a load that arrived
            // from one the player or a new command took away. stop() would clear it anyway.
            targetContainer = null;
            // A full container turns the unit away. Logged as "loaded" before, every second for the
            // three Vipers too many in the phone test of 2026-12-18 - and they never boarded.
            logContainer(container.getSyncItemContainer().load(this) ? "loaded" : "load refused, container full", container);
            stop(true);
            return false;
        }
        if (getAbstractSyncPhysical().hasDestination()) {
            return true;
        }
        // At the end of the way, or the movement layer gave up, and still out of range. This stood
        // there for good: the load stayed active, the unit did nothing until the player ordered again.
        // PROD 13.12.2026 (Hawk-36, quest 498): a Badger sent 980 m to a transporter got a way short of
        // it (the search gave up, [SlowPath] 2.8 s shortOfDestination=true), stopped on the way and was
        // ordered twice more by hand. Like an attack (SyncWeapon) the server plans again from where the
        // unit stands, a few times per order; the client waits for its way or its give-up.
        if (baseItemService.getGameEngineMode() != GameEngineMode.MASTER) {
            return true;
        }
        if (loadReplans >= MAX_LOAD_REPLANS || !commandService.replanLoadContainer(this, targetContainer)) {
            return false; // the caller stops the item, stop() logs "load given up"
        }
        loadReplans++;
        syncRequested = true;
        logContainer("load replanned", targetContainer);
        return true;
    }

    /** True once after the MASTER changed this item outside a command. */
    public boolean consumeSyncRequest() {
        boolean requested = syncRequested;
        syncRequested = false;
        return requested;
    }

    /**
     * One line per step of loading a unit into a container - see {@link SyncItemContainer} for the
     * unloading half.
     * <p>
     * Quest 392 is the only place in the game that asks for this, and it fell from 90% passed to
     * none at all over September 2026 without a single line anywhere saying why: the movement is
     * ordinary pathing, the load is silent, and a refused unload returns without a word. The three
     * questions this has to answer are whether the player ever asked for it, whether the unit ever
     * got there, and whether the unload was allowed - and none of them could be answered from
     * outside. MASTER only: the same code runs in the browser worker, where it would be noise.
     * <p>
     * A loaded unit has no position any more, so the distance is only computed while it has one.
     * Until 2026-09-27 the "loaded" line asked for it anyway, threw a NullPointerException on every
     * single load and took the stop() after it down too - the unit went into the container, but
     * its command state was never cleared. And whatever a log line runs into, it must not break
     * the thing it logs, hence the catch.
     */
    private void logContainer(String what, SyncBaseItem container) {
        if (baseItemService.getGameEngineMode() != GameEngineMode.MASTER) {
            return;
        }
        try {
            DecimalPosition position = getAbstractSyncPhysical().getPosition();
            DecimalPosition containerPosition = container.getAbstractSyncPhysical().getPosition();
            logger.warning("[Container] " + what
                    + " item=" + getId() + " type=" + getBaseItemType().getInternalName()
                    + " container=" + container.getId()
                    + " containerType=" + container.getBaseItemType().getInternalName()
                    + " base=" + (getBase() != null ? getBase().getBaseId() : null)
                    + " distance=" + (position != null && containerPosition != null ? round(getAbstractSyncPhysical().getDistance(container)) : "-")
                    + " range=" + round(container.getSyncItemContainer().getRange())
                    + " pos=" + position
                    + " containerPos=" + containerPosition);
        } catch (Throwable t) {
            logger.warning("[Container] " + what + " item=" + getId() + " (log line failed: " + t.getMessage() + ")");
        }
    }

    private static double round(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    public boolean isRazarionEarningOrConsuming() {
        return isRazarionEarningOrConsuming;
    }

    public double getDropBoxPossibility() {
        return getBaseItemType().getDropBoxPossibility();
    }

    public void onAttacked(double damage, SyncBaseItem actor) throws TargetHasNoPositionException {
        gameLogicService.onAttacked(this, actor, damage);
        decreaseHealth(damage, actor);
        if (baseItemService.getGameEngineMode() != GameEngineMode.MASTER) {
            return;
        }
        if (!isAlive()) {
            return;
        }
        if (!actor.isAlive()) {
            return;
        }
        if (syncWeapon == null) {
            return;
        }
        if (!isIdle()) {
            return;
        }
        if (!syncWeapon.isAttackAllowed(actor)) {
            return;
        }

        if (syncWeapon.isInRange(actor)) {
            commandService.defend(this, actor);
        } else if (getBase().getCharacter().isHuman() && getAbstractSyncPhysical().canMove()) {
            // A player's idle unit shot from beyond its own range (a Tower outranges a Viper) drives
            // into range and fires back instead of standing there until it dies. Bots keep their own
            // targeting, so their units are not pulled away by this.
            try {
                commandService.attack(this, actor, true);
            } catch (Throwable t) {
                logger.log(Level.WARNING, "SyncBaseItem.onAttacked() fight back failed: " + this + " actor: " + actor, t);
            }
        }
    }

    public double getSpawnProgress() {
        return spawnProgress;
    }

    public void setSpawnProgress(double spawnProgress) {
        if (spawnProgress > 1.0) {
            this.spawnProgress = 1.0;
        } else if (spawnProgress < 0.0) {
            this.spawnProgress = 0.0;
        } else {
            this.spawnProgress = spawnProgress;
        }
    }

    public boolean isSpawning() {
        return spawnProgress < 1.0;
    }

    public NativeSyncBaseItemTickInfo createNativeSyncBaseItemTickInfo(TerrainAnalyzer terrainAnalyzer) {
        // TeaVM WASM-GC traps on null-deref instead of throwing Java NPE — bypasses the
        // try/catch in GameEngineWorker.buildNativeTickInfo. Convert to explicit Java
        // exceptions with context so the caller's handler fires and the worker survives.
        if (base == null) {
            throw new IllegalStateException("createNativeSyncBaseItemTickInfo: base is null for id=" + getId()
                    + " itemTypeId=" + getBaseItemType().getId());
        }
        NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo = new NativeSyncBaseItemTickInfo();
        nativeSyncBaseItemTickInfo.id = getId();
        nativeSyncBaseItemTickInfo.itemTypeId = getBaseItemType().getId();
        nativeSyncBaseItemTickInfo.baseId = base.getBaseId();
        nativeSyncBaseItemTickInfo.idle = isIdle();
        if (containedIn == null) {
            if (getAbstractSyncPhysical() == null) {
                throw new IllegalStateException("createNativeSyncBaseItemTickInfo: abstractSyncPhysical is null for id=" + getId()
                        + " itemTypeId=" + getBaseItemType().getId() + " baseId=" + base.getBaseId());
            }
            if (syncWeapon != null && syncWeapon.getWeaponType().getTurretAngleVelocity() != null) {
                nativeSyncBaseItemTickInfo.turretAngle = syncWeapon.getTurretAngle();
            }

            Vertex terrainPosition;
            if (getBaseItemType().getPhysicalAreaConfig().getTerrainType() == TerrainType.WATER) {
                terrainPosition = new Vertex(getAbstractSyncPhysical().getPosition(), WATER_LEVEL);
            } else {
                terrainPosition = terrainAnalyzer.toPosition3d(getAbstractSyncPhysical().getPosition());
            }

            nativeSyncBaseItemTickInfo.x = terrainPosition.getX();
            nativeSyncBaseItemTickInfo.y = terrainPosition.getY();
            nativeSyncBaseItemTickInfo.z = terrainPosition.getZ();
            nativeSyncBaseItemTickInfo.angle = getAbstractSyncPhysical().getAngle();
            if (syncHarvester != null && syncHarvester.isHarvesting()) {
                nativeSyncBaseItemTickInfo.harvestingResourcePosition = toNativeDecimalPosition(syncHarvester.getResource().getAbstractSyncPhysical().getPosition());
            }
            if (syncBuilder != null && syncBuilder.isBuilding()) {
                // During the warmup window currentBuildup is still null — fall back to the
                // requested build position so the client can already play the build intro animation.
                DecimalPosition effectiveBuildingPosition = syncBuilder.getEffectiveBuildingPosition();
                if (effectiveBuildingPosition != null) {
                    nativeSyncBaseItemTickInfo.buildingPosition = toNativeDecimalPosition(effectiveBuildingPosition);
                }
                SyncBaseItem buildingTarget = syncBuilder.getCurrentBuildup();
                if (buildingTarget != null) {
                    nativeSyncBaseItemTickInfo.constructing = buildingTarget.getBuildup();
                    nativeSyncBaseItemTickInfo.constructingBaseItemTypeId = buildingTarget.getBaseItemType().getId();
                }
            }
            if (syncFactory != null && syncFactory.isActive()) {
                nativeSyncBaseItemTickInfo.constructing = syncFactory.isInWarmup() ? -1 : syncFactory.getBuildup();
                if (syncFactory.getToBeBuiltType() != null) {
                    nativeSyncBaseItemTickInfo.constructingBaseItemTypeId = syncFactory.getToBeBuiltType().getId();
                }
                if (syncFactory.getRallyPoint() != null) {
                    nativeSyncBaseItemTickInfo.factoryRallyPoint = toNativeDecimalPosition(syncFactory.getRallyPoint());
                }
                if (!syncFactory.getBuildQueue().isEmpty()) {
                    nativeSyncBaseItemTickInfo.factoryBuildQueue = syncFactory.getBuildQueue()
                            .stream()
                            .mapToInt(queued -> queued.getId())
                            .toArray();
                }
            }
            nativeSyncBaseItemTickInfo.contained = false;
        } else {
            nativeSyncBaseItemTickInfo.contained = true;
        }
        if (syncItemContainer != null && syncItemContainer.getContainedItems() != null && !syncItemContainer.getContainedItems().isEmpty()) {
            nativeSyncBaseItemTickInfo.containingItemTypeIds = syncItemContainer.getContainedItems()
                    .stream()
                    .mapToInt(syncBaseItem -> syncBaseItem.getBaseItemType().getId())
                    .toArray();
            nativeSyncBaseItemTickInfo.maxContainingRadius = syncItemContainer.getMaxContainingRadius();
        }
        nativeSyncBaseItemTickInfo.spawning = spawnProgress;
        nativeSyncBaseItemTickInfo.buildup = buildup;
        nativeSyncBaseItemTickInfo.health = getNormalizedHealth();
        return nativeSyncBaseItemTickInfo;
    }


    @Override
    public String toString() {
        return super.toString() + "|" + base;
    }
}
