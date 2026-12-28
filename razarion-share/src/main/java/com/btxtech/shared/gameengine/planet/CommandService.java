package com.btxtech.shared.gameengine.planet;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Line;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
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
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.datatypes.command.UnloadContainerCommand;
import com.btxtech.shared.gameengine.datatypes.exception.ItemDoesNotExistException;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.BuilderType;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncBoxItem;
import com.btxtech.shared.gameengine.planet.model.SyncResourceItem;
import com.btxtech.shared.gameengine.planet.pathing.PathingService;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.utils.MathHelper;

import jakarta.inject.Inject;
import jakarta.inject.Singleton;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Created by Beat
 * 18.07.2016.
 */
@Singleton
public class CommandService {
    /**
     * How far from a blocked move destination to look for a free one. Generous enough to clear a
     * large building, small enough that the unit still ends up where the player pointed.
     */
    private static final double DESTINATION_CORRECTION_SEARCH_RADIUS = 20;
    // Is part of the Base service
    private final Logger logger = Logger.getLogger(CommandService.class.getName());
    private final PathingService pathingService;
    private final GameLogicService gameLogicService;
    private final BaseItemService baseItemService;
    private final ResourceService resourceService;
    private final BoxService boxService;
    private final SyncItemContainerServiceImpl syncItemContainerService;
    private final ItemTypeService itemTypeService;
    private final PlanetService planetService;
    private final GuardingItemService guardingItemService;

    @Inject
    public CommandService(GuardingItemService guardingItemService,
                          PlanetService planetService,
                          ItemTypeService itemTypeService,
                          SyncItemContainerServiceImpl syncItemContainerService,
                          BoxService boxService,
                          ResourceService resourceService,
                          BaseItemService baseItemService,
                          GameLogicService gameLogicService,
                          PathingService pathingService) {
        this.guardingItemService = guardingItemService;
        this.planetService = planetService;
        this.itemTypeService = itemTypeService;
        this.syncItemContainerService = syncItemContainerService;
        this.boxService = boxService;
        this.resourceService = resourceService;
        this.baseItemService = baseItemService;
        this.gameLogicService = gameLogicService;
        this.pathingService = pathingService;
    }

    /**
     * One unit without a way must not keep the rest of the group from driving: the first failure ended
     * the loop, and of twelve Vipers sent off two drove (local test 2026-12-06, a Viper pushed into a
     * slope, A* "bestFitNode == null"). Every failure is logged with its unit.
     */
    public void move(IdsDto syncBaseItemIds, DecimalPosition destination) {
        pathingService.beginGroupOrder();
        try {
            for (int syncBaseItemId : syncBaseItemIds.getIds()) {
                try {
                    SyncBaseItem syncBaseItem = syncItemContainerService.getSyncBaseItemSave(syncBaseItemId);
                    move(syncBaseItem, destination);
                } catch (Throwable t) {
                    logger.log(Level.SEVERE, "CommandService.move() failed for item " + syncBaseItemId + " destination=" + destination, t);
                }
            }
        } finally {
            pathingService.endGroupOrder();
        }
    }

    public void move(SyncBaseItem syncBaseItem, DecimalPosition destination) {
        checkSyncBaseItem(syncBaseItem);
        MoveCommand moveCommand = new MoveCommand();
        moveCommand.setId(syncBaseItem.getId());
        moveCommand.updateTimeStamp();
        moveCommand.setSimplePath(pathingService.setupPathToDestination(syncBaseItem,
                correctDestination(syncBaseItem, pathingService.toFreeDestination(syncBaseItem, destination))));
        executeCommand(moveCommand);
    }

    /**
     * Moves a destination out from under an immovable item.
     * <p>
     * Pathing only ever asked the terrain whether a position is usable, and terrain does not know
     * that a building is standing on it. A click next to a building often lands on ground the
     * building covers: terrain type LAND, node walkable, every check green, and no unit can ever
     * occupy it. The unit then drove in, could not arrive, and circled the spot.
     * <p>
     * Only immovable items count. Another unit standing on the destination is temporary and is
     * already handled by the crowd logic when the mover arrives; redirecting for that would
     * re-target every group move whose destination someone happens to be standing on.
     */
    private DecimalPosition correctDestination(SyncBaseItem syncBaseItem, DecimalPosition destination) {
        double radius = syncBaseItem.getAbstractSyncPhysical().getRadius();
        if (!syncItemContainerService.hasImmovableItemsInRange(destination, radius)) {
            return destination;
        }
        return syncItemContainerService.correctDestinationBlockedByImmovable(
                syncBaseItem.getAbstractSyncPhysical().getTerrainType(),
                destination,
                radius,
                DESTINATION_CORRECTION_SEARCH_RADIUS);
    }

