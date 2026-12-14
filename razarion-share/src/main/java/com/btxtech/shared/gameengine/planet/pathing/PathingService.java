package com.btxtech.shared.gameengine.planet.pathing;

import com.btxtech.shared.datatypes.Circle2D;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.planet.SyncItemContainerServiceImpl;
import com.btxtech.shared.gameengine.planet.SynchronizationSendingContext;
import com.btxtech.shared.gameengine.planet.model.AbstractSyncPhysical;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncItem;
import com.btxtech.shared.gameengine.planet.model.SyncPhysicalMovable;
import com.btxtech.shared.gameengine.planet.terrain.TerrainService;
import com.btxtech.shared.gameengine.planet.terrain.TerrainUtil;
import com.btxtech.shared.gameengine.planet.terrain.container.PathingNodeWrapper;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.utils.GeometricUtil;

import jakarta.inject.Inject;
import jakarta.inject.Singleton;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import java.util.logging.Level;
import java.util.logging.Logger;

import static com.btxtech.shared.gameengine.planet.terrain.TerrainUtil.NODE_SIZE;

@Singleton
public class PathingService {
    public static final double STOP_DETECTION_NEIGHBOUR_DISTANCE = 0.1;
    public static final double RADIUS_GROW = 1;
    /**
     * How much farther than its grown radius a unit inside blocked ground may be let out. The grown radius alone is
     * the margin the passability grid keeps around blocked ground: a unit the crowd pushed into that
     * ground (ORCA does not know blocked nodes) is farther than that from every passable node, A* found
     * nothing and threw "bestFitNode == null" (local test 2026-12-06, a Viper 0.5 m into a slope).
     */
    static final double STUCK_ESCAPE_MARGIN = 3;
    /** How far around a given-up unit the diagnostic looks for the building it is wedged against.
     * Generous next to the radii that matter (a Factory is 2.55) and still a bounded cell query. */
    private static final double DIAGNOSTIC_BUILDING_SCAN = 20;
    /** Within this, another unit is close enough to be part of the jam rather than merely nearby. */
    private static final double DIAGNOSTIC_CROWD_RANGE = 5;
    /** Two destinations closer than this came from the same click. */
    private static final double DIAGNOSTIC_SAME_DESTINATION = 0.5;
    /** Two ticks: a path search this long is a standstill players notice. */
    private static final long SLOW_PATH_MILLIS = 200;
    private final Logger logger = Logger.getLogger(PathingService.class.getName());
    private final SyncItemContainerServiceImpl syncItemContainerService;
    private final TerrainService terrainService;
    private final PassabilityGrid passabilityGrid;
    private final PathingServiceTracker pathingServiceTracker = new PathingServiceTracker();
    /** A unit this close to the start of a way planned for the same order may join that way. */
    static final double GROUP_JOIN_RADIUS = 30;
    /** How far ahead of the joining unit its way meets the planned one. */
    static final double GROUP_JOIN_AHEAD = 15;
    /** The ways planned for the current group order, see beginGroupOrder(); null outside one. */
    private List<GroupPath> groupPaths;

    @Inject
    public PathingService(TerrainService terrainService, SyncItemContainerServiceImpl syncItemContainerService, PassabilityGrid passabilityGrid) {
        this.terrainService = terrainService;
        this.syncItemContainerService = syncItemContainerService;
        this.passabilityGrid = passabilityGrid;
    }

    public SimplePath setupPathToDestination(SyncBaseItem syncItem, DecimalPosition destination) {
        return setupPathToDestination(syncItem, syncItem.getAbstractSyncPhysical().getTerrainType(), destination, 0);
    }

