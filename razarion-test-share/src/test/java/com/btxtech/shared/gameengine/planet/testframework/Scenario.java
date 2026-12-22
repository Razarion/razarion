package com.btxtech.shared.gameengine.planet.testframework;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncPhysicalMovable;
import com.btxtech.shared.gameengine.planet.pathing.PathingService;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * The units of a move scenario and where each is meant to go - see {@link ScenarioBaseTest}.
 * <p>
 * Until 2026-12-22 a scenario was compared, tick by tick, with a recorded run in a JSON file. Every
 * change to pathing changed the recording, the files were not renewed, and of 35 scenarios not one
 * was green; the files only said "different", never "wrong". Now a scenario states what must hold.
 * <p>
 * Created by Beat on 12.04.2018.
 */
public class Scenario {
    private PlayerBaseFull playerBase1;
    private ItemTypeService itemTypeService;
    private BaseItemService baseItemService;
    private PathingService pathingService;
    private final List<SyncBaseItem> createdSyncBaseItems = new ArrayList<>();
    private final List<Goal> goals = new ArrayList<>();

    /** A unit and where it has to end up. */
    public record Goal(SyncBaseItem syncBaseItem, DecimalPosition destination) {
        /**
         * @param groupSize how many were sent to the same point: they stand around it, ring after ring
         */
        double tolerance(int groupSize) {
            double radius = syncBaseItem.getAbstractSyncPhysical().getRadius();
            return radius * (2.5 * Math.sqrt(groupSize) + 1) + 0.5;
        }
    }

    final public void setup(PlayerBaseFull playerBase1, ItemTypeService itemTypeService, BaseItemService baseItemService, PathingService pathingService) {
        this.playerBase1 = playerBase1;
        this.itemTypeService = itemTypeService;
        this.baseItemService = baseItemService;
        this.pathingService = pathingService;
    }

    // Override in subclasses
    protected void createSyncItems() {

    }

    public List<Goal> getGoals() {
        return goals;
    }

    public List<SyncBaseItem> getCreatedSyncBaseItems() {
        return createdSyncBaseItems;
    }

    /** Straight to the destination, no A*. */
    final protected SyncBaseItem createSyncBaseItemSimplePath(int baseItemTypeId, DecimalPosition position, DecimalPosition destination) {
        SyncBaseItem syncBaseItem = spawn(baseItemTypeId, position);
        if (syncBaseItem.getAbstractSyncPhysical().canMove() && destination != null) {
            SimplePath path = new SimplePath();
            path.setWayPositions(Collections.singletonList(destination));
            ((SyncPhysicalMovable) syncBaseItem.getAbstractSyncPhysical()).setPath(path);
            goals.add(new Goal(syncBaseItem, destination));
        }
        return syncBaseItem;
    }

    final protected SyncBaseItem createSyncBaseItem(int baseItemTypeId, DecimalPosition position, DecimalPosition destination) {
        SyncBaseItem syncBaseItem = spawn(baseItemTypeId, position);
        if (syncBaseItem.getAbstractSyncPhysical().canMove() && destination != null) {
            SimplePath path = pathingService.setupPathToDestination(syncBaseItem, destination);
            ((SyncPhysicalMovable) syncBaseItem.getAbstractSyncPhysical()).setPath(path);
            goals.add(new Goal(syncBaseItem, destination));
        }
        return syncBaseItem;
    }

    /** edgeCount x edgeCount units 4 m apart around start, all to the same destination. */
    final protected void createSyncBaseItemGroup(int baseItemTypeId, int edgeCount, DecimalPosition start, DecimalPosition destination) {
        for (int x = -edgeCount / 2; x < Math.round(edgeCount / 2.0); x++) {
            for (int y = -edgeCount / 2; y < Math.round(edgeCount / 2.0); y++) {
                createSyncBaseItem(baseItemTypeId, new DecimalPosition(4 * x + start.getX(), 4 * y + start.getY()), destination);
            }
        }
    }

    private SyncBaseItem spawn(int baseItemTypeId, DecimalPosition position) {
        try {
            SyncBaseItem syncBaseItem = baseItemService.spawnSyncBaseItem(itemTypeService.getBaseItemType(baseItemTypeId), position, 0, playerBase1, true);
            createdSyncBaseItems.add(syncBaseItem);
            return syncBaseItem;
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