    public void build(int builderId, DecimalPosition positionToBeBuild, int itemTypeIdToBuild) {
        build(builderId, positionToBeBuild, itemTypeIdToBuild, null);
    }

    public void build(int builderId, DecimalPosition positionToBeBuild, int itemTypeIdToBuild, DecimalPosition rallyPoint) {
        SyncBaseItem builder = syncItemContainerService.getSyncBaseItemSave(builderId);
        BaseItemType toBuild = itemTypeService.getBaseItemType(itemTypeIdToBuild);
        build(builder, positionToBeBuild, toBuild, rallyPoint);
    }

    public void build(SyncBaseItem builder, DecimalPosition positionToBeBuild, BaseItemType itemTypeToBuild) {
        build(builder, positionToBeBuild, itemTypeToBuild, null);
    }

    public void build(SyncBaseItem builder, DecimalPosition positionToBeBuild, BaseItemType itemTypeToBuild, DecimalPosition rallyPoint) {
        checkSyncBaseItem(builder);
        BuilderCommand builderCommand = new BuilderCommand();
        builderCommand.setId(builder.getId());
        builderCommand.updateTimeStamp();
        builderCommand.setToBeBuiltId(itemTypeToBuild.getId());
        builderCommand.setPositionToBeBuilt(positionToBeBuild);
        builderCommand.setRallyPoint(rallyPoint);
        SimplePath path = pathingService.setupPathToDestination(builder,
                builder.getBaseItemType().getBuilderType().getRangeOtherTerrain(),
                itemTypeToBuild.getPhysicalAreaConfig().getTerrainType(),
                positionToBeBuild,
                itemTypeToBuild.getPhysicalAreaConfig().getRadius());
        if (!path.isDestinationReachable()) {
            logBuildTurnedIntoMove(builder, positionToBeBuild, itemTypeToBuild, path);
        }
        if (moveIfPathTargetUnreachable(builder, path)) {
            return;
        }
        builderCommand.setSimplePath(path);
        executeCommand(builderCommand);
    }

    public void finalizeBuild(SyncBaseItem builder, SyncBaseItem building) {
        checkSyncBaseItem(builder);
        checkSyncBaseItem(building);
        BuilderFinalizeCommand builderFinalizeCommand = new BuilderFinalizeCommand();
        builderFinalizeCommand.setId(builder.getId());
        builderFinalizeCommand.updateTimeStamp();
        builderFinalizeCommand.setBuildingId(building.getId());
        SimplePath path = pathingService.setupPathToDestination(builder, builder.getBaseItemType().getBuilderType().getRangeOtherTerrain(), building);
        if (moveIfPathTargetUnreachable(builder, path)) {
            return;
        }
        builderFinalizeCommand.setSimplePath(path);
        executeCommand(builderFinalizeCommand);
    }

    public void finalizeBuild(IdsDto builderIds, int buildingId) {
        SyncBaseItem building = syncItemContainerService.getSyncBaseItemSave(buildingId);
        pathingService.beginGroupOrder();
        try {
            for (int builderId : builderIds.getIds()) {
                try {
                    SyncBaseItem builder = syncItemContainerService.getSyncBaseItemSave(builderId);
                    finalizeBuild(builder, building);
                } catch (Throwable t) {
                    logGroupCommandFailure("finalizeBuild", builderId, buildingId, t);
                }
            }
        } finally {
            pathingService.endGroupOrder();
        }
    }

    public void fabricate(int factoryId, int itemTypeToBuildId) {
        BaseItemType toBuild = itemTypeService.getBaseItemType(itemTypeToBuildId);
        fabricate(syncItemContainerService.getSyncBaseItemSave(factoryId), toBuild);
    }

    public void fabricate(SyncBaseItem factory, BaseItemType itemTypeToBuild) {
        checkSyncBaseItem(factory);
        FactoryCommand factoryCommand = new FactoryCommand();
        factoryCommand.setId(factory.getId());
        factoryCommand.updateTimeStamp();
        factoryCommand.setToBeBuiltId(itemTypeToBuild.getId());
        executeCommand(factoryCommand);
    }