    /**
     * A clicked destination the unit can never stand on - a cliff, water for a land unit - pulled
     * back along the line to the unit until it is ground the unit fits on.
     * <p>
     * The path search throws on such a destination, and a move order then did nothing at all: no
     * movement, no message. 36 of 615 sessions hit that within three days, and a player called the
     * game "glitchy as hell" after three of them (2026-11-08). Driving to the edge of what was clicked
     * is what the player meant.
     * <p>
     * When there is no such point on the way the destination comes back unchanged, so the search
     * fails exactly as before.
     */
    public DecimalPosition toFreeDestination(SyncBaseItem syncBaseItem, DecimalPosition destination) {
        TerrainType terrainType = syncBaseItem.getAbstractSyncPhysical().getTerrainType();
        if (terrainService.getTerrainAnalyzer().getPathingNodeWrapper(destination).isFree(terrainType)) {
            return destination;
        }
        try {
            return findNearestPosition(destination,
                    terrainType,
                    syncBaseItem.getAbstractSyncPhysical().getPosition(),
                    syncBaseItem.getAbstractSyncPhysical().getRadius());
        } catch (IllegalArgumentException e) {
            return destination;
        }
    }

    public SimplePath setupPathToDestination(SyncBaseItem syncBaseItem, double rangeOtherTerrain, SyncItem target) {
        long start = System.currentTimeMillis();
        SimplePath path = setupPathToDestination(syncBaseItem, rangeOtherTerrain, target.getAbstractSyncPhysical().getTerrainType(), target.getAbstractSyncPhysical().getPosition(), target.getAbstractSyncPhysical().getRadius());
        logSlowPath(syncBaseItem, target, path, System.currentTimeMillis() - start);
        return path;
    }

    /**
     * A search that does not find its target walks every node it can reach - 1.5 s on the game-engine
     * thread, all players stand still (PROD 23.10.2026, 446 [TickStall] in baseItems, thread dumps all in
     * AStar from SyncWeapon.tickAttack). The tick log says only which phase; this says which unit and target.
     */
    private void logSlowPath(SyncBaseItem syncBaseItem, SyncItem target, SimplePath path, long millis) {
        if (millis < SLOW_PATH_MILLIS) {
            return;
        }
        try {
            DecimalPosition from = syncBaseItem.getAbstractSyncPhysical().getPosition();
            DecimalPosition to = target.getAbstractSyncPhysical().getPosition();
            logger.warning("[SlowPath] " + syncBaseItem.getBaseItemType().getInternalName() + "#" + syncBaseItem.getId()
                    + " (base " + (syncBaseItem.getBase() != null ? syncBaseItem.getBase().getBaseId() : "-") + ")"
                    + " -> " + target.getItemType().getInternalName() + "#" + target.getId()
                    + " took " + millis + " ms from " + Math.round(from.getX()) + "/" + Math.round(from.getY())
                    + " to " + Math.round(to.getX()) + "/" + Math.round(to.getY())
                    + " reachable=" + path.isDestinationReachable() + " shortOfDestination=" + path.isShortOfDestination());
        } catch (Throwable t) {
            // A measurement must never break the path it measures.
        }
    }

    public SimplePath setupPathToDestination(SyncBaseItem syncBaseItem, double rangeOtherTerrain, TerrainType targetTerrainType, DecimalPosition targetPosition, double targetRadius) {
        double totalRangeOtherTerrain = syncBaseItem.getAbstractSyncPhysical().getRadius() + targetRadius + rangeOtherTerrain;
        return setupPathToDestination(syncBaseItem, targetTerrainType, targetPosition, totalRangeOtherTerrain);
    }

    private SimplePath setupPathToDestination(SyncBaseItem syncItem, TerrainType targetTerrainType, DecimalPosition destination, double totalRangeOtherTerrain) {
        return setupPathToDestination(syncItem.getAbstractSyncPhysical().getPosition(),
                syncItem.getAbstractSyncPhysical().getRadius(),
                syncItem.getAbstractSyncPhysical().getTerrainType(),
                targetTerrainType,
                destination,
                totalRangeOtherTerrain);
    }

