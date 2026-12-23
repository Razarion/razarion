package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Polygon2D;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.gameengine.planet.testframework.LinkedGame;
import com.btxtech.shared.gameengine.planet.testframework.SyncCondition;
import com.btxtech.shared.gameengine.planet.testframework.SyncReport;
import org.junit.Assert;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.Function;

/**
 * What the player sees of a fight and of a crossing, on a desktop and on a phone - the moves of
 * {@link com.btxtech.shared.gameengine.planet.pathing.move.SyncStutterTest} with something happening
 * on the way: units that stop to shoot and targets that die, units that board a ship and leave it.
 * <p>
 * The player gives the orders in the browser ({@link LinkedGame#slaveCommands()}), each scenario runs
 * under each {@link SyncCondition} in a fresh world and prints a {@link SyncReport} line; the asserts
 * guard today's values.
 */
public class SyncInActionTest extends BaseBasicTest {
    private static final long MAX_MILLIS = 120_000;

    /** Four attackers from the factory, one target after the other of five harvesters 130 m away. */
    @Test
    public void fight() {
        List<SyncReport> reports = runAll("fight 4 against 5", this::fight);
        // Measured 2026-12-23: 0, 0 and 0 m
        for (SyncReport report : reports) {
            assertMaxCorrection(report, 0.05);
        }
    }

    /** Four attackers board a transporter, it crosses the lake and they land on the far shore. */
    @Test
    public void crossing() {
        List<SyncReport> reports = runAll("crossing with 4", this::crossing);
        // Measured 2026-12-23: 0, 0 and 1.22 m - the phone: a catch-up set the tick count and left the units standing, the next
        // sync of an attacker on its way to the ship put it 1.2 m forward. 0 since the worker runs the missing ticks.
        for (SyncReport report : reports) {
            assertMaxCorrection(report, 0.05);
        }
    }

    private SyncReport fight(SyncCondition condition) {
        PlayerBaseFull targets = setupHarvesterBot(5, new Polygon2D(Arrays.asList(
                new DecimalPosition(220, 80), new DecimalPosition(245, 80), new DecimalPosition(245, 105), new DecimalPosition(220, 105))));
        List<Integer> targetIds = new ArrayList<>(targets.getItems().stream().map(SyncBaseItem::getId).toList());
        Assert.assertEquals(5, targetIds.size());
        HumanBaseContext human = createHumanBaseBFA4(new DecimalPosition(167, 136), new DecimalPosition(104, 144));
        IdsDto attackers = ids(human.getAttacker1(), human.getAttacker2(), human.getAttacker3(), human.getAttacker4());
        LinkedGame game = connect(human, condition);

        int target = -1;
        long end = game.getNow() + MAX_MILLIS;
        while (game.getNow() < end) {
            targetIds.removeIf(id -> getSyncItemContainerService().getSyncBaseItem(id) == null);
            if (targetIds.isEmpty()) {
                break;
            }
            if (target != targetIds.get(0)) {
                // The player clicks the next one as soon as the last is gone - in the worker
                target = targetIds.get(0);
                if (game.getSlave().getSyncItemContainerService().getSyncBaseItem(target) != null) {
                    game.slaveCommands().attack(attackers, target);
                } else {
                    target = -1;
                }
            }
            game.runMillis(100);
        }
        Assert.assertTrue(condition.name() + ": targets left " + targetIds, targetIds.isEmpty());
        game.runMillis(2000);
        return game.getReport();
    }

