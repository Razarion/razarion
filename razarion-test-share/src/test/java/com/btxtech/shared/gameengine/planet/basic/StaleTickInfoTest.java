package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.TestHelper;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBaseItemInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncPhysicalAreaInfo;
import com.btxtech.shared.gameengine.datatypes.packets.TickInfo;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.StaleTickInfoPredictor;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import org.junit.Assert;
import org.junit.Test;

import java.util.Arrays;
import java.util.Collections;

/**
 * A tick info that reaches the worker after the worker ticked past it must not put a driving unit back
 * by the delay times its speed (group drives jumped 12-14 m, local test 2026-12-06).
 */
public class StaleTickInfoTest extends BaseBasicTest {

    @Test
    public void lateTickInfoDoesNotPutADrivingUnitBack() {
        setup();
        UserContext userContext = createLevel1UserContext();
        DaggerSlaveEmulator slave = new DaggerSlaveEmulator();
        slave.connectToMaster(userContext, this);
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(17, 20), userContext);
        tickPlanetServiceBaseServiceActive();
        slave.tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().move(builder, new DecimalPosition(75, 20));
        tickPlanetService(10); // up to speed

        long serverTick = getPlanetService().getTickCount();
        SyncBaseItemInfo late = builder.getSyncInfo();
        DecimalPosition serverPosition = late.getSyncPhysicalAreaInfo().getPosition();
        int delayTicks = 40; // 4 s: the builder drives only ~1.35 m/s
        tickPlanetService(delayTicks);
        DecimalPosition masterNow = builder.getAbstractSyncPhysical().getPosition();
        Assert.assertTrue("a delay long enough to matter: " + serverPosition.getDistance(masterNow) + " m",
                serverPosition.getDistance(masterNow) > 3);

        TickInfo tickInfo = new TickInfo();
        tickInfo.setTickCount(serverTick);
        tickInfo.setSyncBaseItemInfos(Collections.singletonList(late));
        slave.getBaseItemService().onTickInfo(serverTick + delayTicks, tickInfo);

