package com.btxtech.shared.gameengine.planet.pathing.move;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.planet.SlaveTickPacer;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.testframework.LinkedGame;
import com.btxtech.shared.gameengine.planet.testframework.NetworkProfile;
import com.btxtech.shared.gameengine.planet.testframework.Scenario;
import com.btxtech.shared.gameengine.planet.testframework.ScenarioBaseTest;
import com.btxtech.shared.gameengine.planet.testframework.WorkerTickProfile;
import org.junit.Assert;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

/**
 * The worker's tick count follows the network ({@link SlaveTickPacer}): behind the server by what
 * the network needs, and no further - every tick behind is 100 ms more before an order shows.
 */
public class WorkerPacingTest extends ScenarioBaseTest {
    private static final DecimalPosition WEST = new DecimalPosition(60, 200);
    private static final DecimalPosition EAST = new DecimalPosition(160, 200);

    @Test
    public void theWorkerFollowsTheNetwork() {
        Scenario scenario = new Scenario() {
            @Override
            protected void createSyncItems() {
                for (int i = 0; i < 4; i++) {
                    createSyncBaseItem(FallbackConfig.MOVING_TEST_ITEM_TYPE_ID, WEST.add(0, 5 * i), null);
                }
            }
        };
        LinkedGame game = startLinkedGame(scenario, NetworkProfile.mobile(4711), WorkerTickProfile.regular());
        IdsDto ids = new IdsDto();
        ids.setIds(new ArrayList<>(scenario.getCreatedSyncBaseItems().stream().map(SyncBaseItem::getId).toList()));

        // Mobile network: never more than a few ticks behind, and the drives do not jump
        List<Long> mobileLags = drive(game, ids, 4);
        Assert.assertTrue("lags on a mobile network: " + mobileLags, mobileLags.stream().allMatch(lag -> lag >= 0 && lag <= 3));
        Assert.assertTrue("corrections on a mobile network: " + game.getReport(), game.getReport().maxJump() <= 1.0);

        // The network gets fast: the worker takes the ticks back
        game.network(NetworkProfile.instant(), NetworkProfile.instant());
        game.resetReport();
        List<Long> fastLags = drive(game, ids, 4);
        long last = fastLags.get(fastLags.size() - 1);
        Assert.assertTrue("lags on a fast network: " + fastLags + " (mobile: " + mobileLags + ")", last <= 1);
        Assert.assertTrue("corrections on a fast network: " + game.getReport(), game.getReport().maxJump() <= 1.0);

        // Slow again: the first late tick infos hold the worker back, it does not stay ahead
        game.network(NetworkProfile.mobile(815), NetworkProfile.mobile(816));
        game.resetReport();
        List<Long> slowAgainLags = drive(game, ids, 4);
        System.out.println("### lags mobile " + mobileLags + "\n### lags fast " + fastLags + "\n### lags slow again " + slowAgainLags + " " + game.getReport());
        Assert.assertTrue("lags on a mobile network again: " + slowAgainLags, slowAgainLags.subList(10, slowAgainLags.size()).stream().allMatch(lag -> lag >= 2 && lag <= 3));
    }

    /**
     * Drives back and forth, each time to the other side.
     *
     * @return the worker's lag behind the server in ticks at the end of each second
     */
    private List<Long> drive(LinkedGame game, IdsDto ids, int drives) {
        List<Long> lags = new ArrayList<>();
        for (int drive = 0; drive < drives; drive++) {
            game.slaveCommands().move(ids, drive % 2 == 0 ? EAST : WEST);
            for (int second = 0; second < 10; second++) {
                game.runMillis(1000);
                lags.add(getPlanetService().getTickCount() - getSlave().getPlanetService().getTickCount());
            }
        }
        return lags;
    }
}
