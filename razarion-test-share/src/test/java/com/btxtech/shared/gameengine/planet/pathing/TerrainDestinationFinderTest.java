package com.btxtech.shared.gameengine.planet.pathing;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.planet.terrain.container.PathingNodeWrapper;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import org.junit.Assert;
import org.junit.Test;

/**
 * TerrainDestinationFinder: a target on other ground - a land unit attacking a ship, a ship a harvester -
 * gives the unit the nearest spot on its own ground within reach of the target
 * (PathingService#setupPathToDestination).
 * <p>
 * Cases on the test height map of 2026-05-21 (2026-12-23), checked against a scan of the ground in steps
 * of half a metre. The 24 clicked cases this class held were generated in 2017 on the map before; the
 * spots they clicked are other ground today.
 */
public class TerrainDestinationFinderTest extends AStarBaseTest {
    private static final double RADIUS = 4;
    private static final double DISTANCE = 18;
    /** The finder works in nodes, the scan in half metres. */
    private static final double TOLERANCE = 1.5;

    @Test
    public void landOnLand() {
        DecimalPosition destination = new DecimalPosition(100, 86);
        PathingNodeWrapper found = find(destination, TerrainType.LAND);
        Assert.assertNotNull(found);
        Assert.assertTrue("found " + found.getCenter(), found.getCenter().getDistance(destination) <= 1);
    }

    /** A land unit and a ship near the west shore of the lake: the nearest spot on the shore. */
    @Test
    public void landToWater() {
        assertNearestReachable(new DecimalPosition(170, 168), TerrainType.LAND);
    }

    /** A ship and a land unit near the west shore of the lake: the nearest spot in the water. */
    @Test
    public void waterToLand() {
        assertNearestReachable(new DecimalPosition(155, 168), TerrainType.WATER);
    }

    /** A ship in the middle of the lake, more than 18 m from every shore: out of a land unit's reach. */
    @Test
    public void landToWaterOutOfReach() {
        Assert.assertNull(find(new DecimalPosition(208, 170), TerrainType.LAND));
    }

    private void assertNearestReachable(DecimalPosition destination, TerrainType terrainType) {
        PathingNodeWrapper found = find(destination, terrainType);
        Assert.assertNotNull("nothing found for " + destination, found);
        DecimalPosition position = found.getCenter();
        Assert.assertTrue(terrainType + " expected at " + position, getTerrainService().getTerrainAnalyzer().isTerrainTypeAllowed(terrainType, position, RADIUS));
        double distance = position.getDistance(destination);
        Assert.assertTrue(position + " is " + distance + " m away", distance <= DISTANCE);
        double nearest = nearestByScan(destination, terrainType);
        Assert.assertTrue(position + " is " + distance + " m away, the scan found " + nearest + " m", distance <= nearest + TOLERANCE);
    }

    private double nearestByScan(DecimalPosition destination, TerrainType terrainType) {
        double nearest = Double.MAX_VALUE;
        for (double x = destination.getX() - DISTANCE; x <= destination.getX() + DISTANCE; x += 0.5) {
            for (double y = destination.getY() - DISTANCE; y <= destination.getY() + DISTANCE; y += 0.5) {
                DecimalPosition position = new DecimalPosition(x, y);
                double distance = position.getDistance(destination);
                if (distance < nearest && getTerrainService().getTerrainAnalyzer().isTerrainTypeAllowed(terrainType, position, RADIUS)) {
                    nearest = distance;
                }
            }
        }
        return nearest;
    }

    private PathingNodeWrapper find(DecimalPosition destination, TerrainType terrainType) {
        TerrainDestinationFinder terrainDestinationFinder = new TerrainDestinationFinder(destination, DISTANCE, RADIUS, terrainType, getTerrainService().getTerrainAnalyzer());
        terrainDestinationFinder.find();
        return terrainDestinationFinder.getReachableNode();
    }
}