        SyncBaseItem slaveBuilder = slave.getSyncItemContainerService().getSyncBaseItemSave(builder.getId());
        TestHelper.assertDecimalPosition("the worker is where the server is now, not where it was",
                masterNow, slaveBuilder.getAbstractSyncPhysical().getPosition(), 0.5);
        // The shared info is the server's again
        Assert.assertEquals(serverPosition, late.getSyncPhysicalAreaInfo().getPosition());
    }

    @Test
    public void tickInfoInTimeIsTakenAsItIs() {
        SyncPhysicalAreaInfo info = driving(new DecimalPosition(0, 0), 10, new DecimalPosition(100, 0));
        Assert.assertSame(info, StaleTickInfoPredictor.predict(info, 0, 5, 10));
    }

    @Test
    public void straight() {
        SyncPhysicalAreaInfo predicted = StaleTickInfoPredictor.predict(driving(new DecimalPosition(0, 0), 10, new DecimalPosition(100, 0)), 12, 5, 10);
        TestHelper.assertDecimalPosition(null, new DecimalPosition(12, 0), predicted.getPosition(), 0.0001);
        TestHelper.assertDecimalPosition(null, new DecimalPosition(10, 0), predicted.getVelocity(), 0.0001);
    }

    @Test
    public void roundACorner() {
        // 10 m/s for 1.5 s: 5 m to the corner, 10 m after it
        SyncPhysicalAreaInfo info = driving(new DecimalPosition(0, 0), 10, new DecimalPosition(5, 0), new DecimalPosition(5, 50));
        SyncPhysicalAreaInfo predicted = StaleTickInfoPredictor.predict(info, 15, 5, 10);
        TestHelper.assertDecimalPosition(null, new DecimalPosition(5, 10), predicted.getPosition(), 0.0001);
        Assert.assertEquals(Math.PI / 2, predicted.getAngle(), 0.0001);
        TestHelper.assertDecimalPosition(null, new DecimalPosition(0, 10), predicted.getVelocity(), 0.0001);
        Assert.assertEquals(Collections.singletonList(new DecimalPosition(5, 50)), predicted.getWayPositions());
    }

    @Test
    public void brakesTowardsTheEndLikeTheEngine() {
        // 10 m/s, 5 m/s²: braking distance 10 m, 30 m to go - 20 m at full speed in 2 s, then braking
        SyncPhysicalAreaInfo info = driving(new DecimalPosition(0, 0), 10, new DecimalPosition(30, 0));
        SyncPhysicalAreaInfo predicted = StaleTickInfoPredictor.predict(info, 20, 5, 10);
        TestHelper.assertDecimalPosition(null, new DecimalPosition(20, 0), predicted.getPosition(), 0.0001);

        predicted = StaleTickInfoPredictor.predict(info, 30, 5, 10);
        Assert.assertTrue("braking: " + predicted.getPosition(), predicted.getPosition().getX() > 26 && predicted.getPosition().getX() < 29);
        Assert.assertTrue("slower: " + predicted.getVelocity(), predicted.getVelocity().magnitude() < 7);

        predicted = StaleTickInfoPredictor.predict(info, 50, 5, 10);
        Assert.assertTrue("at the end: " + predicted.getPosition(), predicted.getPosition().getX() > 29.5 && predicted.getPosition().getX() <= 30);
    }

    /** Within the braking distance it was not predicted at all: a late info put the unit back by its delay. */
    @Test
    public void predictsWithinTheBrakingDistance() {
        SyncPhysicalAreaInfo info = driving(new DecimalPosition(0, 0), 10, new DecimalPosition(8, 0));
        SyncPhysicalAreaInfo predicted = StaleTickInfoPredictor.predict(info, 1, 5, 10);
        // brakes to 9.5 m/s, 0.95 m in the tick
        TestHelper.assertDecimalPosition(null, new DecimalPosition(0.95, 0), predicted.getPosition(), 0.0001);
        TestHelper.assertDecimalPosition(null, new DecimalPosition(9.5, 0), predicted.getVelocity(), 0.0001);
    }

    @Test
    public void speedsUpLikeTheEngine() {
        // 2 m/s, +1 m/s per second (0.1 per tick), top 2.5: 2.1, 2.2, 2.3, 2.4, 2.5, 2.5 for 0.1 s each
        SyncPhysicalAreaInfo predicted = StaleTickInfoPredictor.predict(driving(new DecimalPosition(0, 0), 2, new DecimalPosition(100, 0)), 6, 1, 2.5);
        TestHelper.assertDecimalPosition(null, new DecimalPosition(1.4, 0), predicted.getPosition(), 0.0001);
        TestHelper.assertDecimalPosition(null, new DecimalPosition(2.5, 0), predicted.getVelocity(), 0.0001);
    }

    @Test
    public void notMoreThanTheLimit() {
        SyncPhysicalAreaInfo predicted = StaleTickInfoPredictor.predict(driving(new DecimalPosition(0, 0), 10, new DecimalPosition(1000, 0)), 1000, 5, 10);
        double limit = 10 * 50 * PlanetService.TICK_FACTOR;
        TestHelper.assertDecimalPosition(null, new DecimalPosition(limit, 0), predicted.getPosition(), 0.0001);
    }

    @Test
    public void turningUnitIsTakenAsItIs() {
        // Faces north, its way goes east: it turns on the spot first
        SyncPhysicalAreaInfo info = driving(new DecimalPosition(0, 0), 2, new DecimalPosition(100, 0))
                .setAngle(Math.PI / 2)
                .setVelocity(DecimalPosition.createVector(Math.PI / 2, 2));
        Assert.assertSame(info, StaleTickInfoPredictor.predict(info, 5, 3, 17));
    }

    @Test
    public void standingUnitIsTakenAsItIs() {
        SyncPhysicalAreaInfo info = new SyncPhysicalAreaInfo().setPosition(new DecimalPosition(3, 4));
        Assert.assertSame(info, StaleTickInfoPredictor.predict(info, 10, 5, 10));
    }

    private static SyncPhysicalAreaInfo driving(DecimalPosition position, double speed, DecimalPosition... wayPositions) {
        DecimalPosition first = wayPositions[0];
        double angle = first.sub(position).angle();
        return new SyncPhysicalAreaInfo()
                .setPosition(position)
                .setAngle(angle)
                .setDesiredMoveAngle(angle)
                .setVelocity(DecimalPosition.createVector(angle, speed))
                .setWayPositions(Arrays.asList(wayPositions));
    }
}
