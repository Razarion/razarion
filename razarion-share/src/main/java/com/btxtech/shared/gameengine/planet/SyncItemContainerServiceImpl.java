package com.btxtech.shared.gameengine.planet;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.DoubleHolder;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.datatypes.Rectangle2D;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.exception.ItemDoesNotExistException;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.BoxItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.ItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.PhysicalAreaConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.ResourceItemType;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBaseItemInfo;
import com.btxtech.shared.gameengine.planet.bot.BotService;
import com.btxtech.shared.gameengine.datatypes.exception.PositionCanNotBeFoundException;
import com.btxtech.shared.gameengine.planet.model.AbstractSyncPhysical;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncBoxItem;
import com.btxtech.shared.gameengine.planet.model.SyncItem;
import com.btxtech.shared.gameengine.planet.model.SyncPhysicalArea;
import com.btxtech.shared.gameengine.planet.model.SyncPhysicalMovable;
import com.btxtech.shared.gameengine.planet.model.SyncResourceItem;
import com.btxtech.shared.gameengine.planet.terrain.TerrainService;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainAnalyzer;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.utils.GeometricUtil;
import com.btxtech.shared.utils.MathHelper;
import jakarta.inject.Inject;
import jakarta.inject.Provider;
import jakarta.inject.Singleton;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.logging.Logger;

/**
 * Created by Beat
 * 25.07.2016.
 */
@Singleton
public class SyncItemContainerServiceImpl implements SyncItemContainerService {
    private static final int CELL_LENGTH_EXPONENT = 4; // 2 ^ exponent
    private static final int CELL_LENGTH = (int) Math.pow(2, CELL_LENGTH_EXPONENT);
    private final Logger logger = Logger.getLogger(SyncItemContainerServiceImpl.class.getName());
    private final Provider<SyncBaseItem> syncBaseItemProvider;
    private final Provider<SyncResourceItem> syncResourceItemProvider;
    private final Provider<SyncBoxItem> syncBoxItemProvider;
    private final Provider<SyncPhysicalArea> syncPhysicalAreaInstance;
    private final Provider<SyncPhysicalMovable> syncPhysicalMovableInstance;
    private final TerrainService terrainService;
    private final Provider<GuardingItemService> guardingItemServiceInstanceInstance;
    private final Provider<BotService> botServices;
    private final HashMap<Integer, SyncItem> items = new HashMap<>();
    private final HashMap<Index, SyncItemContainerCell> cells = new HashMap<>();
    private final Set<SyncBaseItem> pathingChangedItem = new HashSet<>();
    private int lastItemId = 1;

    @Inject
    public SyncItemContainerServiceImpl(Provider<BotService> botServices,
                                        Provider<GuardingItemService> guardingItemServiceInstanceInstance,
                                        TerrainService terrainService,
                                        Provider<SyncPhysicalMovable> syncPhysicalMovableInstance,
                                        Provider<SyncPhysicalArea> syncPhysicalAreaInstance,
                                        Provider<SyncBoxItem> syncBoxItemProvider,
                                        Provider<SyncResourceItem> syncResourceItemProvider,
                                        Provider<SyncBaseItem> syncBaseItemProvider) {
        this.botServices = botServices;
        this.guardingItemServiceInstanceInstance = guardingItemServiceInstanceInstance;
        this.terrainService = terrainService;
        this.syncPhysicalMovableInstance = syncPhysicalMovableInstance;
        this.syncPhysicalAreaInstance = syncPhysicalAreaInstance;
        this.syncBoxItemProvider = syncBoxItemProvider;
        this.syncResourceItemProvider = syncResourceItemProvider;
        this.syncBaseItemProvider = syncBaseItemProvider;
    }

    /** Whether the container holds anything. Read before a slave snapshot to tell a reconnect
     *  from a first connect - see PlanetService#initialSlaveSyncItemInfo. */
    public boolean isEmpty() {
        synchronized (items) {
            return items.isEmpty();
        }
    }

    public void clear() {
        items.clear();
        cells.clear();
        pathingChangedItem.clear();
        lastItemId = 1;
    }

    public <T> T iterateOverItems(boolean includeNoPosition, boolean includeDead, T defaultReturn, ItemIteratorHandler<T> itemIteratorHandler) {
        return iterateOverItems(includeNoPosition, includeDead, defaultReturn, null, itemIteratorHandler);
    }

