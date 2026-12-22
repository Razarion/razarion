package com.btxtech.shared.gameengine.planet.model;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.command.UnloadContainerCommand;
import com.btxtech.shared.gameengine.datatypes.exception.ItemDoesNotExistException;
import com.btxtech.shared.gameengine.datatypes.exception.WrongOperationSurfaceException;
import com.btxtech.shared.gameengine.datatypes.itemtype.ItemContainerType;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBaseItemInfo;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.GameLogicService;
import com.btxtech.shared.gameengine.planet.SyncItemContainerServiceImpl;
import com.btxtech.shared.gameengine.planet.SyncService;
import com.btxtech.shared.gameengine.planet.terrain.TerrainService;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.utils.MathHelper;

import jakarta.inject.Inject;
import java.util.ArrayList;
import java.util.logging.Logger;
import java.util.List;
import java.util.stream.Collectors;

/**
 * User: Razarion contributors
 * Date: 01.05.2010
 * Time: 11:38:49
 */

public class SyncItemContainer extends SyncBaseAbility {
    public static final TerrainType DEFAULT_UNLOAD_TERRAIN_TYPE = TerrainType.LAND;
    // Space left between two unloaded units, in m.
    private static final double UNLOAD_GAP = 0.5;
    // Rings around the clicked spot tried before giving up on a free one.
    private static final int UNLOAD_MAX_RINGS = 4;
    // How far beyond the unit's own radius other items are looked for, items are filed by their centre:
    // well above the largest item radius (Refinery 3.45 m).
    private static final double UNLOAD_SCAN = 5;
    private static final Logger logger = Logger.getLogger(SyncItemContainer.class.getName());
    private final SyncItemContainerServiceImpl syncItemContainerService;
    private final TerrainService terrainService;
    private final GameLogicService gameLogicService;
    private final BaseItemService baseItemService;
    private final SyncService syncService;
    private ItemContainerType itemContainerType;
    private List<SyncBaseItem> containedItems = new ArrayList<>();
    private DecimalPosition unloadPos;
    private double maxContainingRadius;

    @Inject
    public SyncItemContainer(SyncService syncService,
                             BaseItemService baseItemService,
                             GameLogicService gameLogicService,
                             TerrainService terrainService,
                             SyncItemContainerServiceImpl syncItemContainerService) {
        this.syncService = syncService;
        this.baseItemService = baseItemService;
        this.gameLogicService = gameLogicService;
        this.terrainService = terrainService;
        this.syncItemContainerService = syncItemContainerService;
    }

    public void init(ItemContainerType itemContainerType, SyncBaseItem syncBaseItem) {
        super.init(syncBaseItem);
        this.itemContainerType = itemContainerType;
    }

    @Override
    public void synchronize(SyncBaseItemInfo syncBaseItemInfo) throws ItemDoesNotExistException {
        unloadPos = syncBaseItemInfo.getUnloadPos();
        if (syncBaseItemInfo.getContainedItems() != null && !syncBaseItemInfo.getContainedItems().isEmpty()) {
            containedItems = syncBaseItemInfo.getContainedItems().stream().map(containedId -> syncItemContainerService.getSyncBaseItemSave(containedId)).collect(Collectors.toList());
        } else {
            containedItems = new ArrayList<>();
        }
        setupMaxContainingRadius();
    }

    @Override
    public void fillSyncItemInfo(SyncBaseItemInfo syncBaseItemInfo) {
        syncBaseItemInfo.setUnloadPos(unloadPos);
        if (!containedItems.isEmpty()) {
            syncBaseItemInfo.setContainedItems(containedItems.stream().map(SyncItem::getId).collect(Collectors.toList()));
        }
    }

    /**
     * @return false if the container is full and turned the unit away (or this is not the MASTER)
     */
    public boolean load(SyncBaseItem syncBaseItem) {
        if (baseItemService.getGameEngineMode() != GameEngineMode.MASTER) {
            return false;
        }

        checkAbleToContainThrow(syncBaseItem);
        if (containedItems.size() >= itemContainerType.getMaxCount()) {
            return false;
        }
        containedItems.add(syncBaseItem);
        setupMaxContainingRadius();
        syncBaseItem.setContained(getSyncBaseItem());
        syncService.notifySendSyncBaseItem(getSyncBaseItem());
        syncService.notifySendSyncBaseItem(syncBaseItem);
        gameLogicService.onSyncItemLoaded(getSyncBaseItem(), syncBaseItem);
        return true;
    }

