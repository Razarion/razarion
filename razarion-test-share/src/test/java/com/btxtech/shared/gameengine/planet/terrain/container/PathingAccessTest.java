package com.btxtech.shared.gameengine.planet.terrain.container;

import com.btxtech.shared.datatypes.Circle2D;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.planet.gui.userobject.InstanceStringGenerator;
import com.btxtech.shared.gameengine.planet.gui.userobject.MouseMoveCallback;
import com.btxtech.shared.gameengine.planet.gui.userobject.PositionMarker;
import com.btxtech.shared.gameengine.planet.gui.userobject.TestCaseGenerator;
import com.btxtech.shared.gameengine.planet.pathing.AStarBaseTest;
import javafx.scene.paint.Color;
import org.junit.Assert;
import org.junit.Test;

/**
 * Created by Beat
 * on 14.02.2018.
 */
public class PathingAccessTest extends AStarBaseTest {

    @Test
    public void land1() {
        Assert.assertTrue(testCase(new DecimalPosition(30.667, 16.000), 5.0, TerrainType.LAND));
    }

    @Test
    public void land2() {
        Assert.assertFalse(testCase(new DecimalPosition(156, 66), 5.0, TerrainType.LAND));
    }

    @Test
    public void land3() {
        Assert.assertTrue(testCase(new DecimalPosition(144.667, 99.000), 5.0, TerrainType.LAND));
    }

    @Test
    public void land4() {
        Assert.assertFalse(testCase(new DecimalPosition(202.667, 149.333), 5.0, TerrainType.LAND));
    }

    @Test
    public void water1() {
        Assert.assertTrue(testCase(new DecimalPosition(190.667, 156.667), 5.0, TerrainType.WATER));
    }

    @Test
    public void water2() {
        Assert.assertFalse(testCase(new DecimalPosition(163.667, 134.667), 5.0, TerrainType.WATER));
    }

    @Test
    public void water3() {
        Assert.assertFalse(testCase(new DecimalPosition(190.333, 109.667), 5.0, TerrainType.WATER));
    }

    @Test
    public void water4() {
        Assert.assertFalse(testCase(new DecimalPosition(185.333, 125.000), 5.0, TerrainType.WATER));
    }

    @Test
    public void water5() {
        Assert.assertTrue(testCase(new DecimalPosition(194.667, 129.000), 5.0, TerrainType.WATER));
    }

    // getObstacles: TerrainObjectAvoidanceTest on today's map. The slope segments this class expected (generated on
    // the test height map replaced on 2026-05-21) are gone: obstacles are terrain objects now, slopes blocked nodes.

    @Test
    public void generateTestCase() {
        double radius = 5;
        TerrainType terrainType = TerrainType.WATER;
        showDisplay(new MouseMoveCallback().setCallback(position -> {
            if (testCase(position, radius, terrainType)) {
                return new Object[]{new PositionMarker().addCircleColor(new Circle2D(position, radius), Color.GREENYELLOW)};
            } else {
                return new Object[]{new PositionMarker().addCircleColor(new Circle2D(position, radius), Color.RED)};
            }
        }), new TestCaseGenerator().setTestCaseName("water").setTestGeneratorCallback((position, body) -> {
            if (testCase(position, radius, terrainType)) {
                body.appendLine("Assert.assertTrue(testCase(" + InstanceStringGenerator.generate(position) + ", " + radius + ", " + InstanceStringGenerator.generate(terrainType) + "));");
            } else {
                body.appendLine("Assert.assertFalse(testCase(" + InstanceStringGenerator.generate(position) + ", " + radius + ", " + InstanceStringGenerator.generate(terrainType) + "));");
            }
        }));
    }

    private boolean testCase(DecimalPosition position, double radius, TerrainType terrainType) {
        return getTerrainService().getTerrainAnalyzer().isTerrainTypeAllowed(terrainType, position, radius);
    }

}