    public <T> T iterateOverItems(boolean includeNoPosition, boolean includeDead, T defaultReturn, SyncItem ignoreMe, ItemIteratorHandler<T> itemIteratorHandler) {
        synchronized (items) {
            for (SyncItem syncItem : items.values()) {
                if (ignoreMe != null && ignoreMe.equals(syncItem)) {
                    continue;
                }

                if (!includeDead && !syncItem.isAlive()) {
                    continue;
                }
                if (!includeNoPosition && !syncItem.getAbstractSyncPhysical().hasPosition()) {
                    continue;
                }
                T result = itemIteratorHandler.handleItem(syncItem);
                if (result != null) {
                    return result;
                }
            }
        }
        return defaultReturn;
    }

    /**
     * Calls function for every sync base item
     *
     * @param itemIteratorHandler syncItem : Function<SyncBaseItem, T> returns null if the iteration shall continue T if the iteration shall stop
     */
    public <T> T iterateOverBaseItems(boolean includeNoPosition, boolean includeDead, T defaultReturn, Function<SyncBaseItem, T> itemIteratorHandler) {
        return iterateOverBaseItems(includeNoPosition, includeDead, null, defaultReturn, itemIteratorHandler);
    }

    public void iterateOverBaseItemsIdOrdered(Consumer<SyncBaseItem> itemIteratorHandler) {
        Set<SyncBaseItem> items = new TreeSet<>(Comparator.comparingInt(SyncItem::getId));
        iterateOverBaseItems(false, false, null, null, new Function<SyncBaseItem, Object>() {
            @Override
            public Object apply(SyncBaseItem syncBaseItem) {
                items.add(syncBaseItem);
                return null;
            }
        });
        items.forEach(itemIteratorHandler);
    }

    /**
     * Calls function for every sync base item
     *
     * @param itemIteratorHandler syncItem : Function<SyncBaseItem, T> returns null if the iteration shall continue T if the iteration shall stop
     */
    private <T> T iterateOverBaseItems(boolean includeNoPosition, boolean includeDead, SyncBaseItem ignoreMe, T defaultReturn, Function<SyncBaseItem, T> itemIteratorHandler) {
        synchronized (items) {
            for (SyncItem syncItem : items.values()) {
                if (ignoreMe != null && ignoreMe.equals(syncItem)) {
                    continue;
                }

                if (!(syncItem instanceof SyncBaseItem)) {
                    continue;
                }

                SyncBaseItem syncBaseItem = (SyncBaseItem) syncItem;
                if (!includeDead && !syncBaseItem.isAlive()) {
                    continue;
                }
                if (!includeNoPosition && !syncBaseItem.getAbstractSyncPhysical().hasPosition()) {
                    continue;
                }
                T result = itemIteratorHandler.apply(syncBaseItem);
                if (result != null) {
                    return result;
                }
            }
        }
        return defaultReturn;
    }

    /**
     * Calls function for every sync resource item
     *
     * @param itemIteratorHandler syncItem : Function<SyncResourceItem, T> returns null if the iteration shall continue T if the iteration shall stop
     */
    private <T> T iterateOverResourceItems(T defaultReturn, Function<SyncResourceItem, T> itemIteratorHandler) {
        synchronized (items) {
            for (SyncItem syncItem : items.values()) {
                if (!(syncItem instanceof SyncResourceItem)) {
                    continue;
                }

                SyncResourceItem resourceItem = (SyncResourceItem) syncItem;
                if (!resourceItem.isAlive()) {
                    continue;
                }
                T result = itemIteratorHandler.apply(resourceItem);
                if (result != null) {
                    return result;
                }
            }
        }
        return defaultReturn;
    }

    /**
     * Calls function for every sync box item
     *
     * @param itemIteratorHandler syncItem : Function<SyncBoxItem, T> returns null if the iteration shall continue T if the iteration shall stop
     */
    private <T> T iterateOverBoxItems(T defaultReturn, Function<SyncBoxItem, T> itemIteratorHandler) {
        synchronized (items) {
            for (SyncItem syncItem : items.values()) {
                if (!(syncItem instanceof SyncBoxItem)) {
                    continue;
                }

                SyncBoxItem syncBoxItem = (SyncBoxItem) syncItem;
                T result = itemIteratorHandler.apply(syncBoxItem);
                if (result != null) {
                    return result;
                }
            }
        }
        return defaultReturn;
    }

    public SyncBaseItem createSyncBaseItem(BaseItemType baseItemType, DecimalPosition position2d, double zRotation) {
        SyncBaseItem syncBaseItem = syncBaseItemProvider.get();
        initAndAdd(baseItemType, syncBaseItem);
        syncBaseItem.setAbstractSyncPhysical(createSyncPhysicalArea(syncBaseItem, baseItemType, position2d, zRotation));
        return syncBaseItem;
    }