    /**
     * Starts the planning of one order for a whole group (CommandService, the IdsDto variants). Until
     * {@link #endGroupOrder()} a unit standing near one whose way is planned already does not search the
     * whole way again: it searches only to a way point of that way ahead of it and takes the rest over.
     * <p>
     * The client plans the way of every unit of an order (the server takes the ways from the commands),
     * in the worker, one unit after the other. A long way on the phone took 3-4 s a unit there, and the
     * worker stood still for all of them: PROD 13.12.2026, Hawk-36 sent 9 Vipers to a Badger 530 m away,
     * the worker searched for 33 s ([SlowPath] 3.1-4.1 s each), then once more for 9 Vipers - its world
     * stood 40 s behind the server, the Vipers died at the Badger while the player still saw them far
     * away, and vanished.
     */
    public void beginGroupOrder() {
        groupPaths = new ArrayList<>();
    }

    public void endGroupOrder() {
        groupPaths = null;
    }

    public SimplePath setupPathToDestination(DecimalPosition position, double radius, TerrainType terrainType, TerrainType targetTerrainType, DecimalPosition destination, double totalRangeOtherTerrain) {
        if (groupPaths != null) {
            SimplePath joined = joinGroupPath(position, radius, terrainType, targetTerrainType, destination, totalRangeOtherTerrain);
            if (joined != null) {
                return joined;
            }
        }
        SimplePath path = searchPath(position, radius, terrainType, targetTerrainType, destination, totalRangeOtherTerrain);
        if (groupPaths != null && path.isDestinationReachable() && path.getWayPositions() != null && !path.getWayPositions().isEmpty()) {
            groupPaths.add(new GroupPath(position, radius, terrainType, targetTerrainType, destination, totalRangeOtherTerrain, path));
        }
        return path;
    }

    /**
     * The way of a unit next to one whose way is planned already: its own search to a way point of that
     * way GROUP_JOIN_AHEAD ahead of it, then the rest of that way. Null if there is no such way.
     */
    private SimplePath joinGroupPath(DecimalPosition position, double radius, TerrainType terrainType, TerrainType targetTerrainType, DecimalPosition destination, double totalRangeOtherTerrain) {
        for (GroupPath group : groupPaths) {
            if (!group.matches(radius, terrainType, targetTerrainType, destination, totalRangeOtherTerrain)
                    || group.start.getDistance(position) > GROUP_JOIN_RADIUS) {
                continue;
            }
            List<DecimalPosition> way = group.path.getWayPositions();
            // The way point nearest to the unit, in the first part of the way
            int nearest = -1;
            double nearestDistance = Double.MAX_VALUE;
            double length = 0;
            DecimalPosition last = group.start;
            for (int i = 0; i < way.size() && length <= 3 * GROUP_JOIN_RADIUS; i++) {
                length += last.getDistance(way.get(i));
                last = way.get(i);
                double distance = way.get(i).getDistance(position);
                if (distance < nearestDistance) {
                    nearestDistance = distance;
                    nearest = i;
                }
            }
            // From there, the first one far enough ahead. Never the last: there the destination finding
            // of the leader's own search decided, and the rest of the way is short anyway.
            int join = -1;
            for (int i = Math.max(nearest, 0); i < way.size() - 1; i++) {
                if (way.get(i).getDistance(position) >= GROUP_JOIN_AHEAD) {
                    join = i;
                    break;
                }
            }
            if (join < 0) {
                continue;
            }
            SimplePath lead;
            try {
                lead = searchPath(position, radius, terrainType, terrainType, way.get(join), 0);
            } catch (RuntimeException e) {
                continue;
            }
            if (!lead.isDestinationReachable() || lead.isShortOfDestination() || lead.getWayPositions() == null) {
                continue;
            }
            List<DecimalPosition> joined = new ArrayList<>(lead.getWayPositions());
            joined.addAll(way.subList(join + 1, way.size()));
            SimplePath path = new SimplePath();
            path.setWayPositions(joined);
            path.setShortOfDestination(group.path.isShortOfDestination());
            return path;
        }
        return null;
    }

