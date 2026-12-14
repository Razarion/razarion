package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import org.junit.Assert;
import org.junit.Test;

/**
 * Point 19 of the Hawk-36 playtest (13.12.2026): after the Badger was loaded the transporter seemed to
 * stand somewhere else and then to be moved. Master and worker side by side: where is the transporter
 * on each, tick by tick, while a unit drives to it, gets loaded, and the transporter then sails off?
 */
public class TransporterAfterLoadSlaveTest extends BaseBasicTest {
    private static final double MAX_GAP = 3;

    @Test
    public void theTransporterStaysWhereTheServerHasIt() {
        setup();
        HumanBaseContext humanBaseContext = createHumanBaseBFA();
        DaggerSlaveEmulator slave = new DaggerSlaveEmulator();
        slave.connectToMaster(createLevel1UserContext(), this);
        BaseItemType transporterType = getBaseItemType(FallbackConfig.SHIP_TRANSPORTER_ITEM_TYPE_ID);
        DecimalPosition base = humanBaseContext.getBuilder().getAbstractSyncPhysical().getPosition();
        DecimalPosition water = null;
        DecimalPosition farWater = null;
        for (int x = 0; x < 320; x += 4) {
            for (int y = 0; y < 320; y += 4) {
                DecimalPosition candidate = new DecimalPosition(x, y);
                if (getTerrainService().getTerrainAnalyzer().isTerrainTypeAllowed(TerrainType.WATER, candidate, transporterType.getPhysicalAreaConfig().getRadius() + 4)) {
                    if (water == null || candidate.getDistance(base) < water.getDistance(base)) {
                        water = candidate;
                    }
                    if (farWater == null || candidate.getDistance(base) > farWater.getDistance(base)) {
                        farWater = candidate;
                    }
                }
            }
        }
        SyncBaseItem transporter;
        try {
            transporter = getBaseItemService().spawnSyncBaseItem(transporterType, water, 0, humanBaseContext.getPlayerBaseFull(), true);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
        tickBoth(slave, 2);
        SyncBaseItem unit = humanBaseContext.getAttacker1();
        getCommandService().loadContainer(unit, transporter);
        double worst = 0;
        String worstAt = "";
        boolean sailing = false;
        for (int tick = 0; tick < 400; tick++) {
            tickBoth(slave, 1);
            if (!sailing && unit.getContainedIn() != null) {
                getCommandService().move(transporter, farWater);
                sailing = true;
            }
            SyncBaseItem workerTransporter = slave.getSyncItemContainerService().getSyncBaseItemSave(transporter.getId());
            double gap = workerTransporter.getAbstractSyncPhysical().getPosition().getDistance(transporter.getAbstractSyncPhysical().getPosition());
            if (gap > worst) {
                worst = gap;
                worstAt = "tick " + tick + " loaded=" + (unit.getContainedIn() != null) + " server=" + transporter.getAbstractSyncPhysical().getPosition() + " worker=" + workerTransporter.getAbstractSyncPhysical().getPosition();
            }
        }
        System.out.println("[TransporterAfterLoad] worst " + worst + " at " + worstAt + " loaded=" + (unit.getContainedIn() != null));
        Assert.assertNotNull("loaded", unit.getContainedIn());
        Assert.assertTrue("worst server-worker gap " + worst + " at " + worstAt, worst < MAX_GAP);
    }

    private void tickBoth(DaggerSlaveEmulator slave, int ticks) {
        for (int i = 0; i < ticks; i++) {
            tickPlanetService();
            slave.tickPlanetService();
        }
    }
}
