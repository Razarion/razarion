package com.btxtech.shared.gameengine.planet.terrain.container;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.gameengine.planet.pathing.AStarContext;
import com.btxtech.shared.gameengine.planet.terrain.TerrainUtil;

import java.util.function.Consumer;

/**
 * Created by Beat
 * on 11.07.2017.
 */
public class PathingNodeWrapper {
    private final TerrainType terrainType;
    private final Index nodeIndex;
    private final TerrainAnalyzer terrainAnalyzer;

    public PathingNodeWrapper(Index nodeIndex, TerrainType terrainType, TerrainAnalyzer terrainAnalyzer) {
        this.terrainType = terrainType;
        this.nodeIndex = nodeIndex;
        this.terrainAnalyzer = terrainAnalyzer;
    }

    public boolean isFree(TerrainType terrainType) {
        return TerrainType.isAllowed(this.terrainType, terrainType);
    }

    public double getDistance(PathingNodeWrapper other) {
        return getCenter().getDistance(other.getCenter());
    }

    public DecimalPosition getCenter() {
        return TerrainUtil.nodeIndexToTerrainPosition(nodeIndex)
                .add(TerrainUtil.NODE_SIZE / 2.0, TerrainUtil.NODE_SIZE / 2.0);
    }

    public void provideNorthSuccessors(AStarContext aStarContext, Consumer<PathingNodeWrapper> northNodeHandler) {
        provideSuccessors(aStarContext, new Index(0, 1), checkScopeAdapter(aStarContext, northNodeHandler));
    }

    public void provideEastSuccessors(AStarContext aStarContext, Consumer<PathingNodeWrapper> eastNodeHandler) {
        provideSuccessors(aStarContext, new Index(1, 0), checkScopeAdapter(aStarContext, eastNodeHandler));
    }

    public void provideSouthSuccessors(AStarContext aStarContext, Consumer<PathingNodeWrapper> southNodeHandler) {
        provideSuccessors(aStarContext, new Index(0, -1), checkScopeAdapter(aStarContext, southNodeHandler));
    }

    public void provideWestSuccessors(AStarContext aStarContext, Consumer<PathingNodeWrapper> westNodeHandler) {
        provideSuccessors(aStarContext, new Index(-1, 0), checkScopeAdapter(aStarContext, westNodeHandler));
    }

    private void provideSuccessors(AStarContext aStarContext, Index direction, Consumer<PathingNodeWrapper> northNodeHandler) {
        Index neighborNodeIndex = nodeIndex.add(direction);
        if (!terrainAnalyzer.isNodeInBoundary(neighborNodeIndex)) {
            return;
        }
        TerrainType neighborTerrainType = terrainAnalyzer.getDriveTerrainType(neighborNodeIndex);
        if (aStarContext.isAllowed(neighborTerrainType) || isWayOutOfForeignGround(aStarContext, neighborNodeIndex)) {
            northNodeHandler.accept(new PathingNodeWrapper(neighborNodeIndex, neighborTerrainType, terrainAnalyzer));
        }
    }

    /**
     * A unit the crowd pushed into ground it may not drive on (a slope: ORCA does not know blocked
     * nodes) stands in such a node, and its neighbours inside are such nodes too: A* had no node to
     * start from and threw "bestFitNode == null" (local test 2026-12-06, a Viper pushed into a slope -
     * of the twelve Vipers of a group move only two drove off). From inside foreign ground, a stuck
     * unit's way out leads through it, as far as the escape distance reaches - the unit is there
     * already. Once on its own ground, the usual rules apply.
     */
    private boolean isWayOutOfForeignGround(AStarContext aStarContext, Index neighborNodeIndex) {
        if (!aStarContext.isStartStuck() || aStarContext.isAllowed(terrainType)) {
            return false;
        }
        DecimalPosition neighborCenter = TerrainUtil.nodeIndexToTerrainPosition(neighborNodeIndex)
                .add(TerrainUtil.NODE_SIZE / 2.0, TerrainUtil.NODE_SIZE / 2.0);
        return neighborCenter.getDistance(aStarContext.getStartPosition()) < aStarContext.getMaxStuckDistance();
    }

    public Index getNodeIndex() {
        return nodeIndex;
    }

    private Consumer<PathingNodeWrapper> checkScopeAdapter(AStarContext aStarContext, Consumer<PathingNodeWrapper> northNodeHandler) {
        return pathingNodeWrapper -> {
            if (aStarContext.isStartStuck()) {
                double distance = pathingNodeWrapper.getCenter().getDistance(aStarContext.getStartPosition());
                if (distance < aStarContext.getMaxStuckDistance()) {
                    northNodeHandler.accept(pathingNodeWrapper);
                }
            }
            if (!pathingNodeWrapper.isStuck(aStarContext)) {
                northNodeHandler.accept(pathingNodeWrapper);
            }
        };
    }

    public boolean isStuck(AStarContext aStarContext) {
        // Buildings are not in the (terrain-only) PassabilityGrid; they are overlaid here so A*
        // routes around them instead of leaving units stuck for ORCA to resolve.
        if (aStarContext.isBuildingBlocked(nodeIndex)) {
            return true;
        }
        if (aStarContext.getPassabilityGrid() != null) {
            return !aStarContext.getPassabilityGrid().isPassable(nodeIndex);
        }
        // No grid (DestinationFinder mode) → cell-only check, footprint scope is the
        // grid's concern.
        return !aStarContext.isAllowed(terrainType);
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (o == null || getClass() != o.getClass()) {
            return false;
        }

        PathingNodeWrapper other = (PathingNodeWrapper) o;
        return nodeIndex.equals(other.nodeIndex);
    }

    /**
     * Not Index.hashCode() (31 * x + y): on the node grid that repeats every 31 columns, and the closed
     * and open lists of A* - tens of thousands of neighbouring nodes - ended up in long bucket chains.
     */
    @Override
    public int hashCode() {
        return nodeIndex.getX() * 0x9E3779B1 + nodeIndex.getY();
    }

    @Override
    public String toString() {
        return "PathingNodeWrapper{" +
                "nodeIndex=" + nodeIndex + '}';
    }
}