    public SyncBaseItem createSyncBaseItemSlave(BaseItemType baseItemType, int syncItemId, DecimalPosition position2d, double zRotation) {
        SyncBaseItem syncBaseItem = syncBaseItemProvider.get();
        initAndAddSlave(baseItemType, syncItemId, syncBaseItem);
        syncBaseItem.setAbstractSyncPhysical(createSyncPhysicalArea(syncBaseItem, baseItemType, position2d, zRotation));
        return syncBaseItem;
    }

    SyncResourceItem createSyncResourceItem(ResourceItemType resourceItemType, DecimalPosition position2d, double zRotation) {
        SyncResourceItem syncResourceItem = syncResourceItemProvider.get();
        initAndAdd(resourceItemType, syncResourceItem);
        SyncPhysicalArea syncPhysicalArea = syncPhysicalAreaInstance.get();
        syncPhysicalArea.init(syncResourceItem, resourceItemType.getRadius(), resourceItemType.isFixVerticalNorm(), resourceItemType.getTerrainType(), position2d, zRotation);
        syncResourceItem.setAbstractSyncPhysical(syncPhysicalArea);
        return syncResourceItem;
    }

    SyncResourceItem createSyncResourceItemSlave(ResourceItemType resourceItemType, int syncItemId, DecimalPosition position2d, double zRotation) {
        SyncResourceItem syncResourceItem = syncResourceItemProvider.get();
        initAndAddSlave(resourceItemType, syncItemId, syncResourceItem);
        SyncPhysicalArea syncPhysicalArea = syncPhysicalAreaInstance.get();
        syncPhysicalArea.init(syncResourceItem, resourceItemType.getRadius(), resourceItemType.isFixVerticalNorm(), resourceItemType.getTerrainType(), position2d, zRotation);
        syncResourceItem.setAbstractSyncPhysical(syncPhysicalArea);
        return syncResourceItem;
    }


    SyncBoxItem createSyncBoxItem(BoxItemType boxItemType, DecimalPosition position2d, double zRotation) {
        SyncBoxItem syncBoxItem = syncBoxItemProvider.get();
        initAndAdd(boxItemType, syncBoxItem);
        SyncPhysicalArea syncPhysicalArea = syncPhysicalAreaInstance.get();
        syncPhysicalArea.init(syncBoxItem, boxItemType.getRadius(), boxItemType.isFixVerticalNorm(), boxItemType.getTerrainType(), position2d, zRotation);
        syncBoxItem.setAbstractSyncPhysical(syncPhysicalArea);
        return syncBoxItem;
    }

    SyncBoxItem createSyncBoxItemSlave(BoxItemType boxItemType, int syncItemId, DecimalPosition position2d, double zRotation) {
        SyncBoxItem syncBoxItem = syncBoxItemProvider.get();
        initAndAddSlave(boxItemType, syncItemId, syncBoxItem);
        SyncPhysicalArea syncPhysicalArea = syncPhysicalAreaInstance.get();
        syncPhysicalArea.init(syncBoxItem, boxItemType.getRadius(), boxItemType.isFixVerticalNorm(), boxItemType.getTerrainType(), position2d, zRotation);
        syncBoxItem.setAbstractSyncPhysical(syncPhysicalArea);
        return syncBoxItem;
    }

    /**
     * Refuses a taken id without touching what is already there.
     * <p>
     * The order matters more than it looks. Putting first and checking afterwards means the throw
     * does not prevent the registration - it happens after the good item has already been replaced
     * by the new one, which at this point has no physical area yet: every caller sets that only
     * after this method returns, and it never returns. On the master the ids are generated here so
     * a collision cannot happen, but the mistake is the same one and is corrected in both places.
     */
    private void initAndAdd(ItemType itemType, SyncItem syncItem) {
        synchronized (items) {
            syncItem.init(lastItemId, itemType);
            SyncItem old = items.get(lastItemId);
            if (old != null) {
                throw new IllegalArgumentException("SyncItemContainerService.initAndAdd(). Id is not free. New: " + syncItem + " old: " + old);
            }
            items.put(lastItemId, syncItem);
            lastItemId++;
        }
    }

