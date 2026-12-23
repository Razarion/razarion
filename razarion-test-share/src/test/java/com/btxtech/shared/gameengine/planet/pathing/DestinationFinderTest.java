package com.btxtech.shared.gameengine.planet.pathing;

import com.btxtech.shared.datatypes.Circle2D;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.gameengine.planet.terrain.container.PathingNodeWrapper;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainAnalyzer;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.utils.GeometricUtil;
import org.junit.Assert;
import org.junit.Test;

import java.util.List;

import static com.btxtech.shared.gameengine.planet.terrain.TerrainUtil.NODE_SIZE;

/**
 * DestinationFinder: a destination on the unit's own ground where the unit does not fit - too near a
 * slope, a shore - is moved to a node nearby where it does (PathingService#setupPathToDestination).
 * <p>
 * Cases on the test height map of 2026-05-21 (2026-12-23). The 25 clicked cases this class held were
 * generated in 2017 on the map before; the spots they clicked are other ground today.
 */
public class DestinationFinderTest extends AStarBaseTest {
    private static final double RADIUS = 3;
    /** The unit fits within a few nodes of where it was sent. */
    private static final double MAX_MOVE = RADIUS + 3;

    @Test
    public void landFree() {
        DecimalPosition destination = new DecimalPosition(100.3, 86.7);
        DecimalPosition corrected = find(destination, TerrainType.LAND);
        Assert.assertEquals(getTerrainService().getTerrainAnalyzer().getPathingNodeWrapper(destination).getCenter(), corrected);
    }

    /** North of the blocked ring around (160, 42), on its edge. */
    @Test
    public void landBesideBlocked() {
        assertMovedToFit(lastNodeOf(TerrainType.LAND, new Index(160, 90), new Index(0, -1)), TerrainType.LAND);
    }

    /** On the west shore of the lake. */
    @Test
    public void landAtTheShore() {
        assertMovedToFit(lastNodeOf(TerrainType.LAND, new Index(140, 168), new Index(1, 0)), TerrainType.LAND);
    }

    /** In the water at the west shore of the lake. */
    @Test
    public void waterAtTheShore() {
        assertMovedToFit(lastNodeOf(TerrainType.WATER, new Index(200, 168), new Index(-1, 0)), TerrainType.WATER);
    }

    private void assertMovedToFit(Index destinationNode, TerrainType terrainType) {
        DecimalPosition destination = new DecimalPosition((destinationNode.getX() + 0.5) * NODE_SIZE, (destinationNode.getY() + 0.5) * NODE_SIZE);
        Assert.assertFalse("the unit fits at " + destination + " already", fits(destinationNode, terrainType));
        DecimalPosition corrected = find(destination, terrainType);
        Index correctedNode = getTerrainService().getTerrainAnalyzer().getPathingNodeWrapper(corrected).getNodeIndex();
        Assert.assertTrue("does not fit at " + corrected, fits(correctedNode, terrainType));
        Assert.assertTrue(destination + " moved to " + corrected, destination.getDistance(corrected) <= MAX_MOVE);
    }

    /** Walks from start in steps of direction while the ground is terrainType: the last such node. */
    private Index lastNodeOf(TerrainType terrainType, Index start, Index direction) {
        TerrainAnalyzer terrainAnalyzer = getTerrainService().getTerrainAnalyzer();
        Assert.assertEquals("start " + start, terrainType, terrainAnalyzer.getDriveTerrainType(start));
        Index node = start;
        for (int i = 0; i < 200; i++) {
            Index next = node.add(direction);
            if (terrainAnalyzer.getDriveTerrainType(next) != terrainType) {
                return node;
            }
            node = next;
        }
        throw new AssertionError("no end of " + terrainType + " from " + start);
    }

    private boolean fits(Index node, TerrainType terrainType) {
        for (Index index : scope()) {
            if (!getTerrainService().getTerrainAnalyzer().isDriveTerrainTypeAllowed(terrainType, node.add(index))) {
                return false;
            }
        }
        return true;
    }

    private DecimalPosition find(DecimalPosition destination, TerrainType terrainType) {
        PathingNodeWrapper destinationNode = getTerrainService().getTerrainAnalyzer().getPathingNodeWrapper(destination);
        DestinationFinder destinationFinder = new DestinationFinder(destination, destinationNode, terrainType, scope(), getTerrainService().getTerrainAnalyzer());
        return destinationFinder.find().getCenter();
    }

    private static List<Index> scope() {
        return GeometricUtil.rasterizeCircle(new Circle2D(DecimalPosition.NULL, RADIUS), (int) NODE_SIZE);
    }
}
