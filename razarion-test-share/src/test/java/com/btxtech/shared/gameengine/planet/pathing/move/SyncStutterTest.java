package com.btxtech.shared.gameengine.planet.pathing.move;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.testframework.LinkedGame;
import com.btxtech.shared.gameengine.planet.testframework.NetworkProfile;
import com.btxtech.shared.gameengine.planet.testframework.Scenario;
import com.btxtech.shared.gameengine.planet.testframework.ScenarioBaseTest;
import com.btxtech.shared.gameengine.planet.testframework.SyncReport;
import com.btxtech.shared.gameengine.planet.testframework.WorkerTickProfile;
import org.junit.Assert;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

/**
 * What the player sees of a drive, on a desktop and on a phone in a fight.
 * <p>
 * The player gives the order in the browser; it reaches the server through the network, and the
 * server's tick infos come back the same way ({@link LinkedGame}). Each scenario runs under three
 * conditions and prints a {@link SyncReport} line for each - the numbers are the point, the asserts
 * only guard against getting worse:
 * <ul>
 * <li>desktop: every worker tick, 0 ms network</li>
 * <li>mobile network: every worker tick, 40 ms + up to 120 ms jitter each way</li>
 * <li>phone under load: a quarter of the worker ticks lost, now and then 800 ms, mobile network</li>
 * </ul>
 * Movers are the test type (radius 2, 17 m/s - a Viper drives 17 m/s with radius 1 on PROD).
 */
public class SyncStutterTest extends ScenarioBaseTest {
    private static final long SEED = 4711;

    private record Condition(String name, NetworkProfile network, WorkerTickProfile worker) {
    }

    private static List<Condition> conditions() {
        return List.of(
                new Condition("desktop", NetworkProfile.instant(), WorkerTickProfile.regular()),
                new Condition("mobile network", NetworkProfile.mobile(SEED), WorkerTickProfile.regular()),
                new Condition("phone under load", NetworkProfile.mobile(SEED), WorkerTickProfile.phoneUnderLoad(SEED)));
    }

    /** A single unit, 120 m east: there is nothing to diverge on, any jump is the connection's. */
    @Test
    public void singleLongDrive() {
        List<SyncReport> reports = runAll("single long drive", start -> List.of(start.add(0, 0)),
                new DecimalPosition(40, 200), new DecimalPosition(160, 200));
        // Corrections, not the way a worker that skipped ticks shows at once. Measured 2026-12-22:
        // 0, 0.17 and 1.52 m. Phone 0 since a queued tick info is taken in before the tick after it (PlanetService),
        // mobile network 0 since the worker keeps itself behind the server (SlaveTickPacer).
        assertMaxCorrection(reports.get(0), 0.05);
        assertMaxCorrection(reports.get(1), 0.05);
        assertMaxCorrection(reports.get(2), 0.05);
    }

    /** Nine units past the corner of a factory - the mainland factory row. */
    @Test
    public void groupPastAFactory() {
        List<SyncReport> reports = runAll("9 past a factory", start -> grid(start, 3),
                new DecimalPosition(300, 280), new DecimalPosition(400, 284), new DecimalPosition(350, 280));
        // Measured 2026-12-22: 0, 7.2 and 1.5 m. Phone 0 since a queued tick info is taken in before the tick after it,
        // mobile network 0 since SlaveTickPacer.
        assertMaxCorrection(reports.get(0), 0.05);
        assertMaxCorrection(reports.get(1), 0.05);
        assertMaxCorrection(reports.get(2), 0.05);
    }

    /** Twenty-five units round terrain objects of radius 5 and 10. */
    @Test
    public void bigGroupRoundTerrainObjects() {
        List<SyncReport> reports = runAll("25 round terrain objects", start -> grid(start, 5),
                new DecimalPosition(333, 20), new DecimalPosition(450, 140));
        // Measured 2026-12-22: 10.2, 15.0 and 8.5 m. Desktop 0 since the sync carries the way point index, mobile network
        // 0 since SlaveTickPacer; the phone 11.0 m: crowds diverge after a catch-up (worker more than 5 ticks behind)
        assertMaxCorrection(reports.get(0), 0.05);
        assertMaxCorrection(reports.get(1), 0.05);
        assertMaxCorrection(reports.get(2), 11.5);
    }

    /** Guards today's value: lower it when a fix makes it better. */
    private static void assertMaxCorrection(SyncReport report, double maxMeters) {
        Assert.assertTrue("corrections over " + maxMeters + " m: " + report, report.maxJump() <= maxMeters);
    }

    /** edge x edge units 4 m apart around the middle. */
    private static List<DecimalPosition> grid(DecimalPosition middle, int edge) {
        List<DecimalPosition> positions = new ArrayList<>();
        for (int x = 0; x < edge; x++) {
            for (int y = 0; y < edge; y++) {
                positions.add(middle.add(4 * (x - edge / 2), 4 * (y - edge / 2)));
            }
        }
        return positions;
    }

    /**
     * Runs the scenario under each condition, each in a fresh world.
     *
     * @return the reports in the order of {@link #conditions()}
     */
    private List<SyncReport> runAll(String name, Function<DecimalPosition, List<DecimalPosition>> formation, DecimalPosition start, DecimalPosition destination, DecimalPosition... factories) {
        List<SyncReport> reports = new ArrayList<>();
        for (Condition condition : conditions()) {
            if (!reports.isEmpty()) {
                before(); // fresh world
            }
            reports.add(run(formation, start, destination, factories, condition));
        }
        System.out.println("### " + name);
        for (int i = 0; i < reports.size(); i++) {
            System.out.println(String.format("  %-17s %s", conditions().get(i).name(), reports.get(i)));
        }
        return reports;
    }

    private SyncReport run(Function<DecimalPosition, List<DecimalPosition>> formation, DecimalPosition start, DecimalPosition destination, DecimalPosition[] factories, Condition condition) {
        Scenario scenario = new Scenario() {
            @Override
            protected void createSyncItems() {
                for (DecimalPosition factory : factories) {
                    createSyncBaseItem(FallbackConfig.FACTORY_ITEM_TYPE_ID, factory, null);
                }
                for (DecimalPosition position : formation.apply(start)) {
                    createSyncBaseItem(FallbackConfig.MOVING_TEST_ITEM_TYPE_ID, position, null);
                }
            }
        };
        LinkedGame game = startLinkedGame(scenario, condition.network(), condition.worker());
        List<Integer> movers = scenario.getCreatedSyncBaseItems().stream()
                .filter(item -> item.getAbstractSyncPhysical().canMove())
                .map(SyncBaseItem::getId)
                .toList();
        IdsDto ids = new IdsDto();
        ids.setIds(new ArrayList<>(movers));
        game.slaveCommands().move(ids, destination);
        boolean done = game.runUntil(() -> movers.stream().noneMatch(id -> getSyncItemContainerService().getSyncBaseItem(id).getSyncPhysicalMovable().hasDestination()), 120_000);
        game.runMillis(2000);
        Assert.assertTrue(condition.name() + ": still driving after 120 s", done);
        for (int id : movers) {
            SyncBaseItem unit = getSyncItemContainerService().getSyncBaseItem(id);
            Assert.assertFalse(condition.name() + ": unit " + id + " gave up at " + unit.getSyncPhysicalMovable().getPosition(),
                    unit.getSyncPhysicalMovable().isDestinationUnreachable());
        }
        return game.getReport();
    }
}