    /**
     * The same, for ids that come from the server rather than from here - where a collision is not
     * hypothetical. PROD, 2026-08-30: a phone's game socket closed with 1006, the server sent the
     * full snapshot on reconnect, and sixteen ids collided. Each collision replaced a positioned
     * item with a positionless one and then threw; the callers log and carry on, so the container
     * kept the wreckage and onPostTick threw for every item, every tick, until the player reloaded.
     * The factory they were building never finished and their units vanished from the screen.
     */
    private void initAndAddSlave(ItemType itemType, int syncItemId, SyncItem syncItem) {
        synchronized (items) {
            syncItem.init(syncItemId, itemType);
            SyncItem old = items.get(syncItemId);
            if (old != null) {
                throw new IllegalArgumentException("SyncItemContainerService.initAndAddSlave(). Id is not free. New: " + syncItem + " old: " + old);
            }
            items.put(syncItemId, syncItem);
            lastItemId = Math.max(lastItemId + 1, syncItemId + 1);
        }
    }

    private AbstractSyncPhysical createSyncPhysicalArea(SyncBaseItem syncBaseItem, BaseItemType baseItemType, DecimalPosition position2d, double zRotation) {
        PhysicalAreaConfig physicalAreaConfig = baseItemType.getPhysicalAreaConfig();
        if (physicalAreaConfig.fulfilledMovable()) {
            SyncPhysicalMovable syncPhysicalMovable = syncPhysicalMovableInstance.get();
            syncPhysicalMovable.init(syncBaseItem, baseItemType.getPhysicalAreaConfig(), position2d, zRotation);
            return syncPhysicalMovable;
        } else {
            SyncPhysicalArea syncPhysicalArea = syncPhysicalAreaInstance.get();
            syncPhysicalArea.init(syncBaseItem, physicalAreaConfig.getRadius(), physicalAreaConfig.isFixVerticalNorm(), physicalAreaConfig.getTerrainType(), position2d, zRotation);
            return syncPhysicalArea;
        }
    }

    void destroySyncItem(SyncItem syncItem) {
        synchronized (items) {
            SyncItem removed = items.remove(syncItem.getId());
            if (removed == null) {
                logger.severe("Item did not belong to SyncItemContainerService: " + syncItem);
            }
        }
        removedDeadItemFromCell(syncItem);
        if (syncItem instanceof SyncBaseItem) {
            guardingItemServiceInstanceInstance.get().remove((SyncBaseItem) syncItem);
        }
    }

    public SyncItem getSyncItem(int id) {
        return items.get(id);
    }

    private SyncItem getSyncItemSave(int id) {
        SyncItem syncItem = getSyncItem(id);
        if (syncItem != null) {
            return syncItem;
        } else {
            throw new ItemDoesNotExistException(id);
        }
    }

    public SyncBaseItem getSyncBaseItemSave(int id) {
        return (SyncBaseItem) getSyncItemSave(id);
    }

    public SyncBaseItem getSyncBaseItem(int id) {
        return (SyncBaseItem) getSyncItem(id);
    }

    public SyncResourceItem getSyncResourceItem(int id) {
        return (SyncResourceItem) getSyncItem(id);
    }

    private boolean hasItemsInRange(DecimalPosition position, double radius) {
        return iterateOverItems(false, false, false, syncItem ->
                syncItem.getAbstractSyncPhysical().overlap(position, radius) ? Boolean.TRUE : null);
    }

    /**
     * Like {@link #hasItemsInRange} but only for things that will never move away: buildings,
     * resources, boxes, anything with canMove() false.
     * <p>
     * The distinction matters when correcting a move destination. A spot covered by a building is
     * a spot no unit can ever stand on, so the order has to be redirected. A spot covered by
     * another unit is temporary and is already handled by the crowd logic in
     * SyncPhysicalMovable.stopIfDestinationReached - redirecting for that would re-target every
     * group move whose destination happens to have someone standing on it.
     */
    public boolean hasImmovableItemsInRange(DecimalPosition position, double radius) {
        return iterateOverItems(false, false, false, syncItem -> {
            AbstractSyncPhysical physical = syncItem.getAbstractSyncPhysical();
            return !physical.canMove() && physical.overlap(position, radius) ? Boolean.TRUE : null;
        });
    }

    /**
     * The closest position to {@code destination} that is terrain-legal for {@code terrainType} and
     * not covered by an immovable item, searched outwards up to {@code searchRadius}.
     *
     * @return the corrected position, or {@code destination} itself when nothing free was found -
     * the caller then keeps the original order and the movement layer's give-up handles it.
     */
    public DecimalPosition correctDestinationBlockedByImmovable(TerrainType terrainType,
                                                                DecimalPosition destination,
                                                                double radius,
                                                                double searchRadius) {
        try {
            return GeometricUtil.findFreeNearestPosition(destination, searchRadius, position ->
                    terrainService.getTerrainAnalyzer().isTerrainTypeAllowed(terrainType, position, radius)
                            && !hasImmovableItemsInRange(position, radius));
        } catch (PositionCanNotBeFoundException e) {
            return destination;
        }
    }

