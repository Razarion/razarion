package com.btxtech.shared.gameengine.planet.pathing;

import com.btxtech.shared.TestHelper;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.datatypes.Path;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.planet.GameTestHelper;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import org.junit.Assert;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

/**
 * Created by Beat
 * on 03.08.2018.
 */
public class PathTest extends AStarBaseTest {

    /**
     * A straight way over open land (y 86, 2026-12-23 test map). The way point runs ahead of the unit: the
     * farthest one in sight within the look ahead of 40 m, the destination once it is that near. The
     * expected points this test held were generated on the old test height map, before the look ahead.
     */
    @Test
    public void testSimple() {
        DecimalPosition destination = new DecimalPosition(145, 86);
        Path path = setup(new DecimalPosition(75, 86), destination, 2);
        for (int x = 84; x <= 140; x += 8) {
            assertWayPointAhead(path, destination, new DecimalPosition(x, 85));
        }
    }

    /**
     * Round the blocked ring around (160, 42) (2026-12-23 test map): before the corner the destination is out
     * of sight and the way point is a corner of the way, one the unit can see; past the ring it is the
     * destination itself.
     */
    @Test
    public void testCornerSkew() {
        DecimalPosition start = new DecimalPosition(160, 90);
        DecimalPosition destination = new DecimalPosition(160, 6);
        Path path = setup(start, destination, 2);
        path.setupCurrentWayPoint(GameTestHelper.createSyncPhysicalMovable(2, TerrainType.LAND, start, null, getSyncItemContainerService()));
        DecimalPosition corner = path.getCurrentWayPoint();
        Assert.assertNotEquals(destination, corner);
        Assert.assertTrue("corner " + corner + " beside the ring", Math.abs(corner.getX() - 160) > 25);
        Assert.assertTrue("corner " + corner + " in sight", getTerrainService().getTerrainAnalyzer().isInSight(start, 2, corner, TerrainType.LAND));
        assertPath(destination, setup(start, destination, 2), 2, new DecimalPosition(160, 9));
    }

    private Path setup(DecimalPosition start, DecimalPosition target, double radius) {
        SimplePath simplePath = setupPath(radius, TerrainType.LAND, start, target);
        List<DecimalPosition> way = new ArrayList<>();
        way.add(start);
        way.addAll(simplePath.getWayPositions());
        Path path = getTestShareDagger().path();
        path.init(simplePath);
//        showDisplay(simplePath, new MouseMoveCallback() {
//            @Override
//            public Object[] onMouseMove(DecimalPosition position) {
//                path.setupCurrentWayPoint(GameTestHelper.createSyncPhysicalMovable(radius, -9998137, TerrainType.LAND, position, null, null));
//                return new Object[]{new PositionMarker().addCircleColor(new Circle2D(position, radius), Color.PINK).addCircleColor(new Circle2D(path.getCurrentWayPoint(), radius), Color.AQUA)};
//            }
//        }, new TestCaseGenerator().setTestCaseName("landWaterCoast").setTestGeneratorCallback((position, body) -> {
//            path.setupCurrentWayPoint(GameTestHelper.createSyncPhysicalMovable(radius, -9998137, TerrainType.LAND, position, null, null));
//            body.appendLine("assertPath(" + generate(path.getCurrentWayPoint()) + ", path, " + radius + ", " + generate(position) + ");");
//        }));
        return path;
    }

    private void assertWayPointAhead(Path path, DecimalPosition destination, DecimalPosition position) {
        path.setupCurrentWayPoint(GameTestHelper.createSyncPhysicalMovable(2, TerrainType.LAND, position, null, getSyncItemContainerService()));
        DecimalPosition wayPoint = path.getCurrentWayPoint();
        if (position.getDistance(destination) <= 40) {
            TestHelper.assertDecimalPosition("at " + position, destination, wayPoint);
        } else {
            double ahead = position.getDistance(wayPoint);
            Assert.assertTrue("at " + position + " way point " + wayPoint + " " + ahead + " m ahead", ahead > 30 && ahead <= 40);
            Assert.assertTrue("at " + position + " way point " + wayPoint + " out of sight", getTerrainService().getTerrainAnalyzer().isInSight(position, 2, wayPoint, TerrainType.LAND));
        }
    }

    private void assertPath(DecimalPosition expected, Path path, double radius, DecimalPosition inputPosition) {
        path.setupCurrentWayPoint(GameTestHelper.createSyncPhysicalMovable(radius, TerrainType.LAND, inputPosition, null, getSyncItemContainerService()));
        TestHelper.assertDecimalPosition("Unexpected getCurrentWayPoint()", expected, path.getCurrentWayPoint());
    }


}