    private SimplePath searchPath(DecimalPosition position, double radius, TerrainType terrainType, TerrainType targetTerrainType, DecimalPosition destination, double totalRangeOtherTerrain) {
        double correctedRadius = PassabilityGrid.bucketRadius(radius + RADIUS_GROW);
        SimplePath path = new SimplePath();
        List<DecimalPosition> positions = new ArrayList<>();
        PathingNodeWrapper startNode = terrainService.getTerrainAnalyzer().getPathingNodeWrapper(position);
        PathingNodeWrapper destinationNode = terrainService.getTerrainAnalyzer().getPathingNodeWrapper(destination);
        if (startNode.equals(destinationNode)) {
            positions.add(destination);
            path.setWayPositions(positions);
            return path;
        }
        if (!destinationNode.isFree(targetTerrainType)) {
            throw new PathFindingNotFreeException("Destination tile is not free: " + destination);
        }
        PathingNodeWrapper correctedDestinationNode;
        AStarContext aStarContext = new AStarContext(terrainType);
        DecimalPosition additionPathElement = null;
        if (TerrainDestinationFinderUtil.differentTerrain(terrainType, targetTerrainType)) {
            TerrainDestinationFinder terrainDestinationFinder = new TerrainDestinationFinder(destination, totalRangeOtherTerrain, radius + 2, terrainType, terrainService.getTerrainAnalyzer());
            terrainDestinationFinder.find();
            correctedDestinationNode = terrainDestinationFinder.getReachableNode();
            if (correctedDestinationNode != null) {
                additionPathElement = correctedDestinationNode.getCenter();
            } else {
                return new SimplePath().destinationUnreachable(findNearestPosition(destination, terrainType, position, radius));
            }
        } else {
            List<Index> scopeNodeIndices = GeometricUtil.rasterizeCircle(new Circle2D(DecimalPosition.NULL, correctedRadius), (int) NODE_SIZE);
            DestinationFinder destinationFinder = new DestinationFinder(destination, destinationNode, terrainType, scopeNodeIndices, terrainService.getTerrainAnalyzer());
            correctedDestinationNode = destinationFinder.find();
        }
        aStarContext.setPassabilityGrid(passabilityGrid.getOrBuild(terrainType, correctedRadius));
        aStarContext.setBuildingBlockedNodes(BuildingBlockerOverlay.compute(collectBuildings(), position, destination, radius));
        aStarContext.setStartStuck(startNode.isStuck(aStarContext));
        aStarContext.setStartPosition(position);
        // A unit in the margin around blocked ground keeps the old reach, one inside it gets out
        aStarContext.setMaxStuckDistance(startNode.isFree(terrainType) ? correctedRadius : correctedRadius + STUCK_ESCAPE_MARGIN);
        aStarContext.setDestination(destination);

        AStar aStar = new AStar(startNode, correctedDestinationNode, aStarContext);
        aStar.expandAllNodes();
        com.btxtech.shared.system.debugtool.DebugHelperStatic.setLastAStar(aStar);
        for (PathingNodeWrapper pathingNodeWrapper : aStar.convertPath()) {
            positions.add(pathingNodeWrapper.getCenter());
        }
        if (additionPathElement != null) {
            positions.add(additionPathElement);
        }
        // Append the actually-reachable end-of-path, not the raw destination — if the
        // original sits inside an obstacle's radius+grow clearance (DestinationFinder
        // corrected it) or A* gave up before reaching it (pathFound=false, bestFitNode
        // used), pointing the unit at the original makes it chase a point it cannot
        // stand on and orbit forever.
        if (aStar.isPathFound() && correctedDestinationNode.equals(destinationNode)) {
            positions.add(destination);
        } else {
            positions.add(aStar.getReachedNode().getCenter());
        }
        path.setWayPositions(positions);
        path.setShortOfDestination(!aStar.isPathFound());
        return path;
    }

