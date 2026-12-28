package com.btxtech.shared.gameengine.planet.model;

import com.btxtech.shared.gameengine.datatypes.command.HarvestCommand;
import com.btxtech.shared.gameengine.datatypes.exception.TargetHasNoPositionException;
import com.btxtech.shared.gameengine.datatypes.itemtype.HarvesterType;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBaseItemInfo;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.GameLogicService;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.ResourceService;
import com.btxtech.shared.gameengine.planet.SyncItemContainerServiceImpl;

import jakarta.inject.Inject;

/**
 * User: Razarion contributors
 * Date: 22.11.2009
 * Time: 13:30:50
 */

public class SyncHarvester extends SyncBaseAbility {

    private final GameLogicService gameLogicService;

    private final ResourceService resourceService;

    private final BaseItemService baseItemService;
    private final SyncItemContainerServiceImpl syncItemContainerService;
    private HarvesterType harvesterType;
    private SyncResourceItem resource;
    private boolean harvesting;

    @Inject
    public SyncHarvester(BaseItemService baseItemService, ResourceService resourceService, GameLogicService gameLogicService,
                         SyncItemContainerServiceImpl syncItemContainerService) {
        this.baseItemService = baseItemService;
        this.syncItemContainerService = syncItemContainerService;
        this.resourceService = resourceService;
        this.gameLogicService = gameLogicService;
    }

    public void init(HarvesterType harvesterType, SyncBaseItem syncBaseItem) {
        super.init(syncBaseItem);
        this.harvesterType = harvesterType;
    }

    public boolean isActive() {
        return resource != null;
    }

    public boolean isHarvesting() {
        return harvesting;
    }

    public boolean tick() {
        if (!resource.isAlive()) {
            stop();
            return false;
        }
        if (!isInRange(resource)) {
            harvesting = false;
            if (getSyncPhysicalMovable().isDestinationUnreachable()) {
                // The movement layer gave up: the resource cannot be reached (see
                // SyncPhysicalMovable.trackApproachAndGiveUp). Ending the harvest job is the honest
                // outcome - the alternative is circling the field forever.
                //
                // Only this case. "No destination" on its own also happens when the harvester
                // arrived, cleared the path itself and then drifted out of range, and ending the
                // job for that would abandon work that is about to succeed.
                stop();
                return false;
            }
            if (!getSyncPhysicalMovable().hasDestination()) {
                throw new IllegalStateException("Harvester out of range from Resource and SyncPhysicalMovable does not have a position");
            }
            return true;
        }
        if (getSyncPhysicalMovable().hasDestination()) {
            if (findBuildingAround() != null) {
                // Still in the factory it was made in: out first, then harvest (see CommandService.harvest)
                harvesting = false;
                return true;
            }
            getSyncPhysicalMovable().stop();
        }

        if (getAbstractSyncPhysical().canMove()) {
            double angle = getSyncBaseItem().getSyncPhysicalMovable().getPosition().getAngle(resource.getAbstractSyncPhysical().getPosition());
            if (getSyncBaseItem().getSyncPhysicalMovable().turnTo(angle)) {
                return true;
            }
        }

        harvesting = true;

        double harvestedResources = resource.harvest(PlanetService.TICK_FACTOR * harvesterType.getProgress());
        getSyncBaseItem().getBase().addResource(harvestedResources);
        gameLogicService.onResourcesHarvested(getSyncBaseItem(), harvestedResources, resource);
        return true;
    }

    public void stop() {
        harvesting = false;
        resource = null;
    }

    @Override
    public void synchronize(SyncBaseItemInfo syncBaseItemInfo) {
        if (syncBaseItemInfo.getTarget() != null) {
            resource = resourceService.getSyncResourceItem(syncBaseItemInfo.getTarget());
        } else {
            resource = null;
            harvesting = false;
        }
    }

    @Override
    public void fillSyncItemInfo(SyncBaseItemInfo syncBaseItemInfo) {
        if (resource != null) {
            syncBaseItemInfo.setTarget(resource.getId());
        }
    }

    public void executeCommand(HarvestCommand harvestCommand) {
        resource = resourceService.getSyncResourceItem(harvestCommand.getTarget());
        if (!isInRange(resource) || findBuildingAround() != null) {
            getSyncPhysicalMovable().setPath(harvestCommand.getSimplePath());
        }
    }

    /**
     * The building this harvester stands in, null if none. A harvester comes out of its factory's
     * middle; with a crystal in reach from there it harvested inside the factory and never came out
     * (local playtest 2026-12-28).
     */
    public SyncBaseItem findBuildingAround() {
        if (syncItemContainerService == null || !getAbstractSyncPhysical().canMove()) {
            return null;
        }
        for (SyncBaseItem item : syncItemContainerService.findBaseItemsOverlapping(getAbstractSyncPhysical().getPosition(), getAbstractSyncPhysical().getRadius(), getSyncBaseItem())) {
            if (!item.getAbstractSyncPhysical().canMove()) {
                return item;
            }
        }
        return null;
    }

    public double getHarvestRange() {
        return harvesterType.getRange();
    }

    public boolean isInRange(SyncResourceItem target) throws TargetHasNoPositionException {
        return getAbstractSyncPhysical().isInRange(harvesterType.getRange(), target);
    }

    public SyncResourceItem getResource() {
        return resource;
    }
}
