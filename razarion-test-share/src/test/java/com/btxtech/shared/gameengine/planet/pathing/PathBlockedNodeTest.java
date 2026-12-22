package com.btxtech.shared.gameengine.planet.pathing;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.datatypes.Path;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.planet.GameTestHelper;
import com.btxtech.shared.gameengine.planet.terrain.TerrainUtil;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainAnalyzer;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.gameengine.planet.testframework.ScenarioBaseTest;
import org.junit.Assert;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

/**
 * A unit pushed half a node into blocked ground sees none of its way points - the sight test starts in
 * the blocked node. It kept the way point under its body and circled around it for good (local test
 * 2026-12-06, a Viper 0.5 m from its way point at the edge of a slope). The way point it stands on is
 * reached, the next one is current.
 */
public class PathBlockedNodeTest extends ScenarioBaseTest {
    /** Needs the blocked ground of the bundled height map, not the level scenario land. */
    @Override
    protected void onTerrainSetup(com.btxtech.shared.mock.TestNativeTerrainShapeAccess terrainShapeAccess) {
    }


    /**
     * A* let a stuck unit out only through nodes closer than its grown radius - the margin the
     * passability grid keeps around blocked ground. A unit pushed into the blocked ground itself is
     * farther than that from every passable node: A* found no node at all and threw "bestFitNode ==
     * null", and the worker's group move stopped at that unit - of twelve Vipers two drove off (local
     * test 2026-12-06, Viper#1851).
     */
    @Test
    public void unitInBlockedNodeFindsAWayOut() {
        // Blocked ground 141..175 at row 18 of the ScenarioBaseTest terrain, its east border at x 176
        double eastBorder = 176;
        Assert.assertEquals(TerrainType.LAND, getTerrainService().getTerrainAnalyzer().getTerrainType(TerrainUtil.terrainPositionToNodeIndex(new DecimalPosition(eastBorder + 0.5, 18.5))));
        DecimalPosition destination = new DecimalPosition(200, 18.5);
        for (double radius : new double[]{0.5, 1, 2}) {
            for (double depth : new double[]{0.1, 0.6, 1.5}) {
                DecimalPosition inBlocked = new DecimalPosition(eastBorder - depth, 18.5);
                Assert.assertEquals(TerrainType.BLOCKED, getTerrainService().getTerrainAnalyzer().getTerrainType(TerrainUtil.terrainPositionToNodeIndex(inBlocked)));
                SimplePath simplePath = getPathingService().setupPathToDestination(inBlocked, radius, TerrainType.LAND, TerrainType.LAND, destination, 0);
                List<DecimalPosition> way = simplePath.getWayPositions();
                Assert.assertFalse("radius " + radius + " depth " + depth, way.isEmpty());
                Assert.assertTrue("radius " + radius + " depth " + depth + ": " + way, way.get(way.size() - 1).getDistance(destination) < 2);
            }
        }
    }

    private double westEdgeBlockedX() {
        TerrainAnalyzer terrainAnalyzer = getTerrainService().getTerrainAnalyzer();
        // The west edge of the object of radius 10 at 420/115 (ScenarioBaseTest)
        for (double x = 395.5; x < 420; x++) {
            if (terrainAnalyzer.getTerrainType(TerrainUtil.terrainPositionToNodeIndex(new DecimalPosition(x, 115.5))) == TerrainType.BLOCKED) {
                return x - 0.5; // the west border of that node
            }
        }
        throw new AssertionError("no blocked node west of the object");
    }

    @Test
    public void unitInBlockedNodePassesTheWayPointItStandsOn() {
        double radius = 1;
        TerrainAnalyzer terrainAnalyzer = getTerrainService().getTerrainAnalyzer();
        double blockedX = westEdgeBlockedX() + 0.5;
        // A way from the free node next to it away to the west, as A* hands it out from there
        List<DecimalPosition> way = new ArrayList<>();
        for (int i = 1; i <= 10; i++) {
            way.add(new DecimalPosition(blockedX - i, 115.5));
        }
        DecimalPosition inBlocked = way.get(0).add(0.6, 0);
        Assert.assertEquals(TerrainType.BLOCKED, terrainAnalyzer.getTerrainType(TerrainUtil.terrainPositionToNodeIndex(inBlocked)));
        Assert.assertFalse("precondition: no sight from the blocked node", terrainAnalyzer.isInSight(inBlocked, radius, way.get(0), TerrainType.LAND));

        SimplePath simplePath = new SimplePath();
        simplePath.setWayPositions(way);
        Path path = new Path(getTerrainService(), getSyncItemContainerService());
        path.init(simplePath);
        for (int tick = 0; tick < 3; tick++) {
            path.setupCurrentWayPoint(GameTestHelper.createSyncPhysicalMovable(radius, TerrainType.LAND, inBlocked, null, getSyncItemContainerService()));
            Assert.assertEquals("the way point under the unit is passed, and stays passed (tick " + tick + ")", way.get(1), path.getCurrentWayPoint());
        }
    }
}
