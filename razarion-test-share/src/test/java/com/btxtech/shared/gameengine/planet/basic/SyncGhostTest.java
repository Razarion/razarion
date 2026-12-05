package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.command.MoveCommand;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBaseItemInfo;
import com.btxtech.shared.gameengine.datatypes.packets.TickInfo;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import org.junit.Assert;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;

/**
 * A unit that dies inside its transporter is dead for the server, and an item the client cannot apply
 * does not cost it the others of the same message. On PROD (2026-11-30 to 12-02) a builder killed that
 * way was sent to every client every two seconds.
 */
public class SyncGhostTest extends BaseBasicTest {

    @Test
    public void unitKilledInTransporterIsDead() {
        setup();
        HumanBaseContext humanBaseContext = createHumanBaseBFA();
        SyncBaseItem transporter = spawnTransporter(humanBaseContext);
        SyncBaseItem builder = humanBaseContext.getBuilder();
        transporter.getSyncItemContainer().load(builder);
        tickPlanetServiceBaseServiceActive();
        // A move order that arrives once the unit is loaded keeps it active
        MoveCommand moveCommand = new MoveCommand();
        moveCommand.setId(builder.getId());
        SimplePath simplePath = new SimplePath();
        simplePath.setWayPositions(new ArrayList<>(Arrays.asList(new DecimalPosition(170, 140), new DecimalPosition(180, 140))));
        moveCommand.setSimplePath(simplePath);
        getBaseItemService().queueCommand(moveCommand);
        getPlanetService().run();
        Assert.assertFalse(builder.isIdle());

        getBaseItemService().killSyncItem(transporter, humanBaseContext.getAttacker1());

        Assert.assertNull(getSyncItemContainerService().getSyncBaseItem(builder.getId()));
        // The engine drops what is not alive from its active items and never sends it
        Assert.assertFalse(builder.isAlive());
    }

    @Test
    public void brokenItemDoesNotDropTheRestOfTheTickInfo() {
        setup();
        HumanBaseContext humanBaseContext = createHumanBaseBFA();
        DaggerSlaveEmulator slave = new DaggerSlaveEmulator();
        slave.connectToMaster(createLevel1UserContext(), this);
        SyncBaseItem builder = humanBaseContext.getBuilder();

        SyncBaseItemInfo broken = humanBaseContext.getAttacker1().getSyncInfo();
        broken.setId(999999);
        broken.setBaseId(888888);
        SyncBaseItemInfo changed = builder.getSyncInfo();
        changed.setHealth(1);
        TickInfo tickInfo = new TickInfo();
        tickInfo.setTickCount(0);
        tickInfo.setSyncBaseItemInfos(Arrays.asList(broken, changed));
        slave.getBaseItemService().onTickInfo(slave.getPlanetService().getTickCount(), tickInfo);

        Assert.assertEquals(1, slave.getSyncItemContainerService().getSyncBaseItem(builder.getId()).getHealth(), 0.0001);
    }

    private SyncBaseItem spawnTransporter(HumanBaseContext humanBaseContext) {
        BaseItemType type = getBaseItemType(FallbackConfig.SHIP_TRANSPORTER_ITEM_TYPE_ID);
        for (int x = 10; x < 400; x += 5) {
            for (int y = 10; y < 400; y += 5) {
                try {
                    return getBaseItemService().spawnSyncBaseItem(type, new DecimalPosition(x, y), 0, humanBaseContext.getPlayerBaseFull(), true);
                } catch (RuntimeException e) {
                    // Not on water, try the next position
                }
            }
        }
        throw new AssertionError("No water for the transporter");
    }
}