    public void executeCommand(UnloadContainerCommand unloadContainerCommand) throws WrongOperationSurfaceException {
        if (containedItems.isEmpty()) {
            throw new IllegalStateException("No items in item container: " + getSyncBaseItem());
        }
        unloadPos = unloadContainerCommand.getUnloadPos();
        log("unload ordered");
    }

    public boolean tick() throws ItemDoesNotExistException {
        unload();
        stop();
        return false;
    }

    private void unload() throws ItemDoesNotExistException {
        if (baseItemService.getGameEngineMode() != GameEngineMode.MASTER) {
            return;
        }
        int before = containedItems.size();
        List<SyncBaseItem> placed = new ArrayList<>();
        List<DecimalPosition> placedAt = new ArrayList<>();
        containedItems.removeIf(contained -> {
            if (allowedUnload()) {
                DecimalPosition spot = findUnloadSpot(contained.getAbstractSyncPhysical().getRadius(), placed, placedAt);
                placed.add(contained);
                placedAt.add(spot);
                contained.clearContained(spot);
                syncService.notifySendSyncBaseItem(contained);
                gameLogicService.onSyncItemUnloaded(contained);
                return true;
            }
            return false;
        });
        // tick() calls stop() right after this, so the order is over either way: an unload that was
        // not allowed is dropped without a word, and the player is left holding a full transporter
        // and no reason. Until that is fixed, it is at least on the record.
        log(containedItems.size() < before ? "unloaded " + (before - containedItems.size()) : "unload REFUSED");
        setupMaxContainingRadius();
        syncService.notifySendSyncBaseItem(getSyncBaseItem());
        gameLogicService.onSyncItemContainerUnloaded(getSyncBaseItem());
    }

    /**
     * Where one unit of the load goes down. All of them used to land on the very spot the player
     * clicked, one on top of the other, and stayed there: units sharing a centre have no direction
     * to push each other apart in, so the group stood as one model until it was ordered away.
     * <p>
     * The first unit takes the clicked spot, the others rings around it, each ring one unit wide
     * plus a gap. A spot must be land the unit fits on, reachable in a straight line from the
     * clicked spot (no unit across a cliff or a creek it could not drive), and clear of the units
     * already set down and of every other item - the transporter itself excepted, its hull may
     * reach over the shore. Nothing free within a few rings: the first spot the terrain allows,
     * and in the end the clicked spot, as before. Master only, the slaves get the positions synced.
     */
    private DecimalPosition findUnloadSpot(double radius, List<SyncBaseItem> placed, List<DecimalPosition> placedAt) {
        DecimalPosition terrainOnly = null;
        double step = 2.0 * Math.max(radius, maxContainingRadius) + UNLOAD_GAP;
        for (int ring = 0; ring <= UNLOAD_MAX_RINGS; ring++) {
            double distance = ring * step;
            int count = ring == 0 ? 1 : Math.max(6, (int) Math.floor(MathHelper.ONE_RADIANT * distance / step));
            for (int i = 0; i < count; i++) {
                DecimalPosition candidate = ring == 0
                        ? unloadPos
                        : unloadPos.getPointWithDistance(MathHelper.ONE_RADIANT * i / count, distance);
                if (!terrainService.getTerrainAnalyzer().isTerrainTypeAllowed(DEFAULT_UNLOAD_TERRAIN_TYPE, candidate, radius)) {
                    continue;
                }
                if (ring > 0 && !terrainService.getTerrainAnalyzer().isInSight(unloadPos, radius, candidate, DEFAULT_UNLOAD_TERRAIN_TYPE)) {
                    continue;
                }
                if (isClearForUnload(candidate, radius, placed, placedAt)) {
                    return candidate;
                }
                if (terrainOnly == null) {
                    terrainOnly = candidate;
                }
            }
        }
        return terrainOnly != null ? terrainOnly : unloadPos;
    }

