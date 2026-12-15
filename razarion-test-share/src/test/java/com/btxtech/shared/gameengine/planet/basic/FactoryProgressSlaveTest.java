package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncFactory;
import org.junit.Assert;
import org.junit.Test;

/**
 * Point 8 of the Hawk-36 playtest (13.12.2026): the factory stuttered while Vipers were built in a row.
 * The worker builds on by itself between the server's tick infos; one that came late put the progress
 * back to where the server was when it sent it. The numbers are how many ticks late the tick infos are.
 */
public class FactoryProgressSlaveTest extends BaseBasicTest {
    @Test
    public void inTime() {
        assertNeverBack(0);
    }

    @Test
    public void alwaysLate() {
        assertNeverBack(7);
    }

    @Test
    public void hiccups() {
        assertNeverBack(0, 0, 0, 0, 0, 7, 6, 5, 4, 3, 2, 1);
    }

    @Test
    public void latenessChanges() {
        assertNeverBack(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8);
    }

    /** The server's factory stands still without Razarion: the worker must not stay ahead of it. */
    @Test
    public void serverStandsStill() {
        Setup setup = new Setup(6);
        setup.setResources(5);
        setup.tick(60);
        double server = setup.factory.getSyncFactory().getBuildup();
        Assert.assertTrue("stands still half way: " + server, server > 0.3 && server < 0.7);
        Assert.assertEquals(server, setup.workerFactory().getBuildup(), 0.2);
    }

    private void assertNeverBack(int... late) {
        Setup setup = new Setup(late);
        int units = 1;
        double last = 0;
        for (int tick = 0; tick < 170; tick++) {
            setup.tick(1);
            SyncFactory worker = setup.workerFactory();
            double shown = worker.isInWarmup() || !worker.isActive() ? -1 : worker.getBuildup();
            if (shown >= 0 && last >= 0) {
                Assert.assertTrue("tick " + tick + ": " + last + " -> " + shown, shown >= last - 0.0001);
            }
            if (shown < 0 && last > 0) {
                units++;
            }
            last = shown;
        }
        Assert.assertEquals("all three were built", 4, units);
    }

    private class Setup {
        private final int[] late;
        private final PlayerBaseFull playerBase;
        private final SyncBaseItem factory;
        private final DaggerSlaveEmulator slave = new DaggerSlaveEmulator();
        private int ticks;

        Setup(int... late) {
            this.late = late;
            setup();
            UserContext userContext = createLevel1UserContext();
            HumanBaseContext context = createHumanBaseBFA();
            playerBase = context.getPlayerBaseFull();
            factory = context.getFactory();
            factory.getSyncFactory().getFactoryType().setAnimationIntroSeconds(1);
            getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID).setPrice(10);
            slave.connectToMaster(userContext, FactoryProgressSlaveTest.this);
            slave.delayTickInfos();
            setResources(1000);
            for (int i = 0; i < 3; i++) {
                getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
            }
        }

        void setResources(double resources) {
            playerBase.setResources(resources);
            slave.getBaseItemService().getPlayerBase4BaseId(playerBase.getBaseId()).setResources(resources);
        }

        void tick(int count) {
            for (int i = 0; i < count; i++) {
                tickPlanetService();
                slave.tickPlanetService();
                slave.deliverTickInfos(getPlanetService().getTickCount() - late[ticks++ % late.length]);
            }
        }

        SyncFactory workerFactory() {
            return slave.getSyncItemContainerService().getSyncBaseItemSave(factory.getId()).getSyncFactory();
        }
    }
}