    private SyncReport crossing(SyncCondition condition) {
        HumanBaseContext human = createHumanBaseBFA4(new DecimalPosition(167, 136), new DecimalPosition(104, 144));
        BaseItemType transporterType = getBaseItemType(FallbackConfig.SHIP_TRANSPORTER_ITEM_TYPE_ID);
        double shipRadius = transporterType.getPhysicalAreaConfig().getRadius();
        DecimalPosition base = human.getBuilder().getAbstractSyncPhysical().getPosition();
        // Water by the shore: near the base to board, as far as possible to land
        DecimalPosition near = null;
        DecimalPosition far = null;
        for (int x = 0; x < 320; x += 4) {
            for (int y = 0; y < 320; y += 4) {
                DecimalPosition candidate = new DecimalPosition(x, y);
                if (isWater(candidate, shipRadius + 2) && landBeside(candidate, shipRadius + 12) != null) {
                    if (near == null || candidate.getDistance(base) < near.getDistance(base)) {
                        near = candidate;
                    }
                    if (far == null || candidate.getDistance(base) > far.getDistance(base)) {
                        far = candidate;
                    }
                }
            }
        }
        Assert.assertNotNull("no shore", near);
        SyncBaseItem transporter;
        try {
            transporter = getBaseItemService().spawnSyncBaseItem(transporterType, near, 0, human.getPlayerBaseFull(), true);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
        tickPlanetServiceBaseServiceActive();
        List<SyncBaseItem> units = List.of(human.getAttacker1(), human.getAttacker2(), human.getAttacker3(), human.getAttacker4());
        LinkedGame game = connect(human, condition);

        game.slaveCommands().loadContainer(ids(units.toArray(SyncBaseItem[]::new)), transporter.getId());
        Assert.assertTrue(condition.name() + ": not all boarded", game.runUntil(() -> units.stream().allMatch(SyncBaseItem::isContainedIn), MAX_MILLIS));
        System.out.println("  [crossing] " + condition.name() + " boarded at " + game.getNow() + " ms, transporter " + transporter.getId() + " near " + near + " far " + far);
        game.runMillis(500);

        game.slaveCommands().move(ids(transporter), far);
        // The order needs its time to the server
        Assert.assertTrue(condition.name() + ": transporter did not set off", game.runUntil(() -> transporter.getSyncPhysicalMovable().hasDestination(), 5000));
        Assert.assertTrue(condition.name() + ": transporter still sailing", game.runUntil(() -> !transporter.getSyncPhysicalMovable().hasDestination(), MAX_MILLIS));
        game.runMillis(500);

        System.out.println("  [crossing] " + condition.name() + " sailed at " + game.getNow() + " ms to " + transporter.getAbstractSyncPhysical().getPosition());
        DecimalPosition landing = landBeside(transporter.getAbstractSyncPhysical().getPosition(), transporter.getSyncItemContainer().getRange() + shipRadius - 1);
        Assert.assertNotNull(condition.name() + ": no land beside " + transporter.getAbstractSyncPhysical().getPosition(), landing);
        game.slaveCommands().unloadContainer(transporter.getId(), landing);
        Assert.assertTrue(condition.name() + ": not all landed", game.runUntil(() -> units.stream().noneMatch(SyncBaseItem::isContainedIn)
                && units.stream().noneMatch(unit -> unit.getSyncPhysicalMovable().hasDestination()), MAX_MILLIS));
        System.out.println("  [crossing] " + condition.name() + " landed at " + game.getNow() + " ms near " + landing);
        game.runMillis(2000);
        return game.getReport();
    }

    private LinkedGame connect(HumanBaseContext human, SyncCondition condition) {
        DaggerSlaveEmulator slave = new DaggerSlaveEmulator();
        slave.connectToMaster(human.getUserContext(), this);
        return condition.apply(new LinkedGame(this, slave));
    }

    private boolean isWater(DecimalPosition position, double radius) {
        return getTerrainService().getTerrainAnalyzer().isTerrainTypeAllowed(TerrainType.WATER, position, radius);
    }

    /** A spot a unit can stand on within reach of the position, or null. */
    private DecimalPosition landBeside(DecimalPosition position, double reach) {
        for (double distance = 2; distance <= reach; distance += 1) {
            for (int step = 0; step < 36; step++) {
                DecimalPosition candidate = position.getPointWithDistance(step * Math.PI / 18, distance);
                if (getTerrainService().getTerrainAnalyzer().isTerrainTypeAllowed(TerrainType.LAND, candidate, 2)) {
                    return candidate;
                }
            }
        }
        return null;
    }

    private static IdsDto ids(SyncBaseItem... items) {
        IdsDto ids = new IdsDto();
        ids.setIds(new ArrayList<>(Arrays.stream(items).map(SyncBaseItem::getId).toList()));
        return ids;
    }

    private static void assertMaxCorrection(SyncReport report, double maxMeters) {
        Assert.assertTrue("corrections over " + maxMeters + " m: " + report, report.maxJump() <= maxMeters);
    }

    private List<SyncReport> runAll(String name, Function<SyncCondition, SyncReport> scenario) {
        List<SyncReport> reports = new ArrayList<>();
        List<SyncCondition> conditions = SyncCondition.all();
        for (SyncCondition condition : conditions) {
            setup(); // fresh world
            reports.add(scenario.apply(condition));
        }
        System.out.println("### " + name);
        for (int i = 0; i < reports.size(); i++) {
            System.out.println(String.format("  %-17s %s", conditions.get(i).name(), reports.get(i)));
        }
        return reports;
    }
}
