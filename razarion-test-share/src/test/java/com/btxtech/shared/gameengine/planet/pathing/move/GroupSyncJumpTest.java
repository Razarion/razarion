package com.btxtech.shared.gameengine.planet.pathing.move;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.planet.testframework.NetworkProfile;
import com.btxtech.shared.gameengine.planet.testframework.Scenario;
import com.btxtech.shared.gameengine.planet.testframework.ScenarioBaseTest;
import com.btxtech.shared.gameengine.planet.testframework.WorkerTickProfile;
import org.junit.Test;

/**
 * Groups must not jump in the browser. On a desktop (no network delay, every worker tick) the worker
 * runs the same engine on the same state as the server, and any correction is a divergence; on a
 * mobile network it keeps itself behind the server so the tick infos are on time (SlaveTickPacer).
 * <p>
 * Both cases jumped 2026-12-22 (3.5 m at the factory, 4.7-10 m round the terrain objects): the
 * server stepped back to an earlier way point (Path.retreatToVisible) the worker did not know,
 * because the sync carried the path only from the current way point on.
 */
public class GroupSyncJumpTest extends ScenarioBaseTest {

    /** Nine units past the corner of a factory - the mainland factory row. */
    @Test
    public void nineUnitsPastAFactory() {
        testScenario(new Scenario() {
            @Override
            protected void createSyncItems() {
                createSyncBaseItem(FallbackConfig.FACTORY_ITEM_TYPE_ID, new DecimalPosition(350, 280), null);
                createSyncBaseItemGroup(FallbackConfig.MOVING_TEST_ITEM_TYPE_ID, 3, new DecimalPosition(300, 280), new DecimalPosition(400, 284));
            }
        });
    }

    /** Twenty-five units round terrain objects of radius 5 and 10. */
    @Test
    public void twentyFiveUnitsRoundTerrainObjects() {
        testScenario(new Scenario() {
            @Override
            protected void createSyncItems() {
                createSyncBaseItemGroup(FallbackConfig.MOVING_TEST_ITEM_TYPE_ID, 5, new DecimalPosition(333, 20), new DecimalPosition(450, 140));
            }
        });
    }

    /** The same over a mobile network (40-160 ms): 7 m before the worker kept itself behind the server (SlaveTickPacer) */
    @Test
    public void nineUnitsPastAFactoryOnAMobileNetwork() {
        testScenario(new Scenario() {
            @Override
            protected void createSyncItems() {
                createSyncBaseItem(FallbackConfig.FACTORY_ITEM_TYPE_ID, new DecimalPosition(350, 280), null);
                createSyncBaseItemGroup(FallbackConfig.MOVING_TEST_ITEM_TYPE_ID, 3, new DecimalPosition(300, 280), new DecimalPosition(400, 284));
            }
        }, NetworkProfile.mobile(4711), WorkerTickProfile.regular(), MAX_JUMP);
    }

    /** The same over a mobile network: 15 m before SlaveTickPacer */
    @Test
    public void twentyFiveUnitsRoundTerrainObjectsOnAMobileNetwork() {
        testScenario(new Scenario() {
            @Override
            protected void createSyncItems() {
                createSyncBaseItemGroup(FallbackConfig.MOVING_TEST_ITEM_TYPE_ID, 5, new DecimalPosition(333, 20), new DecimalPosition(450, 140));
            }
        }, NetworkProfile.mobile(4711), WorkerTickProfile.regular(), MAX_JUMP);
    }
}
