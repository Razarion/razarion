package com.btxtech.uiservice.item;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Rectangle2D;
import com.btxtech.shared.datatypes.Vertex;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.datatypes.Character;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeSimpleSyncBaseItemTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeSyncBaseItemTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeUtil;
import com.btxtech.shared.gameengine.datatypes.workerdto.PlayerBaseDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.SyncBaseItemSimpleDto;
import com.btxtech.uiservice.Diplomacy;
import com.btxtech.uiservice.cockpit.MainCockpitService;
import com.btxtech.uiservice.control.GameUiControl;
import com.btxtech.uiservice.dialog.ModalDialogManager;
import com.btxtech.uiservice.renderer.BabylonBaseItem;
import com.btxtech.uiservice.renderer.BabylonRendererService;
import com.btxtech.uiservice.renderer.MarkerConfig;
import com.btxtech.uiservice.renderer.ViewField;
import com.btxtech.uiservice.user.UserUiService;
import jakarta.inject.Inject;
import jakarta.inject.Provider;
import jakarta.inject.Singleton;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.LongSupplier;
import java.util.logging.Level;
import java.util.logging.Logger;

import static com.btxtech.shared.gameengine.datatypes.workerdto.NativeUtil.toDecimalPosition;

/**
 * Created by Beat
 * 28.12.2015.
 * *
 */
@Singleton
public class BaseItemUiService {
    private final Logger logger = Logger.getLogger(BaseItemUiService.class.getName());
    private final Map<Integer, PlayerBaseDto> bases = new HashMap<>();
    private final Map<Integer, SyncBaseItemState> syncItemStates = new HashMap<>();
    private final Map<Integer, BabylonBaseItem> babylonBaseItems = new HashMap<>();
    // Same shot may be reported twice: once from the worker's local prediction (instant for
    // the player's own units, lagging by ~one reload for bot units) and once from the
    // server's authoritative broadcast (~50ms after the server fires). Both call into
    // onProjectileFired with identical actor+target. Drop the second within a short window
    // so we don't render the bolt twice. The window is much shorter than any realistic
    // reload time, so legitimate re-fires aren't swallowed.
    private static final long PROJECTILE_FIRED_DEDUPE_WINDOW_MS = 500;
    private final Map<Long, Long> recentProjectileFires = new HashMap<>();
    /**
     * Main-thread milliseconds one tick may spend building the Babylon items of units that come into
     * view. A unit is built from a clone of every mesh of its model - a Viper about 10 ms, a Refinery
     * 37 ms on a Pixel 7 - and when the follow camera brings a bot base into view, six of them
     * arrived in one tick and made it 111 ms (TickApplySlow, 2026-11-27): a visible jerk. Past the
     * budget the remaining units are built in the next ticks, one tick (100 ms) later each; the
     * first unit of a tick is always built, so nothing waits behind an expensive one for long.
     */
    static final long CREATE_BUDGET_MILLIS = 8;
    LongSupplier createClock = System::currentTimeMillis;
    private final Set<Integer> outOfViewItemIds = new HashSet<>();
    /** Units in a transporter, and those just out of it that are not built yet (CREATE_BUDGET_MILLIS). */
    private final Set<Integer> insideContainerItemIds = new HashSet<>();
    private final ItemTypeService itemTypeService;
    private final Provider<GameUiControl> gameUiControl;
    private final MainCockpitService cockpitService;
    private final ModalDialogManager modalDialogManager;
    private final Provider<UserUiService> userUiService;
    private final BabylonRendererService babylonRendererService;
    private PlayerBaseDto myBase;
    // Other players count as enemies, see PlanetConfig#isPvp
    private boolean pvp;
    private int resources;
    private int houseSpace;
    private int usedHouseSpace;
    private int itemCount;
    private boolean hasRadar;
    /** The ids of the own finished radars, comma separated in id order, see getRadarIds(). */
    private String radarIds = "";
    private NativeSyncBaseItemTickInfo[] nativeSyncBaseItemTickInfos = new NativeSyncBaseItemTickInfo[0];
    private SyncBaseItemSetPositionMonitor syncBaseItemSetPositionMonitor;
    private ViewField viewField;
    private Rectangle2D viewFieldAabb;
    private Runnable cockpitStateChangedCallback;

    @Inject
    public BaseItemUiService(BabylonRendererService babylonRendererService,
                             Provider<UserUiService> userUiService,
                             ModalDialogManager modalDialogManager,
                             MainCockpitService cockpitService,
                             Provider<GameUiControl> gameUiControl,
                             ItemTypeService itemTypeService) {
        this.babylonRendererService = babylonRendererService;
        this.userUiService = userUiService;
        this.modalDialogManager = modalDialogManager;
        this.cockpitService = cockpitService;
        this.gameUiControl = gameUiControl;
        this.itemTypeService = itemTypeService;
    }

    public void setCockpitStateChangedCallback(Runnable callback) {
        this.cockpitStateChangedCallback = callback;
    }

    public void clear() {
        bases.clear();
        syncItemStates.clear();
        myBase = null;
        resources = 0;
        houseSpace = 0;
        usedHouseSpace = 0;
        itemCount = 0;
        nativeSyncBaseItemTickInfos = new NativeSyncBaseItemTickInfo[0];
        babylonBaseItems.clear();
        outOfViewItemIds.clear();
        insideContainerItemIds.clear();
        syncBaseItemSetPositionMonitor = null;
    }