    public Collection<SyncBaseItem> findBaseItemsOverlapping(DecimalPosition position, double radius, SyncBaseItem ignore) {
        Collection<SyncBaseItem> result = new ArrayList<>();
        iterateOverBaseItems(false, false, ignore, (Void) null, syncBaseItem -> {
            if (syncBaseItem.getAbstractSyncPhysical().overlap(position, radius)) {
                result.add(syncBaseItem);
            }
            return null;
        });
        return result;
    }

    public Collection<SyncBaseItem> findEnemyItems(final PlayerBase playerBase, PlaceConfig region) {
        Collection<SyncBaseItem> enemyItems = new ArrayList<>();
        iterateOverItems(false, false, null, (ItemIteratorHandler<Void>) syncItem -> {
            if (syncItem instanceof SyncBaseItem && ((SyncBaseItem) syncItem).isEnemy(playerBase) && (region == null || region.checkInside(syncItem))) {
                enemyItems.add((SyncBaseItem) syncItem);
            }
            return null;
        });
        return enemyItems;
    }


    public boolean hasItemsInRange(Collection<DecimalPosition> positions, double radius) {
        for (DecimalPosition position : positions) {
            if (hasItemsInRange(position, radius)) {
                return true;
            }
        }
        return false;
    }

    public Collection<SyncBaseItem> findEnemyBaseItemWithPlace(Integer baseItemTypeId, PlayerBase playerBase, PlaceConfig placeConfig) {
        Collection<SyncBaseItem> result = new ArrayList<>();
        iterateOverBaseItems(false, false, null, syncBaseItem -> {
            if (baseItemTypeId != null && syncBaseItem.getItemType().getId() != baseItemTypeId) {
                return null;
            }
            if (!playerBase.isEnemy(syncBaseItem.getBase())) {
                return null;
            }
            if (placeConfig.checkInside(syncBaseItem)) {
                result.add(syncBaseItem);
            }
            return null;
        });
        return result;
    }

    public Collection<SyncBaseItem> findBaseItemInRect(Rectangle2D rectangle) {
        Collection<SyncBaseItem> result = new ArrayList<>();
        iterateOverBaseItems(false, false, null, syncBaseItem -> {
            if (syncBaseItem.getAbstractSyncPhysical().overlap(rectangle)) {
                result.add(syncBaseItem);
            }
            return null;
        });
        return result;
    }

    public DecimalPosition getFreeRandomPosition(TerrainType terrainType, double radius, boolean excludeBotRealm, PlaceConfig placeConfig) {
        return getFreeRandomPosition(terrainType, radius, excludeBotRealm, placeConfig, false);
    }

    /**
     * @param requireBotGround if true, the position (including the item footprint given by radius)
     *                         must sit on a raised bot-ground plateau box. Used so a ground-box bot
     *                         does not build structures on the low terrain beside/below the plateau,
     *                         where they would render sunken (only the top poking above the ground).
     */
    public DecimalPosition getFreeRandomPosition(TerrainType terrainType, double radius, boolean excludeBotRealm, PlaceConfig placeConfig, boolean requireBotGround) {
        return getFreeRandomPosition(terrainType, radius, excludeBotRealm, placeConfig, requireBotGround, null);
    }

    /**
     * @param extraFree optional additional condition a candidate has to meet (checked first, so keep it cheap), may be null
     */
    public DecimalPosition getFreeRandomPosition(TerrainType terrainType, double radius, boolean excludeBotRealm, PlaceConfig placeConfig, boolean requireBotGround, Function<DecimalPosition, Boolean> extraFree) {
        if (placeConfig.getPolygon2D() != null) {
            return GeometricUtil.findFreeRandomPosition(placeConfig.getPolygon2D(), decimalPosition ->
                    isFreeForBot(terrainType, decimalPosition, radius, excludeBotRealm, requireBotGround, extraFree));
        } else if (placeConfig.getPosition() != null) {
            if (placeConfig.getRadius() != null) {
                return GeometricUtil.findFreeRandomPosition(placeConfig.getPosition(), placeConfig.getRadius(), decimalPosition ->
                        isFreeForBot(terrainType, decimalPosition, radius, excludeBotRealm, requireBotGround, extraFree));
            } else {
                return placeConfig.getPosition();
            }
        } else {
            throw new IllegalArgumentException("To find a random place, a polygon or a position must be set");
        }
    }

