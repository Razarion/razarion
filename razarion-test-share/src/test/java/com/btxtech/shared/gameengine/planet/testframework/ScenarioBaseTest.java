package com.btxtech.shared.gameengine.planet.testframework;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.datatypes.Vertex;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.dto.TerrainObjectConfig;
import com.btxtech.shared.dto.TerrainObjectPosition;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncPhysicalMovable;
import com.btxtech.shared.gameengine.planet.terrain.DaggerTerrainServiceTestBase;
import com.btxtech.shared.mock.TestNativeTerrainShapeAccess;
import org.junit.Assert;
import org.junit.Before;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Move scenarios on level land, server and browser side by side.
 * <p>
 * Every scenario runs in a {@link LinkedGame} - by default a regular worker and no latency - and
 * has to hold:
 * <ul>
 * <li>every unit with a goal stops within its goal's tolerance and did not give up</li>
 * <li>no two units stand inside each other at the end</li>
 * <li>what the player sees does not jump: no server correction over {@link #MAX_JUMP} m, and the
 * worker's unit never more than {@link #MAX_GAP} m from the server's (the [SyncSnap] threshold)</li>
 * </ul>
 * Until 2026-12-22 each scenario was compared with a recorded run instead, see {@link Scenario}.
 * <p>
 * The ground is level (0.5 m) everywhere: the bundled height map repeats itself on this 5120 m
 * planet, and since it was replaced on 2026-05-21 the start points lay on slopes and in water. The
 * obstacles are terrain objects of radius 1.5, 5 and 10 - they were declared here all along but only
 * reach the world since 2026-12-22.
 * <p>
 * Created by Beat on 12.04.2018.
 */
public class ScenarioBaseTest extends DaggerTerrainServiceTestBase {
    private static final long MAX_MILLIS = 100_000;
    protected static final double MAX_JUMP = 1.0;
    static final double MAX_GAP = 3.0;
    /** How far two units may stand inside each other at the end - ORCA lets them touch a little. */
    static final double MAX_OVERLAP = 0.5;
    protected final List<TerrainObjectPosition> terrainObjectPositions = Arrays.asList(
            new TerrainObjectPosition().id(1).terrainObjectConfigId(1).scale(new Vertex(1, 1, 1)).position(new DecimalPosition(340, 140)),
            new TerrainObjectPosition().id(2).terrainObjectConfigId(1).scale(new Vertex(2, 2, 2)).position(new DecimalPosition(344, 95)),
            new TerrainObjectPosition().id(3).terrainObjectConfigId(2).scale(new Vertex(1, 1, 1)).position(new DecimalPosition(362, 65)),
            new TerrainObjectPosition().id(4).terrainObjectConfigId(2).scale(new Vertex(1, 1, 1)).position(new DecimalPosition(368, 21)),
            new TerrainObjectPosition().id(5).terrainObjectConfigId(3).scale(new Vertex(1, 1, 1)).position(new DecimalPosition(400, 55)),
            new TerrainObjectPosition().id(6).terrainObjectConfigId(3).scale(new Vertex(1, 1, 1)).position(new DecimalPosition(420, 115)),
            new TerrainObjectPosition().id(7).terrainObjectConfigId(3).scale(new Vertex(0.5, 0.5, 0.5)).position(new DecimalPosition(450, 75)));
    private DaggerSlaveEmulator slave;

    @Before
    public void before() {
        List<TerrainObjectConfig> terrainObjectConfigs = new ArrayList<>();
        terrainObjectConfigs.add(new TerrainObjectConfig().id(1).radius(1.5));
        terrainObjectConfigs.add(new TerrainObjectConfig().id(2).radius(5));
        terrainObjectConfigs.add(new TerrainObjectConfig().id(3).radius(10));

        PlanetConfig planetConfig = FallbackConfig.setupPlanetConfig();
        planetConfig.setSize(new DecimalPosition(5120, 512));
        setupTerrainTypeService(null, terrainObjectConfigs, planetConfig, terrainObjectPositions, null, null);
    }

    @Override
    protected void onTerrainSetup(TestNativeTerrainShapeAccess terrainShapeAccess) {
        terrainShapeAccess.useFlatGround(0.5);
        // setupTerrainTypeService takes them as a parameter but does not hand them on - tests built on that
        // (AStarBaseTest, LongDetourSearchTest) are tuned to a world without them
        terrainShapeAccess.setTerrainObjectPositions(terrainObjectPositions);
    }

    protected SyncReport testScenario(Scenario scenario) {
        return testScenario(scenario, NetworkProfile.instant(), WorkerTickProfile.regular(), MAX_JUMP);
    }

    /**
     * @param maxJump the largest server correction allowed; Double.MAX_VALUE to measure only
     */
    protected SyncReport testScenario(Scenario scenario, NetworkProfile network, WorkerTickProfile worker, double maxJump) {
        LinkedGame linkedGame = startLinkedGame(scenario, network, worker);
        boolean done = linkedGame.runUntil(() -> !isBaseServiceActive() && !isPathingServiceMoving(), MAX_MILLIS);
        // The worker gets the last tick infos
        linkedGame.runMillis(1000);
        SyncReport report = linkedGame.getReport();
        System.out.println("### " + getClass().getSimpleName() + " " + network + ", " + worker + ": " + report);

        Assert.assertTrue("still moving after " + MAX_MILLIS / 1000 + " s", done);
        assertGoals(scenario);
        assertNoOverlap(scenario);
        Assert.assertTrue("server corrections over " + maxJump + " m: " + report, report.maxJump() <= maxJump);
        if (maxJump <= MAX_JUMP) {
            Assert.assertTrue("worker apart from server: " + report, report.maxGap() <= MAX_GAP);
        }
        return report;
    }

    /**
     * Creates the scenario's items on the server and connects a browser of their owner.
     */
    protected LinkedGame startLinkedGame(Scenario scenario, NetworkProfile network, WorkerTickProfile worker) {
        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBase1 = getBaseItemService().createHumanBase(0, userContext.getLevelId(), java.util.Collections.emptyMap(), userContext.getUserId(), userContext.getName());
        playerBase1.setResources(Double.MAX_VALUE);
        scenario.setup(playerBase1, getItemTypeService(), getBaseItemService(), getPathingService());
        scenario.createSyncItems();

        slave = new DaggerSlaveEmulator();
        slave.connectToMaster(userContext, this, terrain -> {
            terrain.useFlatGround(0.5);
            terrain.setTerrainObjectPositions(terrainObjectPositions);
        });
        return new LinkedGame(this, slave).network(network, network).worker(worker);
    }

    public DaggerSlaveEmulator getSlave() {
        return slave;
    }

    private void assertGoals(Scenario scenario) {
        StringBuilder failed = new StringBuilder();
        for (Scenario.Goal goal : scenario.getGoals()) {
            SyncPhysicalMovable movable = goal.syncBaseItem().getSyncPhysicalMovable();
            double remaining = movable.getPosition().getDistance(goal.destination());
            int groupSize = (int) scenario.getGoals().stream().filter(other -> other.destination().equals(goal.destination())).count();
            double tolerance = goal.tolerance(groupSize);
            if (movable.isDestinationUnreachable() || remaining > tolerance) {
                failed.append(System.lineSeparator()).append("  unit ").append(goal.syncBaseItem().getId())
                        .append(" at ").append(movable.getPosition()).append(" remaining ").append(String.format("%.1f", remaining))
                        .append(" tolerance ").append(String.format("%.1f", tolerance))
                        .append(movable.isDestinationUnreachable() ? " GAVE UP" : "");
            }
        }
        Assert.assertEquals("did not reach the goal:" + failed, 0, failed.length());
    }

    private void assertNoOverlap(Scenario scenario) {
        List<SyncBaseItem> items = scenario.getCreatedSyncBaseItems();
        for (int a = 0; a < items.size(); a++) {
            for (int b = a + 1; b < items.size(); b++) {
                SyncBaseItem itemA = items.get(a);
                SyncBaseItem itemB = items.get(b);
                double footprint = itemA.getAbstractSyncPhysical().getRadius() + itemB.getAbstractSyncPhysical().getRadius();
                double distance = itemA.getAbstractSyncPhysical().getPosition().getDistance(itemB.getAbstractSyncPhysical().getPosition());
                Assert.assertTrue("units " + itemA.getId() + " and " + itemB.getId() + " " + String.format("%.2f", distance)
                        + " apart, footprint " + footprint, distance >= footprint - MAX_OVERLAP);
            }
        }
    }
}