    public void updateSyncBaseItems(NativeSyncBaseItemTickInfo[] nativeSyncBaseItemTickInfos) {
        // May be easier if replaced with SyncItemState and SyncItemMonitor
        // Null means "no items", and storing it that way turns every later read into a trap - a
        // dozen loops in this class walk this field, and the rest of this method walks the
        // parameter. Normalising the parameter covers both; guarding only the field would have
        // left the loop three lines down unprotected.
        //
        // TeaVMClientGameEngineControl.castToNativeTickInfo no longer produces null, and this is
        // the guard that does not depend on which marshaller called.
        if (nativeSyncBaseItemTickInfos == null) {
            nativeSyncBaseItemTickInfos = new NativeSyncBaseItemTickInfo[0];
        }
        this.nativeSyncBaseItemTickInfos = nativeSyncBaseItemTickInfos;
        Collection<Integer> leftoversAliveBabylonBaseItems = new ArrayList<>(babylonBaseItems.keySet());
        Set<Integer> aliveItemIds = new HashSet<>();
        Set<Integer> containedItemIds = new HashSet<>();
        for (NativeSyncBaseItemTickInfo info : nativeSyncBaseItemTickInfos) {
            aliveItemIds.add(info.id);
            if (info.contained) {
                containedItemIds.add(info.id);
            }
        }
        int tmpItemCount = 0;
        int houseSpace = 0;
        int usedHouseSpace = 0;
        boolean radar = false;
        List<Integer> radarItemIds = new ArrayList<>();
        DecimalPosition viewFiledCenter = viewField != null ? viewField.calculateCenter() : null;
        if (syncBaseItemSetPositionMonitor != null) {
            syncBaseItemSetPositionMonitor.setInvisibleSyncBaseItemTickInfo(null, null, null);
        }
        long createSpentMillis = 0;
        boolean createdAny = false;
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            try {
                BaseItemType baseItemType = itemTypeService.getBaseItemType(nativeSyncBaseItemTickInfo.itemTypeId);
                Vertex position3d = NativeUtil.toSyncBaseItemPosition3d(nativeSyncBaseItemTickInfo);

                if (position3d == null) {
                    updateSyncItemMonitor(nativeSyncBaseItemTickInfo);
                    continue;
                }
                if(nativeSyncBaseItemTickInfo.spawning < 1.0) {
                    continue;
                }

                DecimalPosition position2d = position3d.toXY();
                boolean isBuildup = nativeSyncBaseItemTickInfo.buildup >= 1.0;
                boolean isHealthy = nativeSyncBaseItemTickInfo.health >= 1.0;

                if (isMyOwnProperty(nativeSyncBaseItemTickInfo)) {
                    tmpItemCount++;
                    usedHouseSpace += baseItemType.getConsumingHouseSpace();
                    if (isBuildup && baseItemType.getHouseType() != null) {
                        houseSpace += baseItemType.getHouseType().getSpace();
                    }
                    if (baseItemType.getSpecialType() != null && baseItemType.getSpecialType().isMiniTerrain() && isBuildup) {
                        radar = true;
                        radarItemIds.add(nativeSyncBaseItemTickInfo.id);
                    }
                }
                updateSyncItemMonitor(nativeSyncBaseItemTickInfo);
                if (nativeSyncBaseItemTickInfo.contained) {
                    continue;
                }
                if ((viewFieldAabb == null) || !viewFieldAabb.adjoinsCircleExclusive(position2d, baseItemType.getPhysicalAreaConfig().getRadius())) {
                    if (syncBaseItemSetPositionMonitor != null && isMyEnemy(nativeSyncBaseItemTickInfo)
                            && syncBaseItemSetPositionMonitor.isBaseAllowed(findBase(nativeSyncBaseItemTickInfo.baseId))) {
                        syncBaseItemSetPositionMonitor.setInvisibleSyncBaseItemTickInfo(position2d, baseItemType, viewFiledCenter);
                    }
                    insideContainerItemIds.remove(nativeSyncBaseItemTickInfo.id); // Unloaded unseen
                    continue;
                }
                // Alive
                BabylonBaseItem babylonBaseItem = babylonBaseItems.get(nativeSyncBaseItemTickInfo.id);
                if (babylonBaseItem == null) {
                    if (createdAny && createSpentMillis >= CREATE_BUDGET_MILLIS) {
                        // Built in a later tick - see CREATE_BUDGET_MILLIS. Not in babylonBaseItems,
                        // so it is not a leftover either: nothing is disposed for it.
                        continue;
                    }
                    long createStart = createClock.getAsLong();
                    createdAny = true;
                    String userName = null;
                    PlayerBaseDto baseDto = getBase(nativeSyncBaseItemTickInfo.baseId);
                    if (baseDto.getCharacter() == Character.HUMAN) {
                        userName = baseDto.getName();
                    }
                    babylonBaseItem = babylonRendererService.createSyncBaseItem(nativeSyncBaseItemTickInfo.id,
                            baseItemType,
                            nativeSyncBaseItemTickInfo.baseId,
                            diplomacy4SyncBaseItem(nativeSyncBaseItemTickInfo),
                            userName);
                    babylonBaseItems.put(nativeSyncBaseItemTickInfo.id, babylonBaseItem);
                    babylonBaseItem.setPosition(position3d);
                    babylonBaseItem.setAngle(nativeSyncBaseItemTickInfo.angle);
                    if (insideContainerItemIds.remove(nativeSyncBaseItemTickInfo.id)) {
                        babylonBaseItem.leaveContainer();
                    }
                    if (syncBaseItemSetPositionMonitor != null && isMyEnemy(nativeSyncBaseItemTickInfo)
                            && syncBaseItemSetPositionMonitor.isBaseAllowed(findBase(nativeSyncBaseItemTickInfo.baseId))) {
                        syncBaseItemSetPositionMonitor.addVisible(babylonBaseItem);
                    }
                    createSpentMillis += createClock.getAsLong() - createStart;
                }
                babylonBaseItem.setIdle(nativeSyncBaseItemTickInfo.idle);
                leftoversAliveBabylonBaseItems.remove(nativeSyncBaseItemTickInfo.id);

                if (babylonBaseItem.getPosition() != null) {
                    if (!babylonBaseItem.getPosition().toXY().equalsDelta(position2d, 0.000001)) {
                        babylonBaseItem.setPosition(position3d);
                    }
                } else {
                    babylonBaseItem.setPosition(position3d);
                }

                if (babylonBaseItem.getAngle() != nativeSyncBaseItemTickInfo.angle) {
                    babylonBaseItem.setAngle(nativeSyncBaseItemTickInfo.angle);
                }

                if (baseItemType.getWeaponType() != null && baseItemType.getWeaponType().getTurretAngleVelocity() != null) {
                    babylonBaseItem.setTurretAngle(nativeSyncBaseItemTickInfo.turretAngle);
                }

                // Demolition
                if (isBuildup && !isHealthy) {
                    if (!baseItemType.getPhysicalAreaConfig().fulfilledMovable() && baseItemType.getDemolitionStepEffects() != null) {
                        // effectVisualizationService.updateBuildingDemolitionEffect(nativeSyncBaseItemTickInfo, baseItemType);
                    }
                }

                babylonBaseItem.setHealth(nativeSyncBaseItemTickInfo.health);
                babylonBaseItem.setHarvestingPosition(toDecimalPosition(nativeSyncBaseItemTickInfo.harvestingResourcePosition));
                babylonBaseItem.setBuildingPosition(toDecimalPosition(nativeSyncBaseItemTickInfo.buildingPosition));
                babylonBaseItem.setBuildup(nativeSyncBaseItemTickInfo.buildup);
                babylonBaseItem.setConstructing(nativeSyncBaseItemTickInfo.constructing, nativeSyncBaseItemTickInfo.constructingBaseItemTypeId);
                babylonBaseItem.setFactoryRallyPoint(toDecimalPosition(nativeSyncBaseItemTickInfo.factoryRallyPoint));
            } catch (Throwable t) {
                logger.log(Level.WARNING, t.getMessage(), t);
            }
        }
        leftoversAliveBabylonBaseItems.forEach(id -> {
            BabylonBaseItem toRemove = babylonBaseItems.remove(id);
            if (syncBaseItemSetPositionMonitor != null) {
                syncBaseItemSetPositionMonitor.removeVisible(toRemove);
            }
            if (aliveItemIds.contains(id) && !containedItemIds.contains(id)) {
                toRemove.removeFromView();
                outOfViewItemIds.add(id);
            } else if (containedItemIds.contains(id)) {
                toRemove.enterContainer();
            } else {
                toRemove.dispose();
            }
        });
        insideContainerItemIds.retainAll(aliveItemIds);
        insideContainerItemIds.addAll(containedItemIds);
        outOfViewItemIds.removeIf(id -> {
            if (babylonBaseItems.containsKey(id)) {
                return true; // Back in view
            }
            if (!aliveItemIds.contains(id)) {
                babylonRendererService.disposeOutOfViewItem(id);
                return true; // Destroyed while out of view
            }
            return false;
        });
        if (syncBaseItemSetPositionMonitor != null) {
            syncBaseItemSetPositionMonitor.handleOutOfView(viewFiledCenter);
        }
        boolean updateNeeded = false;
        if (itemCount != tmpItemCount) {
            itemCount = tmpItemCount;
            updateNeeded = true;
        }
        if (this.usedHouseSpace != usedHouseSpace) {
            this.usedHouseSpace = usedHouseSpace;
            updateNeeded = true;
        }
        if (this.houseSpace != houseSpace) {
            this.houseSpace = houseSpace;
            updateNeeded = true;
        }
        if (updateNeeded) {
            updateItemCountOnSideCockpit();
            if (cockpitStateChangedCallback != null) {
                cockpitStateChangedCallback.run();
            }
        }
        radarItemIds.sort(null);
        StringBuilder ids = new StringBuilder();
        for (Integer id : radarItemIds) {
            if (ids.length() > 0) {
                ids.append(',');
            }
            ids.append(id);
        }
        if (hasRadar != radar || !radarIds.contentEquals(ids)) {
            hasRadar = radar;
            radarIds = ids.toString();
            gameUiControl.get().onRadarStateChanged(hasRadar);
        }
    }

    /** The own finished radars, ids comma separated ("" for none): an icon goes over them without power. */
    public String getRadarIds() {
        return radarIds;
    }

    public void onProjectileFired(int syncBaseItemId, int tagetSyncBaseItemId, DecimalPosition targetPosition) {
        long now = System.currentTimeMillis();
        long key = ((long) syncBaseItemId << 32) | (tagetSyncBaseItemId & 0xFFFFFFFFL);
        Long previous = recentProjectileFires.get(key);
        if (previous != null && (now - previous) < PROJECTILE_FIRED_DEDUPE_WINDOW_MS) {
            return;
        }
        recentProjectileFires.put(key, now);
        // Opportunistic eviction so the map doesn't grow unboundedly during long sessions.
        if (recentProjectileFires.size() > 256) {
            recentProjectileFires.entrySet().removeIf(e -> (now - e.getValue()) >= PROJECTILE_FIRED_DEDUPE_WINDOW_MS);
        }
        BabylonBaseItem babylonBaseItem = babylonBaseItems.get(syncBaseItemId);
        if (babylonBaseItem != null) {
            babylonBaseItem.onProjectileFired(tagetSyncBaseItemId, targetPosition);
        }
    }

    public void onSyncBaseItemsExplode(NativeSimpleSyncBaseItemTickInfo[] nativeSimpleSyncBaseItemTickInfos) {
        for (NativeSimpleSyncBaseItemTickInfo nativeSimpleSyncBaseItemTickInfo : nativeSimpleSyncBaseItemTickInfos) {
            try {
                if (!nativeSimpleSyncBaseItemTickInfo.contained) {
                    BabylonBaseItem babylonBaseItem = babylonBaseItems.get(nativeSimpleSyncBaseItemTickInfo.id);
                    if (babylonBaseItem != null) {
                        babylonBaseItem.onExplode();
                    }
                }
            } catch (Throwable t) {
                logger.log(Level.WARNING, "onExplode failed for item " + nativeSimpleSyncBaseItemTickInfo.id, t);
            }
        }
    }

    private void updateItemCountOnSideCockpit() {
        cockpitService.onItemCountChanged(itemCount, usedHouseSpace, getMyTotalHouseSpace());
    }

    @SuppressWarnings("unused") // Used in angular
    public PlayerBaseDto[] getBases() {
        List<PlayerBaseDto> basesList;
        synchronized (bases) {
            basesList = new ArrayList<>(bases.values());
        }
        return basesList.toArray(new PlayerBaseDto[0]);
    }

    public void addBase(PlayerBaseDto playerBase) {
        synchronized (bases) {
            if (bases.put(playerBase.getBaseId(), playerBase) != null) {
                logger.warning("Base already exists: " + playerBase);
            }
            if (playerBase.getUserId() != null && playerBase.getUserId().equals(userUiService.get().getUserContext().getUserId())) {
                myBase = playerBase;
                gameUiControl.get().onOwnBaseCreated();
            }
        }
    }

    public void removeBase(int baseId) {
        boolean wasMyBase = false;
        synchronized (bases) {
            if (bases.remove(baseId) == null) {
                logger.warning("BaseItemUiService.removeBase(): Base does not exist: " + baseId);
            }
            if (myBase != null && myBase.getBaseId() == baseId) {
                myBase = null;
                wasMyBase = true;
            }
        }
        if (wasMyBase && !gameUiControl.get().isLeavingPlanet()) {
            modalDialogManager.onShowBaseLost();
            gameUiControl.get().onBaseLost();
        }
    }

    public void updateBase(PlayerBaseDto playerBaseDto) {
        PlayerBaseDto old = bases.get(playerBaseDto.getBaseId());
        synchronized (bases) {
            bases.put(playerBaseDto.getBaseId(), playerBaseDto);
        }
        if (old != null && old.getName() == null && playerBaseDto.getName() != null) {
            babylonBaseItems.values().forEach(babylonBaseItem -> {
                if (babylonBaseItem.getBaseId() == playerBaseDto.getBaseId()) {
                    babylonBaseItem.updateUserName(playerBaseDto.getName());
                }
            });
        }
    }

    public PlayerBaseDto getBase(int baseId) {
        synchronized (bases) {
            PlayerBaseDto base = bases.get(baseId);
            if (base == null) {
                throw new IllegalArgumentException("No such base: " + baseId);
            }
            return base;
        }
    }

    private Integer botIdOfBase(int baseId) {
        PlayerBaseDto base = findBase(baseId);
        return base != null ? base.getBotId() : null;
    }

    private PlayerBaseDto findBase(int baseId) {
        try {
            return getBase(baseId);
        } catch (Exception e) {
            return null;
        }
    }

    public PlayerBaseDto getBase(SyncBaseItemSimpleDto syncBaseItem) {
        return getBase(syncBaseItem.getBaseId());
    }

    public boolean isMyOwnProperty(SyncBaseItemSimpleDto syncBaseItem) {
        return myBase != null && syncBaseItem.getBaseId() == myBase.getBaseId();
    }

    public boolean isMyOwnProperty(NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo) {
        return myBase != null && nativeSyncBaseItemTickInfo.baseId == myBase.getBaseId();
    }

    /**
     * Whether the item belongs to a player, the own or another one, and not to a bot. A base not
     * known yet counts as a player's: bot bases are there from the start, a new player's base is
     * the one that can arrive just after its first unit.
     */
    public boolean isPlayerProperty(NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo) {
        synchronized (bases) {
            PlayerBaseDto base = bases.get(nativeSyncBaseItemTickInfo.baseId);
            return base == null || base.getCharacter() != Character.BOT;
        }
    }

    public boolean isMyEnemy(SyncBaseItemSimpleDto syncBaseItem) {
        try {
            return isEnemyBase(getBase(syncBaseItem));
        } catch (Exception e) {
            // This may happen if own base gets lost and notified while items are still in syncItemStates variable
            // Occurs white BaseItemPlacer in GameUiControl restart base scenario after base is lost
            return true;
        }
    }

    public void setPvp(boolean pvp) {
        this.pvp = pvp;
    }

    private boolean isEnemyBase(PlayerBaseDto base) {
        if (base.getCharacter() == Character.BOT) {
            return true;
        }
        return pvp && base.getCharacter() == Character.HUMAN && (myBase == null || base.getBaseId() != myBase.getBaseId());
    }

    public boolean isMyEnemy(BabylonBaseItem babylonBaseItem) {
        return babylonBaseItem.isEnemy();
    }

    public boolean isMyEnemy(NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo) {
        try {
            return isEnemyBase(getBase(nativeSyncBaseItemTickInfo.baseId));
        } catch (Exception e) {
            // This may happen if own base gets lost and notified while items are still in syncItemStates variable
            // Occurs white BaseItemPlacer in GameUiControl restart base scenario after base is lost
            return true;
        }
    }

    public SyncBaseItemMonitor monitorSyncItem(int basItemId) {
        // Does not work here Arrays.stream(nativeSyncBaseItemTickInfos)
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (nativeSyncBaseItemTickInfo.id == basItemId) {
                return monitorSyncItem(nativeSyncBaseItemTickInfo);
            }
        }
        throw new IllegalArgumentException("No NativeSyncBaseItemTickInfo for basItemId: " + basItemId);
    }

    public SyncBaseItemMonitor monitorSyncItem(NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo) {
        double radius = itemTypeService.getBaseItemType(nativeSyncBaseItemTickInfo.itemTypeId).getPhysicalAreaConfig().getRadius();
        SyncBaseItemState syncBaseItemState = syncItemStates.computeIfAbsent(nativeSyncBaseItemTickInfo.id, k -> new SyncBaseItemState(nativeSyncBaseItemTickInfo, radius, this::releaseSyncItemMonitor));
        return (SyncBaseItemMonitor) syncBaseItemState.createSyncItemMonitor();
    }

    private void releaseSyncItemMonitor(SyncItemState syncItemState) {
        syncItemStates.remove(syncItemState.getSyncItemId());
    }

    private void updateSyncItemMonitor(NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo) {
        SyncItemState syncItemState = syncItemStates.get(nativeSyncBaseItemTickInfo.id);
        if (syncItemState == null) {
            return;
        }
        syncItemState.update(nativeSyncBaseItemTickInfo);
    }

    public SyncBaseItemSetPositionMonitor createSyncItemSetPositionMonitor(MarkerConfig markerConfig, Set<Integer> itemTypeFilter, Set<Integer> botIdFilter, boolean playersOnly) {
        if (syncBaseItemSetPositionMonitor != null) {
            throw new IllegalStateException("BaseItemUiService.createSyncItemSetPositionMonitor() syncBaseItemSetPositionMonitor != null");
        }
        syncBaseItemSetPositionMonitor = new SyncBaseItemSetPositionMonitor(babylonRendererService, markerConfig, itemTypeFilter, botIdFilter, playersOnly, () -> syncBaseItemSetPositionMonitor = null);
        babylonBaseItems.values().forEach(babylonBaseItem -> {
            if (isMyEnemy(babylonBaseItem)
                    && syncBaseItemSetPositionMonitor.isBaseAllowed(findBase(babylonBaseItem.getBaseId()))) {
                syncBaseItemSetPositionMonitor.addVisible(babylonBaseItem);
            }
        });
        return syncBaseItemSetPositionMonitor;
    }

    public int getResources() {
        return resources;
    }

    public int getUsedHouseSpace() {
        return usedHouseSpace;
    }

    public int getHouseSpace() {
        return houseSpace;
    }

    public void updateGameInfo(NativeTickInfo nativeTickInfo) {
        if (resources != nativeTickInfo.resources) {
            resources = nativeTickInfo.resources;
            cockpitService.updateResource(resources);
            if (cockpitStateChangedCallback != null) {
                cockpitStateChangedCallback.run();
            }
        }
    }

    public boolean isMyLevelLimitation4ItemTypeExceeded(BaseItemType toBeBuiltType, int itemCount2Add) {
        return getMyItemCount(toBeBuiltType.getId()) + itemCount2Add > gameUiControl.get().getMyLimitation4ItemType(toBeBuiltType.getId());
    }

    public boolean isMyHouseSpaceExceeded(BaseItemType toBeBuiltType, int itemCount2Add) {
        return usedHouseSpace + itemCount2Add * toBeBuiltType.getConsumingHouseSpace() > getMyTotalHouseSpace();
    }

    public int getMyTotalHouseSpace() {
        return houseSpace + gameUiControl.get().getPlanetConfig().getHouseSpace();
    }

    public int getMyItemCount(int baseItemTypeId) {
        int count = 0;
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (!isMyOwnProperty(nativeSyncBaseItemTickInfo)) {
                continue;
            }
            if (nativeSyncBaseItemTickInfo.itemTypeId == baseItemTypeId) {
                count++;
            }
        }
        return count;
    }

    /**
     * How many items the given base owns, counted from the tick infos the worker last delivered.
     * A slave receives every item of the planet and not only the ones in the view field, so this
     * is the whole base rather than the visible part of it.
     * <p>
     * Counts buildings as well as units, and includes items that are still spawning or sitting
     * inside a factory: the base management asks what a base consists of, not what could be
     * clicked right now.
     */
    @SuppressWarnings("unused") // Called by Angular for the base management table
    public int getBaseItemCount(int baseId) {
        int count = 0;
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (nativeSyncBaseItemTickInfo.baseId == baseId) {
                count++;
            }
        }
        return count;
    }

    @SuppressWarnings("unused") // Called by Angular for the selection-cycle cockpit shortcuts
    public NativeSyncBaseItemTickInfo[] getMyOwnSyncItemTickInfos() {
        List<NativeSyncBaseItemTickInfo> result = new ArrayList<>();
        for (NativeSyncBaseItemTickInfo info : nativeSyncBaseItemTickInfos) {
            // Only selectable units: a unit that is still spawning or contained in a factory/container
            // is never added to babylonBaseItems (see updateSyncBaseItems), so the cockpit navigation
            // cycle could neither render nor select it — the camera would jump but nothing would get
            // selected. Skip them here so badge count and cycle set match what is actually selectable.
            if (info.spawning < 1.0 || info.contained) {
                continue;
            }
            if (isMyOwnProperty(info)) {
                result.add(info);
            }
        }
        return result.toArray(new NativeSyncBaseItemTickInfo[0]);
    }

    /**
     * The player's own items and the enemies a quest is about, for the quest tips - over the whole
     * planet, not only the view field.
     * <p>
     * Own items are those that can be selected: still spawning or sitting inside a container, an
     * item has no instance and cannot be clicked, the same rule as {@link #getMyOwnSyncItemTickInfos()}.
     *
     * @param enemyItemTypeId enemies of this type; 0 for every enemy, a negative value for none
     */
    public TipItemState[] getTipItemStates(int enemyItemTypeId) {
        List<TipItemState> result = new ArrayList<>();
        for (NativeSyncBaseItemTickInfo info : nativeSyncBaseItemTickInfos) {
            if (info.contained) {
                continue;
            }
            boolean own = isMyOwnProperty(info);
            if (own) {
                if (info.spawning < 1.0) {
                    continue;
                }
            } else if (enemyItemTypeId < 0
                    || (enemyItemTypeId > 0 && info.itemTypeId != enemyItemTypeId)
                    || !isMyEnemy(info)) {
                continue;
            }
            TipItemState state = new TipItemState();
            state.id = info.id;
            state.itemTypeId = info.itemTypeId;
            state.own = own;
            if (!own) {
                Integer botId = botIdOfBase(info.baseId);
                state.botId = botId != null ? botId : 0;
            }
            state.x = info.x;
            state.y = info.y;
            state.idle = info.idle;
            state.buildup = info.buildup;
            state.factoryBuildQueue = info.factoryBuildQueue != null ? info.factoryBuildQueue : new int[0];
            state.constructingTypeId = info.constructingBaseItemTypeId;
            // -1 is the factory's warmup sentinel, set where SyncBaseItem fills the tick info
            state.constructing = Math.max(0, info.constructing);
            state.cargo = info.containingItemTypeIds != null ? info.containingItemTypeIds : new int[0];
            if (info.harvestingResourcePosition != null) {
                state.harvesting = true;
                state.harvestX = info.harvestingResourcePosition.x;
                state.harvestY = info.harvestingResourcePosition.y;
            }
            result.add(state);
        }
        return result.toArray(new TipItemState[0]);
    }

    private NativeSyncBaseItemTickInfo findMyEnemyItemWithPlace(PlaceConfig placeConfig) {
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (nativeSyncBaseItemTickInfo.contained) {
                continue;
            }
            if (!isMyEnemy(nativeSyncBaseItemTickInfo)) {
                continue;
            }
            BaseItemType baseItemType = itemTypeService.getBaseItemType(nativeSyncBaseItemTickInfo.itemTypeId);
            if (placeConfig.checkInside(NativeUtil.toSyncBaseItemPosition2d(nativeSyncBaseItemTickInfo), baseItemType.getPhysicalAreaConfig().getRadius())) {
                return nativeSyncBaseItemTickInfo;
            }
        }
        return null;
    }


    public boolean hasEnemyForSpawn(DecimalPosition position, double enemyFreeRadius) {
        return findMyEnemyItemWithPlace(new PlaceConfig().position(position).radius(enemyFreeRadius)) != null;
    }

    /**
     * Whether an item of another base - another player's or a bot's, a friend's too - stands within
     * this distance of the position (its edge, not its centre). For where the build placer opens,
     * see BaseItemPlacer#findOpenPosition: the placer itself only keeps away from enemies, and other
     * players are not enemies, so a factory could open in the middle of someone else's base.
     */
    public boolean hasForeignItemInRange(DecimalPosition position, double radius) {
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (nativeSyncBaseItemTickInfo.contained || isMyOwnProperty(nativeSyncBaseItemTickInfo)) {
                continue;
            }
            double itemRadius = itemTypeService.getBaseItemType(nativeSyncBaseItemTickInfo.itemTypeId).getPhysicalAreaConfig().getRadius();
            if (position.getDistance(nativeSyncBaseItemTickInfo.x, nativeSyncBaseItemTickInfo.y) < radius + itemRadius) {
                return true;
            }
        }
        return false;
    }

    /**
     * Clear ground from the position to the edge of the nearest item of another base (see
     * hasForeignItemInRange for which items count); Double.MAX_VALUE when there is none. Negative
     * when the position lies inside such an item.
     */
    public double foreignItemGap(DecimalPosition position) {
        double gap = Double.MAX_VALUE;
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (nativeSyncBaseItemTickInfo.contained || isMyOwnProperty(nativeSyncBaseItemTickInfo)) {
                continue;
            }
            double itemRadius = itemTypeService.getBaseItemType(nativeSyncBaseItemTickInfo.itemTypeId).getPhysicalAreaConfig().getRadius();
            gap = Math.min(gap, position.getDistance(nativeSyncBaseItemTickInfo.x, nativeSyncBaseItemTickInfo.y) - itemRadius);
        }
        return gap;
    }

    /**
     * The nearest building (not a unit) of another base to the position, or null - the quest tips
     * keep a landing away from other players' bases with it (quest 486: everybody from the same part
     * of the noob island landed on the same piece of coast, and the next factory opened beside the
     * base already standing there - playtest 2026-12-23, Comet-46).
     */
    public DecimalPosition getNearestForeignBuildingPosition(double x, double y) {
        DecimalPosition best = null;
        double bestDistance = Double.MAX_VALUE;
        for (NativeSyncBaseItemTickInfo info : nativeSyncBaseItemTickInfos) {
            if (info.contained || isMyOwnProperty(info)) {
                continue;
            }
            BaseItemType baseItemType = itemTypeService.getBaseItemType(info.itemTypeId);
            if (baseItemType == null || baseItemType.getPhysicalAreaConfig() == null
                    || baseItemType.getPhysicalAreaConfig().fulfilledMovable()) {
                continue;
            }
            double distance = Math.hypot(info.x - x, info.y - y);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = new DecimalPosition(info.x, info.y);
            }
        }
        return best;
    }

    /**
     * The player's own finished building inside the region nearest to `from`, or null - where the
     * next building of a build quest goes, so that the player's base stands together. Phase 2 (395
     * factory, 396 radar and power plant) counts the whole Bridgehead, and the placer searched
     * around the middle of the picture wherever the camera was (phone playtest 2026-12-13, Hawk-36).
     * The same choice as the build tip's camera anchor (tip-guide.ts buildingAnchor).
     */
    public DecimalPosition findNearestOwnBuilding(PlaceConfig region, DecimalPosition from) {
        DecimalPosition best = null;
        double bestDistance = Double.MAX_VALUE;
        for (NativeSyncBaseItemTickInfo info : nativeSyncBaseItemTickInfos) {
            if (info.contained || info.buildup < 1.0 || !isMyOwnProperty(info)) {
                continue;
            }
            BaseItemType baseItemType = itemTypeService.getBaseItemType(info.itemTypeId);
            if (baseItemType == null || baseItemType.getPhysicalAreaConfig() == null
                    || baseItemType.getPhysicalAreaConfig().fulfilledMovable()) {
                continue;
            }
            DecimalPosition position = new DecimalPosition(info.x, info.y);
            if (region != null && !region.checkInside(position)) {
                continue;
            }
            double distance = position.getDistance(from);
            if (distance < bestDistance) {
                best = position;
                bestDistance = distance;
            }
        }
        return best;
    }

    public boolean hasItemsInRangeInViewField(Collection<DecimalPosition> positions, double radius) {
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (nativeSyncBaseItemTickInfo.contained) {
                continue;
            }
            double itemRadius = itemTypeService.getBaseItemType(nativeSyncBaseItemTickInfo.itemTypeId).getPhysicalAreaConfig().getRadius();
            for (DecimalPosition position : positions) {
                if (position.getDistance(nativeSyncBaseItemTickInfo.x, nativeSyncBaseItemTickInfo.y) < radius + itemRadius) {
                    return true;
                }
            }
        }
        return false;
    }

    public SyncBaseItemSimpleDto getItem4Id(int baseItemId) {
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (nativeSyncBaseItemTickInfo.id == baseItemId) {
                return SyncBaseItemSimpleDto.from(nativeSyncBaseItemTickInfo);
            }
        }
        throw new IllegalArgumentException("No NativeSyncBaseItemTickInfo for " + baseItemId);
    }

    public Collection<SyncBaseItemSimpleDto> findItemsInRect(Rectangle2D rectangle) {
        Collection<SyncBaseItemSimpleDto> result = new ArrayList<>();
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (nativeSyncBaseItemTickInfo.contained) {
                continue;
            }
            BaseItemType baseItemType = itemTypeService.getBaseItemType(nativeSyncBaseItemTickInfo.itemTypeId);
            if (rectangle.adjoinsCircleExclusive(NativeUtil.toSyncBaseItemPosition2d(nativeSyncBaseItemTickInfo), baseItemType.getPhysicalAreaConfig().getRadius())) {
                result.add(SyncBaseItemSimpleDto.from(nativeSyncBaseItemTickInfo));
            }
        }
        return result;
    }

    public Collection<SyncBaseItemSimpleDto> findMyItems() {
        Collection<SyncBaseItemSimpleDto> result = new ArrayList<>();
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (nativeSyncBaseItemTickInfo.contained) {
                continue;
            }
            if (isMyOwnProperty(nativeSyncBaseItemTickInfo)) {
                result.add(SyncBaseItemSimpleDto.from(nativeSyncBaseItemTickInfo));
            }
        }
        return result;
    }

    @SuppressWarnings("unused") // Called by Angular
    public NativeSyncBaseItemTickInfo[] getVisibleNativeSyncBaseItemTickInfos(DecimalPosition bottomLeft, DecimalPosition topRight) {
        List<NativeSyncBaseItemTickInfo> visibleNativeSyncBaseItemTickInfos = new ArrayList<>();
        Rectangle2D rectangle2D = new Rectangle2D(bottomLeft, topRight);
        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (nativeSyncBaseItemTickInfo.contained) {
                continue;
            }
            DecimalPosition position = NativeUtil.toSyncBaseItemPosition2d(nativeSyncBaseItemTickInfo);
            if (position == null || !rectangle2D.contains(position)) {
                continue;
            }
            visibleNativeSyncBaseItemTickInfos.add(nativeSyncBaseItemTickInfo);
        }

        return visibleNativeSyncBaseItemTickInfos.toArray(new NativeSyncBaseItemTickInfo[0]);
    }

    public boolean hasRadar() {
        return hasRadar;
    }

    @SuppressWarnings("unused") // Called by Angular
    public Diplomacy diplomacy4SyncBaseItem(NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo) {
        if (isMyOwnProperty(nativeSyncBaseItemTickInfo)) {
            return Diplomacy.OWN;
        } else if (isMyEnemy(nativeSyncBaseItemTickInfo)) {
            return Diplomacy.ENEMY;
        } else {
            return Diplomacy.FRIEND;
        }
    }

    public void onViewChanged(ViewField viewField, Rectangle2D viewFieldAabb) {
        this.viewField = viewField;
        this.viewFieldAabb = viewFieldAabb;
    }

    /** The middle of the ground on screen, or null before the first view. */
    public DecimalPosition getViewFieldCenter() {
        try {
            return viewField != null ? viewField.calculateCenter() : null;
        } catch (IllegalStateException e) {
            return null; // a corner of the view has no ground under it
        }
    }

    /**
     * Returns the position of the nearest enemy to the given position.
     * This searches ALL enemies, not just visible ones.
     * Called from Angular/TypeScript.
     *
     * @param enemyItemTypeId filter by item type (only used if enemyItemTypeIdUsed is true)
     * @param enemyItemTypeIdUsed if true, filter by enemyItemTypeId; if false, any enemy
     */
    @SuppressWarnings("unused") // Called by Angular
    public Vertex getNearestEnemyPosition(double fromX, double fromY, int enemyItemTypeId, boolean enemyItemTypeIdUsed) {
        DecimalPosition from = new DecimalPosition(fromX, fromY);
        NativeSyncBaseItemTickInfo nearest = null;
        double minDistance = Double.MAX_VALUE;

        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (!isMyEnemy(nativeSyncBaseItemTickInfo)) {
                continue;
            }
            if (enemyItemTypeIdUsed && nativeSyncBaseItemTickInfo.itemTypeId != enemyItemTypeId) {
                continue;
            }
            DecimalPosition enemyPosition = new DecimalPosition(nativeSyncBaseItemTickInfo.x, nativeSyncBaseItemTickInfo.y);
            double distance = enemyPosition.getDistance(from);
            if (distance < minDistance) {
                minDistance = distance;
                nearest = nativeSyncBaseItemTickInfo;
            }
        }

        return nearest != null ? new Vertex(nearest.x, nearest.y, 0) : null;
    }

    public int getNearestEnemyId(double fromX, double fromY, int enemyItemTypeId) {
        DecimalPosition from = new DecimalPosition(fromX, fromY);
        NativeSyncBaseItemTickInfo nearest = null;
        double minDistance = Double.MAX_VALUE;

        for (NativeSyncBaseItemTickInfo nativeSyncBaseItemTickInfo : nativeSyncBaseItemTickInfos) {
            if (!isMyEnemy(nativeSyncBaseItemTickInfo)) {
                continue;
            }
            if (nativeSyncBaseItemTickInfo.itemTypeId != enemyItemTypeId) {
                continue;
            }
            DecimalPosition enemyPosition = new DecimalPosition(nativeSyncBaseItemTickInfo.x, nativeSyncBaseItemTickInfo.y);
            double distance = enemyPosition.getDistance(from);
            if (distance < minDistance) {
                minDistance = distance;
                nearest = nativeSyncBaseItemTickInfo;
            }
        }

        return nearest != null ? nearest.id : -1;
    }
}
