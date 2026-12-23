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

/**
 * A browser that stood still ({@link LinkedGame#freezeWorker}): when the tick infos come in again the
 * worker is more than 5 ticks behind the server (AbstractServerGameConnection#catchUpWithServerTick).
 * <ul>
 * <li>Up to 50 ticks behind it runs the missing ticks: the unit drives on as on the server and
 * nothing is corrected. Tick infos that queued up while the page stood still come at once, each a
 * catch-up of its own.</li>
 * <li>Further behind - nothing came for more than 5 s - it jumps to the server's tick.</li>
 * </ul>
 * Until 2026-12-23 it always jumped and left the units standing until their next sync: a phone under
 * load showed them jump forward by metres ({@link SyncStutterTest}: 11 m in a group of 25).
 */
public class WorkerCatchUpTest extends ScenarioBaseTest {
    private static final DecimalPosition START = new DecimalPosition(40, 200);
    private static final DecimalPosition DESTINATION = new DecimalPosition(400, 200);

    @Test
    public void aShortStandstillIsRunAfter() {
        assertNoCorrection("frozen 1.5 s while driving", freezeWhileDriving(1500));
    }

    /** Ten seconds hold five syncs of the unit (every 2 s): five catch-ups of 20 ticks in a row. */
    @Test
    public void aLongStandstillIsRunAfterSyncBySync() {
        assertNoCorrection("frozen 10 s while driving", freezeWhileDriving(10_000));
    }

    /** Nothing changes for 8 s, then the unit gets an order: its tick info is 75 ticks ahead of the worker. */
    @Test
    public void aStandstillWithoutNewsJumps() {
        Scenario scenario = scenario();
        LinkedGame game = startLinkedGame(scenario, NetworkProfile.fixed(50), WorkerTickProfile.regular());
        SyncBaseItem unit = scenario.getCreatedSyncBaseItems().get(0);
        game.runMillis(1000);
        game.freezeWorker(8000);
        game.runMillis(7500);
        getCommandService().move(unit, DESTINATION); // another browser of the player, say
        game.runMillis(500);
        assertNoCorrection("frozen 8 s, standing", driveToTheEnd(game, unit));
    }

    /**
     * A phone too slow to run the missing ticks within the budget jumps as before 2026-12-23 ("jump" in the
     * log). The worker is back on the server's tick and the unit ends where the server's does. A single
     * unit is not even corrected: the tick info that triggers the catch-up is its own and puts it where
     * the server has it. Jumping hurt units that tick info did not carry - the rest of a group
     * ({@link SyncStutterTest}).
     */
    @Test
    public void aPhoneTooSlowToRunTheTicksJumps() {
        LinkedGame game = freezeWhileDriving(1500, -1);
        SyncReport report = game.getReport();
        System.out.println("### frozen 1.5 s while driving, no budget: " + report);
        Assert.assertTrue("caught up: " + report, report.getCatchUps() > 0);
        Assert.assertTrue("corrections: " + report, report.maxJump() <= 0.05);
    }

    private LinkedGame freezeWhileDriving(long freezeMillis) {
        return freezeWhileDriving(freezeMillis, null);
    }

    private LinkedGame freezeWhileDriving(long freezeMillis, Integer fastForwardBudget) {
        Scenario scenario = scenario();
        LinkedGame game = startLinkedGame(scenario, NetworkProfile.fixed(50), WorkerTickProfile.regular());
        if (fastForwardBudget != null) {
            game.fastForwardBudget(fastForwardBudget);
        }
        SyncBaseItem unit = scenario.getCreatedSyncBaseItems().get(0);
        IdsDto ids = new IdsDto();
        ids.setIds(new ArrayList<>(List.of(unit.getId())));
        game.slaveCommands().move(ids, DESTINATION);
        game.runMillis(3000);
        Assert.assertTrue("drives", unit.getSyncPhysicalMovable().hasDestination());
        game.freezeWorker(freezeMillis);
        game.runMillis(freezeMillis);
        return driveToTheEnd(game, unit);
    }

    /** The worker catches up with the next tick info - a unit driving straight is synced every 2 s. */
    private LinkedGame driveToTheEnd(LinkedGame game, SyncBaseItem unit) {
        Assert.assertTrue("did not set off", game.runUntil(() -> unit.getSyncPhysicalMovable().hasDestination(), 5000));
        Assert.assertTrue("still driving", game.runUntil(() -> !unit.getSyncPhysicalMovable().hasDestination(), 60_000));
        game.runMillis(1000);
        long behind = getPlanetService().getTickCount() - game.getSlave().getPlanetService().getTickCount();
        Assert.assertTrue("worker " + behind + " ticks behind", behind <= 3);
        DecimalPosition worker = game.getSlave().getSyncItemContainerService().getSyncBaseItem(unit.getId()).getAbstractSyncPhysical().getPosition();
        Assert.assertTrue("worker at " + worker + ", server at " + unit.getAbstractSyncPhysical().getPosition(),
                worker.getDistance(unit.getAbstractSyncPhysical().getPosition()) < 0.05);
        return game;
    }

    private static void assertNoCorrection(String name, LinkedGame game) {
        SyncReport report = game.getReport();
        System.out.println("### " + name + ": " + report);
        Assert.assertTrue("caught up: " + report, report.getCatchUps() > 0);
        Assert.assertTrue("corrections: " + report, report.maxJump() <= 0.05);
    }

    private static Scenario scenario() {
        return new Scenario() {
            @Override
            protected void createSyncItems() {
                createSyncBaseItem(FallbackConfig.MOVING_TEST_ITEM_TYPE_ID, START, null);
            }
        };
    }
}