    public void cancelFactoryQueue(int factoryId, int queueIndex) {
        SyncBaseItem factory = syncItemContainerService.getSyncBaseItemSave(factoryId);
        checkSyncBaseItem(factory);
        FactoryCancelQueueCommand command = new FactoryCancelQueueCommand();
        command.setId(factory.getId());
        command.updateTimeStamp();
        command.setQueueIndex(queueIndex);
        executeCommand(command);
    }

    public void harvest(IdsDto harvesterIds, int resourceId) {
        SyncResourceItem resource = resourceService.getSyncResourceItem(resourceId);
        pathingService.beginGroupOrder();
        try {
            for (int harvesterId : harvesterIds.getIds()) {
                try {
                    SyncBaseItem harvester = syncItemContainerService.getSyncBaseItemSave(harvesterId);
                    harvest(harvester, resource);
                } catch (Throwable t) {
                    logGroupCommandFailure("harvest", harvesterId, resourceId, t);
                }
            }
        } finally {
            pathingService.endGroupOrder();
        }
    }

    public void harvest(SyncBaseItem harvester, SyncResourceItem resource) {
        checkSyncBaseItem(harvester);
        HarvestCommand harvestCommand = new HarvestCommand();
        SimplePath path = setupPathOutOfBuilding(harvester, resource);
        if (path == null) {
            path = pathingService.setupPathToDestination(harvester, 0, resource);
        }
        if (moveIfPathTargetUnreachable(harvester, path)) {
            return;
        }
        harvestCommand.setSimplePath(path);
        harvestCommand.setId(harvester.getId());
        harvestCommand.updateTimeStamp();
        harvestCommand.setTarget(resource.getId());
        executeCommand(harvestCommand);
    }

    /**
     * A harvester standing in a building - the factory that just made it - and in reach of the crystal
     * from there: the way to a spot just outside the building on the crystal's side, still in reach.
     * Null if it does not stand in a building, or no such spot is in reach: then it harvests from
     * where it is, as before.
     */
    private static final int OUT_OF_BUILDING_STEPS = 6;
    private static final double OUT_OF_BUILDING_CLEARANCE = 0.5;
    private static final double OUT_OF_BUILDING_STEP_ANGLE = Math.toRadians(15);

    /**
     * Nothing that does not move aside - a crystal, another building - on the straight way from where the
     * harvester stands to the spot: out of a building the unit drives straight, and a crystal at the
     * building's edge stopped it half way out.
     */
    private boolean isWayOutClear(SyncBaseItem harvester, SyncBaseItem building, DecimalPosition spot) {
        DecimalPosition start = harvester.getAbstractSyncPhysical().getPosition();
        double radius = harvester.getAbstractSyncPhysical().getRadius();
        Line way = new Line(start, spot);
        return syncItemContainerService.iterateOverItems(false, false, Boolean.TRUE, syncItem -> {
            if (syncItem == harvester || syncItem == building || syncItem.getAbstractSyncPhysical().canMove()) {
                return null;
            }
            if (way.getShortestDistance(syncItem.getAbstractSyncPhysical().getPosition()) < radius + syncItem.getAbstractSyncPhysical().getRadius()) {
                return Boolean.FALSE;
            }
            return null;
        });
    }

