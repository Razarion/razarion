package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncBoxItem;
import org.junit.Assert;
import org.junit.Test;

/**
 * Playtest Orion-94, 2026-12-28: the unit drove to the box, stood beside it out of range, and the
 * player clicked several times until it picked. The browser threw "out of range from Box and
 * SyncPhysicalMovable does not have a destination". Now the server plans again from where the unit
 * stands and the browser waits.
 */
public class BoxPickReplanTest extends BaseBasicTest {

    @Test
    public void stopsShortAndPicksAfterAll() {
        setup();
        UserContext userContext = createLevel1UserContext();
        DaggerSlaveEmulator slave = new DaggerSlaveEmulator();
        slave.connectToMaster(userContext, this);
        PlayerBaseFull playerBase = createHumanBaseWithBaseItem(new DecimalPosition(100, 100), userContext);
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBase, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        SyncBoxItem box = getBoxService().dropBox(FallbackConfig.BOX_ITEM_TYPE_LONG_ID, new DecimalPosition(130, 100), 0);

        getCommandService().pickupBox(builder, box);
        for (int i = 0; i < 10; i++) {
            tickPlanetService();
            slave.tickPlanetService();
        }
        // The way ends short of the box - on both sides, as when the movement gives up
        builder.getSyncPhysicalMovable().stop();
        slave.getSyncItemContainerService().getSyncBaseItemSave(builder.getId()).getSyncPhysicalMovable().stop();
        Assert.assertTrue("still out of range", builder.getAbstractSyncPhysical().getDistance(box.getAbstractSyncPhysical()) > 5);

        for (int i = 0; i < 300 && box.isAlive(); i++) {
            tickPlanetService();
            slave.tickPlanetService();
        }
        Assert.assertFalse("picked", box.isAlive());
        Assert.assertEquals(1, getTestGameLogicListener().getBoxPicked().size());
    }
}