    public DecimalPosition getFreeNearestPositionToCenter(TerrainType terrainType, double radius, boolean excludeBotRealm, PlaceConfig placeConfig) {
        return getFreeNearestPositionToCenter(terrainType, radius, excludeBotRealm, placeConfig, false);
    }

    public DecimalPosition getFreeNearestPositionToCenter(TerrainType terrainType, double radius, boolean excludeBotRealm, PlaceConfig placeConfig, boolean requireBotGround) {
        return getFreeNearestPositionToCenter(terrainType, radius, excludeBotRealm, placeConfig, requireBotGround, null);
    }

    public DecimalPosition getFreeNearestPositionToCenter(TerrainType terrainType, double radius, boolean excludeBotRealm, PlaceConfig placeConfig, boolean requireBotGround, Function<DecimalPosition, Boolean> extraFree) {
        if (placeConfig.getPosition() != null && placeConfig.getRadius() != null) {
            return GeometricUtil.findFreeNearestPosition(placeConfig.getPosition(), placeConfig.getRadius(), decimalPosition ->
                    isFreeForBot(terrainType, decimalPosition, radius, excludeBotRealm, requireBotGround, extraFree));
        } else {
            // no center+radius to search around -> fall back to the existing random/position logic
            return getFreeRandomPosition(terrainType, radius, excludeBotRealm, placeConfig, requireBotGround, extraFree);
        }
    }

    /**
     * A condition for the free-position search: the footprint (position, radius) is out of reach of every
     * enemy weapon - weapon range plus both radii plus margin. The enemy items are taken once, when this is
     * called, so the check per candidate stays cheap.
     * <p>
     * Bots use it to rebuild a destroyed building away from the units that destroyed it. Otherwise the
     * rebuild lands next to the same parked units, is shot at once, and every kill counts towards the
     * bot's rage (BotEnragementState).
     */
    public Function<DecimalPosition, Boolean> outOfEnemyWeaponReach(PlayerBase playerBase, double radius, double margin) {
        List<DecimalPosition> positions = new ArrayList<>();
        List<Double> reaches = new ArrayList<>();
        iterateOverBaseItems(false, false, null, syncBaseItem -> {
            if (syncBaseItem.getSyncWeapon() != null && syncBaseItem.isEnemy(playerBase) && syncBaseItem.getAbstractSyncPhysical().getPosition() != null) {
                positions.add(syncBaseItem.getAbstractSyncPhysical().getPosition());
                reaches.add(syncBaseItem.getSyncWeapon().getWeaponType().getRange()
                        + syncBaseItem.getAbstractSyncPhysical().getRadius() + radius + margin);
            }
            return null;
        });
        return position -> {
            for (int i = 0; i < positions.size(); i++) {
                if (positions.get(i).getDistance(position) < reaches.get(i)) {
                    return false;
                }
            }
            return true;
        };
    }

    private boolean isFreeForBot(TerrainType terrainType, DecimalPosition position, double radius, boolean excludeBotRealm, boolean requireBotGround, Function<DecimalPosition, Boolean> extraFree) {
        if (extraFree != null && !extraFree.apply(position)) {
            return false;
        }
        if (!isFree(terrainType, position, radius)) {
            return false;
        }
        if (excludeBotRealm && botServices.get().isInRealmOrGround(position)) {
            return false;
        }
        return !requireBotGround || isOnBotGround(position, radius);
    }

    /**
     * True if the whole item footprint (center + the four cardinal points at distance radius) sits on
     * a raised bot-ground plateau box, so it neither overhangs the plateau edge nor renders at the
     * low terrain height.
     */
    private boolean isOnBotGround(DecimalPosition position, double radius) {
        TerrainAnalyzer terrainAnalyzer = terrainService.getTerrainAnalyzer();
        return terrainAnalyzer.isBotGround(position)
                && terrainAnalyzer.isBotGround(position.add(radius, 0))
                && terrainAnalyzer.isBotGround(position.add(-radius, 0))
                && terrainAnalyzer.isBotGround(position.add(0, radius))
                && terrainAnalyzer.isBotGround(position.add(0, -radius));
    }

    private boolean isFree(TerrainType terrainType, DecimalPosition position, double radius) {
        return terrainService.getTerrainAnalyzer().isTerrainTypeAllowed(terrainType, position, radius) && !hasItemsInRange(position, radius);
    }