    /** All immovable items (buildings) as footprint blockers for the A* overlay. Movable units are
     * excluded — they are handled by ORCA, not A*. */
    /**
     * One line's worth of context about a unit that could not get where it was sent.
     *
     * <p>The nearest building is in here because it is the difference between the two stories that
     * end the same way: a unit wedged against a building, and a unit whose route is genuinely cut
     * off. Both look like "it stopped". Only one of them is a bug in this file.
     *
     * <p>Best-effort throughout - this runs at the moment something already went wrong, and a
     * diagnostic that can throw is worse than no diagnostic.
     */
    private String describe(SyncBaseItem syncBaseItem, SyncPhysicalMovable movable) {
        StringBuilder text = new StringBuilder();
        try {
            DecimalPosition position = movable.getPosition();
            DecimalPosition destination = movable.getFinalDestination();
            text.append(" item=").append(syncBaseItem.getId());
            if (syncBaseItem.getBaseItemType() != null) {
                text.append(" type=").append(syncBaseItem.getBaseItemType().getInternalName());
            }
            if (syncBaseItem.getBase() != null) {
                text.append(" base=").append(syncBaseItem.getBase().getBaseId());
            }
            text.append(" pos=").append(format(position));
            text.append(" dest=").append(format(destination));
            if (position != null && destination != null) {
                text.append(" remaining=").append(round(position.getDistance(destination)));
            }
            text.append(" replans=").append(movable.getReplanCount());
            appendNeighbourhood(text, position, syncBaseItem, destination);
        } catch (Throwable t) {
            text.append(" (context unavailable: ").append(t.getMessage()).append(')');
        }
        return text.toString();
    }

    /**
     * What is standing around the unit: the nearest building, the nearest other unit, how crowded
     * it is, and how many neighbours were sent to the same place.
     *
     * <p>The first version of this reported only the nearest building, because a building was what
     * the hypothesis was about — and the first day of logs duly reported a building every time.
     * That was the instrument agreeing with its author: 80 % of the events turned out to be three
     * group-move destinations in one base, where the thing in the way is another unit and the
     * building is merely the nearest object that cannot move. {@code sameDest} is the field that
     * separates those two stories without anyone having to guess.
     */
    private void appendNeighbourhood(StringBuilder text, DecimalPosition position, SyncBaseItem self,
                                     DecimalPosition destination) {
        if (position == null) {
            return;
        }
        SyncBaseItem[] nearestBuilding = new SyncBaseItem[1];
        SyncBaseItem[] nearestUnit = new SyncBaseItem[1];
        double[] buildingGap = new double[]{Double.MAX_VALUE};
        double[] unitGap = new double[]{Double.MAX_VALUE};
        int[] crowd = new int[1];
        int[] sameDest = new int[1];
        // Spatial query, not a full item walk: this runs inside the server tick, and a base where
        // twenty units give up in the same second would otherwise pay twenty scans over every item
        // on the planet for the sake of a log line.
        syncItemContainerService.iterateCellQuadBaseItem(position, DIAGNOSTIC_BUILDING_SCAN, other -> {
            AbstractSyncPhysical physical = other.getAbstractSyncPhysical();
            if (other.equals(self) || !physical.hasPosition() || physical.getPosition() == null) {
                return;
            }
            // Centre to surface: the unit's own radius is not subtracted, so "touching" reads as
            // the unit's radius (Viper and Harvester 1.0, Builder 1.45), not as zero.
            double gap = physical.getPosition().getDistance(position) - physical.getRadius();
            if (!physical.canMove()) {
                if (gap < buildingGap[0]) {
                    buildingGap[0] = gap;
                    nearestBuilding[0] = other;
                }
                return;
            }
            if (gap < unitGap[0]) {
                unitGap[0] = gap;
                nearestUnit[0] = other;
            }
            if (gap < DIAGNOSTIC_CROWD_RANGE) {
                crowd[0]++;
            }
            if (destination != null) {
                DecimalPosition otherDestination = ((SyncPhysicalMovable) physical).getFinalDestination();
                if (otherDestination != null && otherDestination.getDistance(destination) < DIAGNOSTIC_SAME_DESTINATION) {
                    sameDest[0]++;
                }
            }
        });
        appendItem(text, "nearestBuilding", nearestBuilding[0], buildingGap[0]);
        appendItem(text, "nearestUnit", nearestUnit[0], unitGap[0]);
        text.append(" crowd").append((int) DIAGNOSTIC_CROWD_RANGE).append('=').append(crowd[0]);
        text.append(" sameDest=").append(sameDest[0]);
    }

