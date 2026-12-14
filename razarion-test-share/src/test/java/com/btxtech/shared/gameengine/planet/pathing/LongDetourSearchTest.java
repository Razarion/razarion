package com.btxtech.shared.gameengine.planet.pathing;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.dto.TerrainObjectConfig;
import com.btxtech.shared.dto.TerrainObjectPosition;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.planet.GameTestHelper;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.terrain.DaggerTerrainServiceTestBase;
import com.btxtech.shared.gameengine.planet.terrain.TerrainUtil;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.system.debugtool.DebugHelperStatic;
import org.junit.Assert;
import org.junit.Before;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

/**
 * Long ways around an obstacle, planned in the browser worker on a phone.
 * <p>
 * PROD 13.12.2026 (Hawk-36): an attack order for 9 Vipers on a Badger 530 m away. The worker searched each
 * Viper's way on its own, 3.1-4.1 s each ([SlowPath], 100 000 closed nodes, short of the target), 33 s in
 * all, and once more for the same group. The worker's world stood 40 s behind the server: the Vipers died
 * at the Badger while the player still saw them far away. The search runs the same on the server (JVM, ~1
 * µs a node here, about 35 times that in the worker on a phone).
 */
public class LongDetourSearchTest extends DaggerTerrainServiceTestBase {
    private static final DecimalPosition START = new DecimalPosition(100, 400);
    private static final DecimalPosition DESTINATION = new DecimalPosition(400, 250);
    private static final double RADIUS = 1.0;

    @Before
    public void before() {
        List<TerrainObjectConfig> configs = new ArrayList<>();
        configs.add(new TerrainObjectConfig().id(1).radius(10));
        PlanetConfig planetConfig = FallbackConfig.setupPlanetConfig();
        planetConfig.setSize(new DecimalPosition(640, 640));
        List<TerrainObjectPosition> positions = new ArrayList<>();
        // A wall across the planet with a way round in the east, and a wall going south from its end
        for (int x = 0; x <= 560; x += 15) {
            positions.add(new TerrainObjectPosition().terrainObjectConfigId(1).position(new DecimalPosition(x, 320)));
        }
        for (int y = 320; y >= 150; y -= 15) {
            positions.add(new TerrainObjectPosition().terrainObjectConfigId(1).position(new DecimalPosition(560, y)));
        }
        setupTerrainTypeService(null, configs, planetConfig, positions, null, null);
    }

    @Test
    public void aLongWayRoundClosesFewNodes() {
        SimplePath path = getPathingService().setupPathToDestination(unit(START), DESTINATION);
        int closed = DebugHelperStatic.getLastAStar().getCloseListSize();
        // The exact search closed 78 319 nodes for a way of 590 m
        Assert.assertTrue("closed " + closed, closed < 25000);
        Assert.assertFalse(path.isShortOfDestination());
        Assert.assertTrue("ends at " + last(path), last(path).getDistance(DESTINATION) < 1);
        Assert.assertTrue("length " + length(START, path), length(START, path) < 590 * 1.05);
    }

    @Test
    public void aGroupSearchesTheLongWayOnce() {
        List<SyncBaseItem> group = new ArrayList<>();
        for (int x = -1; x <= 1; x++) {
            for (int y = -1; y <= 1; y++) {
                group.add(unit(START.add(x * 4, y * 4)));
            }
        }
        int alone = 0;
        for (SyncBaseItem unit : group) {
            getPathingService().setupPathToDestination(unit, DESTINATION);
            alone += DebugHelperStatic.getLastAStar().getCloseListSize();
        }

        int together = 0;
        List<SimplePath> paths = new ArrayList<>();
        getPathingService().beginGroupOrder();
        try {
            for (SyncBaseItem unit : group) {
                paths.add(getPathingService().setupPathToDestination(unit, DESTINATION));
                together += DebugHelperStatic.getLastAStar().getCloseListSize();
            }
        } finally {
            getPathingService().endGroupOrder();
        }

        Assert.assertTrue("alone " + alone + " together " + together, together * 4 < alone);
        PassabilityGrid.Grid grid = getPassabilityGrid().getOrBuild(TerrainType.LAND, PassabilityGrid.bucketRadius(RADIUS + PathingService.RADIUS_GROW));
        for (int i = 0; i < group.size(); i++) {
            DecimalPosition start = group.get(i).getAbstractSyncPhysical().getPosition();
            SimplePath path = paths.get(i);
            Assert.assertTrue("ends at " + last(path), last(path).getDistance(DESTINATION) < 1);
            Assert.assertTrue("starts at its unit: " + path.getWayPositions().get(0), path.getWayPositions().get(0).getDistance(start) < 3);
            Assert.assertTrue("no detour: " + length(start, path), length(start, path) < 590 * 1.1);
            for (DecimalPosition wayPosition : path.getWayPositions()) {
                Assert.assertTrue("passable " + wayPosition, grid.isPassable(TerrainUtil.terrainPositionToNodeIndex(wayPosition)));
            }
        }
    }

    @Test
    public void outsideAGroupOrderEveryUnitSearchesItself() {
        getPathingService().setupPathToDestination(unit(START), DESTINATION);
        getPathingService().setupPathToDestination(unit(START.add(4, 0)), DESTINATION);
        Assert.assertTrue(DebugHelperStatic.getLastAStar().getCloseListSize() > 5000);
    }

    private SyncBaseItem unit(DecimalPosition position) {
        return GameTestHelper.createMockSyncBaseItem(RADIUS, TerrainType.LAND, position, getSyncItemContainerService());
    }

    private static DecimalPosition last(SimplePath path) {
        return path.getWayPositions().get(path.getWayPositions().size() - 1);
    }

    private static double length(DecimalPosition start, SimplePath path) {
        double length = 0;
        DecimalPosition last = start;
        for (DecimalPosition wayPosition : path.getWayPositions()) {
            length += last.getDistance(wayPosition);
            last = wayPosition;
        }
        return length;
    }
}