    public boolean isFree(DecimalPosition position, BaseItemType baseItemType) {
        double radius = baseItemType.getPhysicalAreaConfig().getRadius();
        return isFree(baseItemType.getPhysicalAreaConfig().getTerrainType(), position, radius);
    }

    public boolean isFreePosition(TerrainType terrainType, DecimalPosition position, double radius, boolean excludeBotRealm) {
        if (excludeBotRealm && botServices.get().isInRealmOrGround(position)) {
            return false;
        }
        return isFree(terrainType, position, radius);
    }

    /**
     * Like {@link #isFreePosition} but ignores the items standing there: whether the place could ever take an item
     * of that terrain type, regardless of what is on it now.
     */
    public boolean isUsablePosition(TerrainType terrainType, DecimalPosition position, double radius, boolean excludeBotRealm) {
        if (excludeBotRealm && botServices.get().isInRealmOrGround(position)) {
            return false;
        }
        return terrainService.getTerrainAnalyzer().isTerrainTypeAllowed(terrainType, position, radius);
    }

    public Collection<SyncResourceItem> findResourceItemWithPlace(int resourceItemTypeId, PlaceConfig resourceSelection) {
        Collection<SyncResourceItem> result = new ArrayList<>();
        iterateOverResourceItems(null, syncResourceItem -> {
            if (syncResourceItem.getItemType().getId() != resourceItemTypeId) {
                return null;
            }
            if (resourceSelection.checkInside(syncResourceItem)) {
                result.add(syncResourceItem);
            }
            return null;
        });
        return result;
    }

    public Collection<SyncBaseItem> getSyncBaseItems4BaseItemType(BaseItemType baseItemType) {
        Collection<SyncBaseItem> result = new ArrayList<>();
        iterateOverBaseItems(false, false, null, syncBaseItem -> {
            if (syncBaseItem.getBaseItemType().equals(baseItemType)) {
                result.add(syncBaseItem);
            }
            return null;
        });
        return result;
    }

    public List<SyncBaseItemInfo> getSyncBaseItemInfos() {
        List<SyncBaseItemInfo> syncBaseItemInfos = new ArrayList<>();
        iterateOverBaseItems(true, false, null, syncBaseItem -> {
            syncBaseItemInfos.add(syncBaseItem.getSyncInfo());
            return null;
        });
        return syncBaseItemInfos;
    }


    public void onPositionChanged(SyncItem syncItem, DecimalPosition oldPosition, DecimalPosition newPosition, boolean pathingService) {
        if (pathingService) {
            synchronized (pathingChangedItem) {
                pathingChangedItem.add((SyncBaseItem) syncItem);
            }
        } else {
            onPositionChanged(syncItem, oldPosition, newPosition);
        }
    }

    private void onPositionChanged(SyncItem syncItem, DecimalPosition oldPosition, DecimalPosition newPosition) {
        if (oldPosition != null && newPosition != null) {
            Index oldIndex = position2Index(oldPosition);
            Index newIndex = position2Index(newPosition);
            if (oldIndex.equals(newIndex)) {
                return;
            }
            removeFromCell(oldIndex, syncItem);
            putToCell(newIndex, syncItem);
        } else if (oldPosition == null && newPosition != null) {
            putToCell(position2Index(newPosition), syncItem);
        } else if (oldPosition != null) {
            removeFromCell(position2Index(oldPosition), syncItem);
        } else {
            logger.severe("SyncItemContainerService.onPositionChanged() Unexpected oldPosition == null && newPosition == null for: " + syncItem);
        }
    }

    public void afterPathingServiceTick() {
        synchronized (pathingChangedItem) {
            pathingChangedItem.forEach(syncBaseItem -> {
                if (!syncBaseItem.getAbstractSyncPhysical().canMove()) {
                    logger.severe("SyncItemContainerService.afterPathingServiceTick() Received SyncBaseItem which can not move");
                    return;
                }
                onPositionChanged(syncBaseItem, syncBaseItem.getSyncPhysicalMovable().getOldPosition(), syncBaseItem.getSyncPhysicalMovable().getPosition());
            });
            pathingChangedItem.clear();
        }
    }

    private void removedDeadItemFromCell(SyncItem syncItem) {
        if (syncItem instanceof SyncBaseItem) {
            if (((SyncBaseItem) syncItem).isContainedIn()) {
                return;
            }
        }
        Index cellIndex = position2Index(syncItem.getAbstractSyncPhysical().getPosition());
        removeFromCell(cellIndex, syncItem);
    }