    private void appendItem(StringBuilder text, String key, SyncBaseItem item, double gap) {
        if (item == null) {
            return;
        }
        text.append(' ').append(key).append('=');
        text.append(item.getBaseItemType() != null ? item.getBaseItemType().getInternalName() : "?");
        text.append('#').append(item.getId());
        text.append('@').append(round(gap));
        if (item.getBase() != null) {
            text.append(':').append(item.getBase().getBaseId());
        }
    }

    private String format(DecimalPosition position) {
        return position == null ? "null" : "(" + round(position.getX()) + "/" + round(position.getY()) + ")";
    }

    private String round(double value) {
        return String.valueOf(Math.round(value * 100.0) / 100.0);
    }

    private List<BuildingBlockerOverlay.Blocker> collectBuildings() {
        List<BuildingBlockerOverlay.Blocker> buildings = new ArrayList<>();
        syncItemContainerService.iterateOverBaseItemsIdOrdered(syncBaseItem -> {
            AbstractSyncPhysical physical = syncBaseItem.getAbstractSyncPhysical();
            if (physical.canMove() || !physical.hasPosition()) {
                return;
            }
            DecimalPosition buildingPosition = physical.getPosition();
            if (buildingPosition != null) {
                buildings.add(new BuildingBlockerOverlay.Blocker(buildingPosition, physical.getRadius()));
            }
        });
        return buildings;
    }

    public DecimalPosition findNearestPosition(DecimalPosition start, TerrainType terrainType, DecimalPosition destination, double radius) {
        List<Index> scopeNodeIndices = GeometricUtil.rasterizeCircle(new Circle2D(DecimalPosition.NULL, radius), (int) NODE_SIZE);

        DecimalPosition distanceVector = destination.sub(start);
        int count = (int) Math.ceil(distanceVector.length() / NODE_SIZE) + 2; // +2 to prevent item stuck if e.g. builder too close to water
        DecimalPosition direction = distanceVector.normalize();

        for (int i = 0; i < count; i++) {
            DecimalPosition position = start.add(direction.multiply(i * NODE_SIZE));
            Index index = TerrainUtil.terrainPositionToNodeIndex(position);
            if (terrainService.getTerrainAnalyzer().isTerrainTypeAllowed(terrainType, index)) {
                if (scopeNodeIndices.stream()
                        .allMatch(scopeIndex -> terrainService.getTerrainAnalyzer().isTerrainTypeAllowed(terrainType, scopeIndex.add(index)))) {
                    return position;
                }

            }

        }
        throw new IllegalArgumentException("TerrainDestinationFinder.findNearestPosition(): no reachable terrain destination found. start: " + start + " destination: " + destination + " radius: " + radius + " terrainType: " + terrainType);
    }

    /**
     * Driven from {@link com.btxtech.shared.gameengine.planet.PlanetService#enableTracking(boolean)},
     * so the pathing breakdown appears exactly when the planet-level breakdown does. Pathing is where
     * the tick budget goes - the production dumps put it at ~90% of the total tick time - and the
     * planet tracker only reports that one number.
     */
    public void enableTracking(boolean track) {
        pathingServiceTracker.setRunning(track);
    }

