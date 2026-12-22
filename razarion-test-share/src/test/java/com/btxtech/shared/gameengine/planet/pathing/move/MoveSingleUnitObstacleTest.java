package com.btxtech.shared.gameengine.planet.pathing.move;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.planet.testframework.Scenario;
import com.btxtech.shared.gameengine.planet.testframework.ScenarioBaseTest;
import org.junit.Test;

/**
 * Created by Beat
 * on 27.04.2018.
 * <p>
 * Around terrain objects. The scenarios around a corner, through a drive way and along a sea path were
 * removed on 2026-12-22: they were made for a test height map that no longer exists (replaced
 * 2026-05-21), and on today's level scenario land they would only be plain drives.
 */
public class MoveSingleUnitObstacleTest extends ScenarioBaseTest {

    @Test
    public void moveAroundTerrainObject1() {
        testScenario(new Scenario() {
            @Override
            protected void createSyncItems() {
                createSyncBaseItem(FallbackConfig.MOVING_TEST_ITEM_TYPE_ID, new DecimalPosition(333, 10), new DecimalPosition(450, 140));
            }
        });
    }

}