    private void putToCell(Index incellIndexex, SyncItem syncItem) {
        SyncItemContainerCell cell;
        synchronized (cells) {
            cell = cells.get(incellIndexex);
            if (cell == null) {
                cell = new SyncItemContainerCell();
                cells.put(incellIndexex, cell);
            }
        }
        cell.add(syncItem);
    }

    private void removeFromCell(Index cellIndex, SyncItem syncItem) {
        synchronized (cells) {
            SyncItemContainerCell cell = cells.get(cellIndex);
            if (cell == null) {
                logger.severe("SyncItemContainerService.removeFromCell() SyncItem has not been added to cell before: " + syncItem);
            } else {
                cell.remove(syncItem);
                if (cell.isEmpty()) {
                    cells.remove(cellIndex);
                }
            }
        }
    }

    private Index position2Index(DecimalPosition decimalPosition) {
        return new Index(MathHelper.shiftFloor(decimalPosition.getX(), CELL_LENGTH_EXPONENT), MathHelper.shiftFloor(decimalPosition.getY(), CELL_LENGTH_EXPONENT));
    }

    public void iterateCellQuadItem(DecimalPosition center, double width, Consumer<SyncItem> callback) {
        List<Index> cellIndexes = GeometricUtil.rasterizeRectangleInclusive(Rectangle2D.generateRectangleFromMiddlePoint(center, width, width), CELL_LENGTH);
        cellIndexes.forEach(cellIndex -> {
            SyncItemContainerCell cell = cells.get(cellIndex);
            if (cell != null) {
                cell.get().forEach(callback);
            }
        });
    }

    @Override
    public void iterateCellRadiusItem(DecimalPosition center, double radius, Consumer<SyncItem> callback) {
        Set<SyncItem> syncItems = new TreeSet<>((o1, o2) -> {
            double distance1 = o1.getAbstractSyncPhysical().getPosition().getDistance(center);
            double distance2 = o2.getAbstractSyncPhysical().getPosition().getDistance(center);
            int comparision = Double.compare(distance1, distance2);
            if (comparision == 0) {
                return Integer.compare(o1.getId(), o2.getId());
            }
            return comparision;
        });
        iterateCellQuadItem(center, 2.0 * radius + CELL_LENGTH, syncItem -> {
            if (syncItem.getAbstractSyncPhysical().getPosition().getDistance(center) <= radius) {
                syncItems.add(syncItem);
            }
        });
        syncItems.forEach(callback);
    }

    public void iterateCellQuadBaseItem(DecimalPosition center, double width, Consumer<SyncBaseItem> callback) {
        iterateCellRectangleBaseItem(Rectangle2D.generateRectangleFromMiddlePoint(center, width, width), callback);
    }

    /** Base items filed in the cells the rectangle touches - by their centre, so a caller looking for
     * items reaching into the rectangle has to grow it by their radius. */
    public void iterateCellRectangleBaseItem(Rectangle2D rectangle, Consumer<SyncBaseItem> callback) {
        List<Index> cellIndexes = GeometricUtil.rasterizeRectangleInclusive(rectangle, CELL_LENGTH);
        cellIndexes.forEach(cellIndex -> {
            SyncItemContainerCell cell = cells.get(cellIndex);
            if (cell != null) {
                cell.get().stream().filter(syncItem -> syncItem instanceof SyncBaseItem).forEach(syncItem -> callback.accept((SyncBaseItem) syncItem));
            }
        });
    }

    public SyncBaseItem findNearestHumanBaseItemOnPathCell(SimplePath simplePath, double width) {
        for (DecimalPosition wayPosition : simplePath.getWayPositions()) {
            DoubleHolder<SyncBaseItem, Double> best = new DoubleHolder<>();
            iterateCellQuadBaseItem(wayPosition, width, syncBaseItem -> {
                if (syncBaseItem.getBase().getCharacter().isHuman()) {
                    double distance = syncBaseItem.getAbstractSyncPhysical().getPosition().getDistance(wayPosition);
                    if (best.getO1() != null) {
                        if (best.getO2() > distance) {
                            best.setO1(syncBaseItem);
                            best.setO2(distance);
                        }
                    } else {
                        best.setO1(syncBaseItem);
                        best.setO2(distance);
                    }
                }
            });
            if (best.getO1() != null) {
                return best.getO1();
            }
        }
        return null;
    }

    public Collection<SyncItem> getSyncItemsCopy() {
        synchronized (items) {
            return new ArrayList<>(items.values());
        }
    }

}