    /**
     * @param master true on the server: only it may decide that a unit cannot reach its destination
     */
    public void tick(SynchronizationSendingContext synchronizationSendingContext, boolean master) {
        try {
            // DebugHelperStatic.setCurrentTick(-1);
            pathingServiceTracker.startTick();
            setupPreferredVelocity();
            pathingServiceTracker.afterPreparation();
            calculateItemVelocity();
            pathingServiceTracker.afterSolveVelocity();
            implementPosition();
            pathingServiceTracker.afterImplementPosition();
            checkDestination(master);
            pathingServiceTracker.afterCheckDestination();
            syncItemContainerService.afterPathingServiceTick();
            pathingServiceTracker.afterSyncItemContainerService();
            finalization();
            pathingServiceTracker.afterFinalization();
            pathingServiceTracker.endTick();
            // DebugHelperStatic.printAfterTick(debugHelper);
        } catch (Throwable t) {
            logger.log(Level.SEVERE, t.getMessage(), t);
        }
    }

    /** A plant within half a unit radius of the unit's edge, see SyncPhysicalMovable.openPlantPassage(). */
    private boolean isNextToPlants(SyncPhysicalMovable movable) {
        double reach = movable.getRadius() * 1.5 + ObstacleTerrainObject.PLANT_MAX_RADIUS;
        for (Obstacle obstacle : terrainService.getTerrainAnalyzer().getObstacles(movable.getPosition(), reach)) {
            if (obstacle instanceof ObstacleTerrainObject && ((ObstacleTerrainObject) obstacle).isPlant()) {
                Circle2D plant = ((ObstacleTerrainObject) obstacle).getCircle();
                if (plant.getCenter().getDistance(movable.getPosition()) - plant.getRadius() - movable.getRadius() < movable.getRadius() * 0.5) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * MASTER-only: detect units that ORCA cannot free (crowded with no progress) and replan a fresh,
     * building-aware A* path for them. The new path is pushed to clients through {@code notifier}
     * (→ {@code SyncService.notifySendSyncBaseItem}) so it rides the normal TickInfo channel; clients
     * never replan themselves, which keeps server and prediction in sync.
     *
     * <p>Must be called after {@link #tick} so this tick's movement and crowded-state are settled.
     */
    public void replanStuckItems(Consumer<SyncBaseItem> notifier) {
        syncItemContainerService.iterateOverBaseItemsIdOrdered(syncBaseItem -> {
            AbstractSyncPhysical physical = syncBaseItem.getAbstractSyncPhysical();
            if (!physical.canMove()) {
                return;
            }
            SyncPhysicalMovable movable = (SyncPhysicalMovable) physical;
            if (!movable.detectStuck()) {
                return;
            }
            if (movable.isReplanBudgetExhausted()) {
                // Goal unreachable after repeated tries — stop instead of thrashing A* forever.
                // This is the end of the line for a unit the player will describe as "stuck", and
                // until this line existed it was the only outcome in the game that produced no
                // record at all: five hours of PROD logs at WARNING held not one pathing entry
                // while units were visibly giving up. Everything a reader needs to decide the next
                // incident goes on one line — where it stood, where it wanted to go, and what was
                // next to it — because the alternative is reconstructing it from the source again.
                logger.warning("[PathingStuck] gave up" + describe(syncBaseItem, movable));
                // stopUnreachable, not stop: plain stop() clears destinationUnreachable, and the
                // ability that owns this job reads exactly that flag to tell "the movement layer
                // gave up" from "I arrived and drifted". Without it the ability re-issued the job
                // in the same tick and the whole cycle ran again, forever, every 6.0 s.
                movable.stopUnreachable();
                notifier.accept(syncBaseItem);
                return;
            }
            DecimalPosition destination = movable.getFinalDestination();
            if (destination == null) {
                return;
            }
            if (isNextToPlants(movable)) {
                movable.openPlantPassage();
            }
            try {
                List<DecimalPosition> oldWay = movable.getPath() != null ? movable.getPath().getWayPositions() : null;
                SimplePath newPath = setupPathToDestination(movable.getPosition(),
                        physical.getRadius(),
                        physical.getTerrainType(),
                        physical.getTerrainType(),
                        destination,
                        0);
                if (oldWay != null && oldWay.equals(newPath.getWayPositions()) && movable.movedSinceLastReplan()) {
                    // A replan that returns the path the unit is already stuck on cannot free it.
                    // Worth a line of its own — it is the difference between "the route is genuinely
                    // blocked" and "the replan is a no-op", which look identical from the outside
                    // and need opposite fixes.
                    //
                    // Only when the unit actually moved in between. A* is deterministic, so
                    // replanning from an unchanged position necessarily yields the identical path;
                    // that is arithmetic, not a finding. Without this guard the first day of logs
                    // was 166 such lines against 23 informative ones, and the noise was mine.
                    logger.warning("[PathingStuck] replan returned the identical path"
                            + describe(syncBaseItem, movable));
                }
                movable.setReplanPath(newPath);
                notifier.accept(syncBaseItem);
            } catch (Throwable t) {
                logger.log(Level.WARNING, "Stuck replan failed for item " + syncBaseItem.getId() + ": " + t.getMessage(), t);
                // Same reason as above: a replan that throws (PathFindingNotFreeException, say) is
                // a give-up too, and re-issuing the job would only throw again.
                movable.stopUnreachable();
                notifier.accept(syncBaseItem);
            }
        });
    }

    private void calculateItemVelocity() {
        ItemVelocityCalculator itemVelocityCalculator = new ItemVelocityCalculator(syncItemContainerService, terrainService.getTerrainAnalyzer());
        syncItemContainerService.iterateOverBaseItemsIdOrdered(syncBaseItem -> itemVelocityCalculator.analyse(syncBaseItem.getAbstractSyncPhysical()));
        itemVelocityCalculator.calculateVelocity();
    }

    private void setupPreferredVelocity() {
        syncItemContainerService.iterateOverBaseItemsIdOrdered(syncBaseItem -> {
            if (!syncBaseItem.getAbstractSyncPhysical().canMove()) {
                return;
            }
            syncBaseItem.getSyncPhysicalMovable().setupPreferredVelocity();
        });
    }

    private void implementPosition() {
        syncItemContainerService.iterateOverBaseItemsIdOrdered(syncBaseItem -> {
            AbstractSyncPhysical abstractSyncPhysical = syncBaseItem.getAbstractSyncPhysical();
            if (!abstractSyncPhysical.canMove()) {
                return;
            }
            ((SyncPhysicalMovable) abstractSyncPhysical).implementPosition();
        });
    }


    private void checkDestination(boolean master) {
        syncItemContainerService.iterateOverBaseItemsIdOrdered(syncBaseItem -> {
            if (!syncBaseItem.getAbstractSyncPhysical().canMove()) {
                return;
            }
            ((SyncPhysicalMovable) syncBaseItem.getAbstractSyncPhysical()).stopIfDestinationReached(master);
        });
    }

    private void finalization() {
        syncItemContainerService.iterateOverBaseItemsIdOrdered(syncBaseItem -> {
            if (!syncBaseItem.getAbstractSyncPhysical().canMove()) {
                return;
            }

            syncBaseItem.getSyncPhysicalMovable().finalization();
        });
    }

    private static class GroupPath {
        private final DecimalPosition start;
        private final double radius;
        private final TerrainType terrainType;
        private final TerrainType targetTerrainType;
        private final DecimalPosition destination;
        private final double totalRangeOtherTerrain;
        private final SimplePath path;

        GroupPath(DecimalPosition start, double radius, TerrainType terrainType, TerrainType targetTerrainType, DecimalPosition destination, double totalRangeOtherTerrain, SimplePath path) {
            this.start = start;
            this.radius = radius;
            this.terrainType = terrainType;
            this.targetTerrainType = targetTerrainType;
            this.destination = destination;
            this.totalRangeOtherTerrain = totalRangeOtherTerrain;
            this.path = path;
        }

        boolean matches(double radius, TerrainType terrainType, TerrainType targetTerrainType, DecimalPosition destination, double totalRangeOtherTerrain) {
            return this.radius == radius
                    && this.terrainType == terrainType
                    && this.targetTerrainType == targetTerrainType
                    && this.destination.equals(destination)
                    && this.totalRangeOtherTerrain == totalRangeOtherTerrain;
        }
    }
}