    private boolean isClearForUnload(DecimalPosition candidate, double radius, List<SyncBaseItem> placed, List<DecimalPosition> placedAt) {
        for (int i = 0; i < placed.size(); i++) {
            if (placedAt.get(i).getDistance(candidate) < placed.get(i).getAbstractSyncPhysical().getRadius() + radius + UNLOAD_GAP) {
                return false;
            }
        }
        boolean[] clear = {true};
        syncItemContainerService.iterateCellQuadItem(candidate, 2.0 * (radius + UNLOAD_SCAN), other -> {
            if (!clear[0] || other == getSyncBaseItem() || placed.contains(other)) {
                return;
            }
            AbstractSyncPhysical physical = other.getAbstractSyncPhysical();
            if (physical.hasPosition() && physical.overlap(candidate, radius)) {
                clear[0] = false;
            }
        });
        return clear[0];
    }

    public void stop() {
        unloadPos = null;
    }

    public boolean isActive() {
        return unloadPos != null;
    }

    public double getRange() {
        return itemContainerType.getRange();
    }

    public double getMaxContainingRadius() {
        return maxContainingRadius;
    }

    public List<SyncBaseItem> getContainedItems() {
        return containedItems;
    }

    private void checkAbleToContainThrow(SyncBaseItem syncBaseItem) {
        if (getSyncBaseItem().equals(syncBaseItem)) {
            throw new IllegalArgumentException("Can not contain oneself: " + this);
        }

        if (syncBaseItem.getAbstractSyncPhysical().getTerrainType() != DEFAULT_UNLOAD_TERRAIN_TYPE) {
            throw new IllegalArgumentException("Container " + getSyncBaseItem() + " does only allow '" + DEFAULT_UNLOAD_TERRAIN_TYPE + "'. Given type:" + syncBaseItem.getAbstractSyncPhysical().getTerrainType());
        }

        if (!itemContainerType.isAbleToContain(syncBaseItem.getBaseItemType().getId())) {
            throw new IllegalArgumentException("Container " + getSyncBaseItem() + " is not able to contain: " + syncBaseItem);
        }
    }

    /**
     * One line per step of unloading - the other half of the container trail, see
     * {@link SyncBaseItem#logContainer}. Both conditions of {@link #allowedUnload()} are printed
     * apart, because they fail for opposite reasons: out of range means the player picked a spot
     * the ship cannot reach over, wrong terrain means they picked water or a slope.
     */
    private void log(String what) {
        if (baseItemService.getGameEngineMode() != GameEngineMode.MASTER) {
            return;
        }
        boolean inRange = false;
        boolean terrainOk = false;
        if (unloadPos != null) {
            try {
                inRange = getAbstractSyncPhysical().isInRange(getRange(), unloadPos);
                terrainOk = terrainService.getTerrainAnalyzer()
                        .isTerrainTypeAllowed(DEFAULT_UNLOAD_TERRAIN_TYPE, unloadPos, maxContainingRadius);
            } catch (Throwable t) {
                // Reporting must never be the thing that breaks the tick.
            }
        }
        logger.warning("[Container] " + what
                + " container=" + getSyncBaseItem().getId()
                + " containerType=" + getSyncBaseItem().getBaseItemType().getInternalName()
                + " contained=" + containedItems.size()
                + " containerPos=" + getAbstractSyncPhysical().getPosition()
                + " unloadPos=" + unloadPos
                + " range=" + getRange()
                + " inRange=" + inRange
                + " terrainOk=" + terrainOk);
    }

    private boolean allowedUnload() throws ItemDoesNotExistException {
        return getAbstractSyncPhysical().isInRange(getRange(), unloadPos) && terrainService.getTerrainAnalyzer().isTerrainTypeAllowed(DEFAULT_UNLOAD_TERRAIN_TYPE, unloadPos, maxContainingRadius);
    }

    private void setupMaxContainingRadius() {
        if (containedItems != null && !containedItems.isEmpty()) {
            maxContainingRadius = containedItems.stream().map(contained -> contained.getAbstractSyncPhysical().getRadius()).max(Double::compare).orElse(0.0);
        } else {
            maxContainingRadius = 0;
        }
    }
}