    private SimplePath setupPathOutOfBuilding(SyncBaseItem harvester, SyncResourceItem resource) {
        SyncBaseItem building = harvester.getSyncHarvester().findBuildingAround();
        if (building == null) {
            return null;
        }
        DecimalPosition buildingPosition = building.getAbstractSyncPhysical().getPosition();
        DecimalPosition resourcePosition = resource.getAbstractSyncPhysical().getPosition();
        double harvesterRadius = harvester.getAbstractSyncPhysical().getRadius();
        double angle = buildingPosition.equals(resourcePosition) ? 0 : buildingPosition.getAngle(resourcePosition);
        // Half a metre clear of the building: a unit stops a little before its destination
        double distance = building.getAbstractSyncPhysical().getRadius() + harvesterRadius + OUT_OF_BUILDING_CLEARANCE;
        TerrainType terrainType = harvester.getAbstractSyncPhysical().getTerrainType();
        // Toward the crystal first, then to both sides: the crystal itself can lie right where the
        // building ends.
        DecimalPosition outside = null;
        for (int step = 0; step <= OUT_OF_BUILDING_STEPS && outside == null; step++) {
            for (int side : step == 0 ? new int[]{1} : new int[]{1, -1}) {
                DecimalPosition candidate = buildingPosition.getPointWithDistance(MathHelper.normaliseAngle(angle + side * step * OUT_OF_BUILDING_STEP_ANGLE), distance);
                double gap = candidate.getDistance(resourcePosition) - harvesterRadius - resource.getAbstractSyncPhysical().getRadius();
                if (gap < harvester.getSyncHarvester().getHarvestRange()
                        // Free of everything, crystals too: aimed at the crystal itself, it stopped at the
                        // crystal, half in the factory still
                        && syncItemContainerService.isFreePosition(terrainType, candidate, harvesterRadius, false)
                        && isWayOutClear(harvester, building, candidate)) {
                    outside = candidate;
                    break;
                }
            }
        }
        if (outside == null) {
            return null;
        }
        try {
            SimplePath path = pathingService.setupPathToDestination(harvester, outside);
            return path.isDestinationReachable() ? path : null;
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Same as {@link #move(IdsDto, DecimalPosition)}: one attacker that is already dead, sits in a
     * transporter or has no way (A* "bestFitNode == null", PathFindingNotFreeException) must not cost
     * every attacker after it in the list its order. Only move() had this, and an attack order that
     * stopped half way left the rest of the group standing idle under fire (quest 379 analysis
     * 2026-12-13).
     */
    public void attack(IdsDto attackerIds, int targetId) {
        SyncBaseItem target = syncItemContainerService.getSyncBaseItemSave(targetId);
        pathingService.beginGroupOrder();
        try {
            for (int attackerId : attackerIds.getIds()) {
                try {
                    SyncBaseItem attacker = syncItemContainerService.getSyncBaseItemSave(attackerId);
                    attack(attacker, target, attacker.getAbstractSyncPhysical().canMove());
                } catch (Throwable t) {
                    logGroupCommandFailure("attack", attackerId, targetId, t);
                }
            }
        } finally {
            pathingService.endGroupOrder();
        }
    }

    public void attack(SyncBaseItem syncBaseItem, SyncBaseItem target, boolean followTarget) {
        checkSyncBaseItem(syncBaseItem);
        checkSyncBaseItem(target);
        SimplePath path;
        AttackCommand attackCommand = new AttackCommand();
        if (followTarget) {
            path = pathingService.setupPathToDestination(syncBaseItem, 0, target);
            if (moveIfPathTargetUnreachable(syncBaseItem, path)) {
                return;
            }
            if (!syncBaseItem.getSyncWeapon().reachesWeaponRange(path, target)) {
                // As near as it gets, as a move: an attack from there could never fire, and every
                // time the unit arrived it searched the whole map again (SyncWeapon.setPathToTarget).
                moveAlong(syncBaseItem, path);
                return;
            }
            attackCommand.setSimplePath(path);
        }
        attackCommand.setId(syncBaseItem.getId());
        attackCommand.updateTimeStamp();
        attackCommand.setTarget(target.getId());
        attackCommand.setFollowTarget(followTarget);
        executeCommand(attackCommand);
    }

    public void pickupBox(IdsDto pickerIds, int boxId) {
        SyncBoxItem box = boxService.getSyncBoxItem(boxId);
        pathingService.beginGroupOrder();
        try {
            for (int pickerId : pickerIds.getIds()) {
                try {
                    SyncBaseItem picker = syncItemContainerService.getSyncBaseItemSave(pickerId);
                    pickupBox(picker, box);
                } catch (Throwable t) {
                    logGroupCommandFailure("pickupBox", pickerId, boxId, t);
                }
            }
        } finally {
            pathingService.endGroupOrder();
        }
    }

    public void pickupBox(SyncBaseItem picker, SyncBoxItem box) {
        checkSyncBaseItem(picker);
        PickupBoxCommand pickupBoxCommand = new PickupBoxCommand();
        SimplePath path = pathingService.setupPathToDestination(picker, 0, box);
        if (!path.isDestinationReachable()) {
            // The box itself is not reachable (it stands at an obstacle), the ground next to it often
            // is. This used to be a plain move there, without the pick: the unit drove to the box and
            // stood beside it, and the player had to click again, several times (playtest Orion-94,
            // 2026-12-28). Now it is a pick on the way to that spot; out of range at the end, the
            // server plans again from there (SyncBaseItem.pickSyncBoxItem).
            path = pathingService.setupPathToDestination(picker,
                    correctDestination(picker, pathingService.toFreeDestination(picker, path.getAlternativeDestination())));
        }
        pickupBoxCommand.setSimplePath(path);
        pickupBoxCommand.setId(picker.getId());
        pickupBoxCommand.updateTimeStamp();
        pickupBoxCommand.setSynBoxItemId(box.getId());
        executeCommand(pickupBoxCommand);
    }

    public void loadContainer(IdsDto containedIds, int containerId) {
        SyncBaseItem container = syncItemContainerService.getSyncBaseItemSave(containerId);
        pathingService.beginGroupOrder();
        try {
            for (int containedId : containedIds.getIds()) {
                try {
                    SyncBaseItem contained = syncItemContainerService.getSyncBaseItemSave(containedId);
                    loadContainer(contained, container);
                } catch (Throwable t) {
                    logGroupCommandFailure("loadContainer", containedId, containerId, t);
                }
            }
        } finally {
            pathingService.endGroupOrder();
        }
    }

    /**
     * Group commands (one order, many units) handle each unit on its own, see
     * {@link #move(IdsDto, DecimalPosition)}: a failure is logged with its unit and the loop goes on.
     */
    private void logGroupCommandFailure(String command, int itemId, int targetId, Throwable t) {
        logger.log(Level.SEVERE, "CommandService." + command + "() failed for item " + itemId + " target=" + targetId, t);
    }

    public void loadContainer(SyncBaseItem contained, SyncBaseItem container) {
        checkSyncBaseItem(contained);
        checkSyncBaseItem(container);
        SimplePath path = pathingService.setupPathToDestination(contained, container.getBaseItemType().getItemContainerType().getRange(), container);
        if (moveIfPathTargetUnreachable(contained, path)) {
            return;
        }
        LoadContainerCommand loadContainerCommand = new LoadContainerCommand();
        loadContainerCommand.setSimplePath(path);
        loadContainerCommand.setId(contained.getId());
        loadContainerCommand.setItemContainer(container.getId());
        loadContainerCommand.updateTimeStamp();
        executeCommand(loadContainerCommand);
    }

    /**
     * MASTER only: a fresh way to the container for a unit that is to be loaded but stands out of range at
     * the end of its way (SyncBaseItem.putInContainer). False if there is none.
     */
    public boolean replanLoadContainer(SyncBaseItem contained, SyncBaseItem container) {
        SimplePath path = pathingService.setupPathToDestination(contained, container.getBaseItemType().getItemContainerType().getRange(), container);
        if (!path.isDestinationReachable() || path.getWayPositions() == null || path.getWayPositions().isEmpty()) {
            return false;
        }
        contained.getSyncPhysicalMovable().setPath(path);
        return true;
    }

    /**
     * MASTER only: a fresh way to the box for a unit that is to pick it but stands out of range at the
     * end of its way (SyncBaseItem.pickSyncBoxItem). False if there is none that brings it closer.
     */
    public boolean replanPickupBox(SyncBaseItem picker, SyncBoxItem box) {
        SimplePath path = pathingService.setupPathToDestination(picker, 0, box);
        if (!path.isDestinationReachable() || path.getWayPositions() == null || path.getWayPositions().isEmpty()) {
            return false;
        }
        picker.getSyncPhysicalMovable().setPath(path);
        return true;
    }

    public void unloadContainer(int container, DecimalPosition unloadPos) {
        unloadContainer(syncItemContainerService.getSyncBaseItemSave(container), unloadPos);
    }

    public void unloadContainer(SyncBaseItem container, DecimalPosition unloadPos) {
        checkSyncBaseItem(container);

        UnloadContainerCommand unloadContainerCommand = new UnloadContainerCommand();
//        SimplePath path = pathingService.setupPathToDestination(container, container.getSyncItemContainer().getRange(), TerrainType.LAND, unloadPos, 0);
//        if (moveIfPathTargetUnreachable(container, path)) {
//            return;
//        }
//        unloadContainerCommand.setSimplePath(path);
        unloadContainerCommand.setId(container.getId());
        unloadContainerCommand.updateTimeStamp();
        unloadContainerCommand.setUnloadPos(unloadPos);
        executeCommand(unloadContainerCommand);
    }


    public void defend(SyncBaseItem attacker, SyncBaseItem target) {
        attack(attacker, target, false);
    }

    private void checkSyncBaseItem(SyncBaseItem syncBaseItem) {
        if (syncBaseItem.isContainedIn()) {
            throw new IllegalStateException("CommandService.checkSyncBaseItem() Item is inside a item container: " + syncBaseItem);
        }
    }

    public void executeCommand(BaseCommand baseCommand) {
        try {
            if (planetService.getGameEngineMode() == GameEngineMode.MASTER) {
                baseItemService.queueCommand(baseCommand);
            } else if (planetService.getGameEngineMode() == GameEngineMode.SLAVE) {
                gameLogicService.onSlaveCommandSent(syncItemContainerService.getSyncBaseItemSave(baseCommand.getId()), baseCommand);
            }
        } catch (ItemDoesNotExistException e) {
            gameLogicService.onItemDoesNotExistException(e);
        } catch (Throwable t) {
            logger.log(Level.SEVERE, t.getMessage(), t);
        }
    }

    /** A move along a path already searched, so the search is not run twice. */
    private void moveAlong(SyncBaseItem syncBaseItem, SimplePath path) {
        MoveCommand moveCommand = new MoveCommand();
        moveCommand.setId(syncBaseItem.getId());
        moveCommand.updateTimeStamp();
        moveCommand.setSimplePath(path);
        executeCommand(moveCommand);
    }

    /**
     * A build order whose site the builder cannot reach becomes a plain move below - no site, no
     * message, the player sees the builder roll a little and nothing else. Known since 2026-10-07
     * for docks out in the water (quest 386), and again from a phone on 2026-12-23: the first
     * dock order "did nothing", the second, from nearer, built. Logged so the case can be told
     * from a lost order; for human bases only, a bot retries its builds on its own and would flood
     * the log. In the client this runs in the worker, whose warnings reach the server log as
     * "[WORKER] ..." lines.
     */
    private void logBuildTurnedIntoMove(SyncBaseItem builder, DecimalPosition positionToBeBuild, BaseItemType itemTypeToBuild, SimplePath path) {
        try {
            if (builder.getBase() == null || builder.getBase().getCharacter() == null || !builder.getBase().getCharacter().isHuman()) {
                return;
            }
            DecimalPosition from = builder.getAbstractSyncPhysical().getPosition();
            DecimalPosition alternative = path.getAlternativeDestination();
            BuilderType builderType = builder.getBaseItemType().getBuilderType();
            logger.warning("[BuildUnreachable] build turned into a move: builder=" + builder.getId()
                    + " base=" + builder.getBase().getBaseId()
                    + " type=" + itemTypeToBuild.getInternalName() + "(" + itemTypeToBuild.getId() + ")"
                    + " site=" + format(positionToBeBuild)
                    + " builderPos=" + format(from)
                    + " distance=" + (from != null && positionToBeBuild != null ? round1(from.getDistance(positionToBeBuild)) : "-")
                    + " siteRadius=" + itemTypeToBuild.getPhysicalAreaConfig().getRadius()
                    + " siteTerrain=" + itemTypeToBuild.getPhysicalAreaConfig().getTerrainType()
                    + " range=" + builderType.getRange() + " rangeOtherTerrain=" + builderType.getRangeOtherTerrain()
                    + " moveTo=" + format(alternative)
                    + " alternativeToSite=" + (alternative != null && positionToBeBuild != null ? round1(alternative.getDistance(positionToBeBuild)) : "-"));
        } catch (Throwable t) {
            logger.log(Level.WARNING, "[BuildUnreachable] logging failed", t);
        }
    }

    private static String format(DecimalPosition position) {
        return position == null ? "null" : round1(position.getX()) + "/" + round1(position.getY());
    }

    private static double round1(double value) {
        return Math.round(value * 10) / 10.0;
    }

    protected boolean moveIfPathTargetUnreachable(SyncBaseItem syncBaseItem, SimplePath path) {
        if (path.isDestinationReachable()) {
            return false;
        } else {
            move(syncBaseItem, path.getAlternativeDestination());
            return true;
        }
    }
}
