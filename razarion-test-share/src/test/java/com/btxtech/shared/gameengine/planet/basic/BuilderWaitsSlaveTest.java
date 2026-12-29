package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import org.junit.Assert;
import org.junit.Test;

/**
 * Playtest 2026-12-29: the Dockyard stood half built with 1 Razarion left and nothing said why. The
 * server says when a builder cannot pay, the worker holds the site and reports it to the player.
 */
public class BuilderWaitsSlaveTest extends BaseBasicTest {
    private final DaggerSlaveEmulator slave = new DaggerSlaveEmulator();
    private PlayerBaseFull playerBase;
    private SyncBaseItem builder;

    @Test
    public void waitsAndGoesOn() {
        startSite(5);
        tick(100);
        SyncBaseItem site = builder.getSyncBuilder().getCurrentBuildup();
        double stopped = site.getBuildup();
        Assert.assertTrue("stands still half way: " + stopped, stopped > 0.0 && stopped < 1.0);
        assertWaiting(true);
        Assert.assertEquals("worker holds at the server's progress", stopped, slaveItem(site).getBuildup(), 0.0001);

        // The worker's own count drifts: with Razarion it does not have, it must not build on
        slaveBase().setResources(1000);
        tick(50);
        Assert.assertEquals("worker does not build by itself", stopped, slaveItem(site).getBuildup(), 0.0001);

        playerBase.setResources(1000);
        tick(3);
        assertWaiting(false);
        tick(1000);
        Assert.assertTrue("server finishes", site.isBuildup());
        Assert.assertTrue("worker finishes", slaveItem(site).isBuildup());
        assertWaiting(false);
    }

    /** Less than two seconds of building at a time, as a harvester brings it in. */
    @Test
    public void trickleIsShown() {
        startSite(5);
        tick(100);
        SyncBaseItem site = builder.getSyncBuilder().getCurrentBuildup();
        double stopped = site.getBuildup();
        double last = stopped;
        for (int i = 0; i < 40; i++) {
            playerBase.addResource(0.3);
            slaveBase().addResource(0.3); // The harvest is simulated on both
            tick(1);
            double shown = slaveItem(site).getBuildup();
            Assert.assertTrue("never back: " + last + " -> " + shown, shown >= last - 0.0001);
            last = shown;
        }
        Assert.assertTrue("server builds on", site.getBuildup() > stopped);
        Assert.assertTrue("worker follows: " + last, last > stopped);
        // The 12 Razarion harvested went into the site: the player must not see them as there to spend
        Assert.assertEquals("shown Razarion", playerBase.getResources(), slaveBase().getResources(), 2.5);
    }

    /** Ordered away, the builder waits for nothing any more. */
    @Test
    public void ordersEndTheWait() {
        startSite(5);
        tick(100);
        assertWaiting(true);
        getCommandService().move(builder, new DecimalPosition(180, 136));
        tick(3);
        assertWaiting(false);
    }

    private void startSite(double resources) {
        setup();
        UserContext userContext = createLevel1UserContext();
        slave.connectToMaster(userContext, this);
        playerBase = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        slave.tickPlanetServiceBaseServiceActive();
        // 60 ticks to build, 0.83 Razarion each
        getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID).setPrice(50);
        getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID).setBuildup(30);
        builder = findSyncBaseItem(playerBase, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        playerBase.setResources(resources);
        slaveBase().setResources(resources);
        getCommandService().build(builder, new DecimalPosition(160, 144), getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        for (int i = 0; i < 300 && builder.getSyncBuilder().getCurrentBuildup() == null; i++) {
            tick(1);
        }
        Assert.assertNotNull("site laid down", builder.getSyncBuilder().getCurrentBuildup());
    }

    private void tick(int count) {
        for (int i = 0; i < count; i++) {
            tickPlanetService();
            slave.tickPlanetService();
            Integer balance = getTestGameLogicListener().takeResourcesBalance();
            if (balance != null) {
                slaveBase().setResources(balance);
            }
        }
    }

    private PlayerBase slaveBase() {
        return slave.getBaseItemService().getPlayerBase4BaseId(playerBase.getBaseId());
    }

    private void assertWaiting(boolean waiting) {
        Assert.assertEquals("server waits", waiting, builder.getSyncBuilder().isWaitingForRazarion());
        Assert.assertEquals("worker waits", waiting, slaveItem(builder).getSyncBuilder().isWaitingForRazarion());
    }

    private SyncBaseItem slaveItem(SyncBaseItem item) {
        return slave.getSyncItemContainerService().getSyncBaseItemSave(item.getId());
    }
}
