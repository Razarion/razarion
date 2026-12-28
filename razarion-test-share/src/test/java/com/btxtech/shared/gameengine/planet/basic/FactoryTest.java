package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.config.StaticGameConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncFactory;
import com.btxtech.shared.gameengine.planet.PlanetService;
import org.junit.Assert;
import java.util.ArrayList;
import java.util.List;
import org.junit.Ignore;
import org.junit.Test;

/**
 * Created by Beat
 * on 17.11.2017.
 */
public class FactoryTest extends BaseBasicTest {

    @Test
    public void land() {
        setup();

        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().build(builder, new DecimalPosition(104, 144), getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem factory = findSyncBaseItem(playerBaseFull, FallbackConfig.FACTORY_ITEM_TYPE_ID);
        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        SyncFactory syncFactory = factory.getSyncFactory();
        Assert.assertEquals(0, syncFactory.getBuildup(), 0.0001);
        tickPlanetServiceSeconds(1);
        Assert.assertEquals(0.25, syncFactory.getBuildup(), 0.0001);
        tickPlanetServiceSeconds(1);
        Assert.assertEquals(0.5, syncFactory.getBuildup(), 0.0001);
        tickPlanetServiceSeconds(1);
        Assert.assertEquals(0.75, syncFactory.getBuildup(), 0.0001);
        tickPlanetServiceSeconds(1);
        Assert.assertEquals(0, syncFactory.getBuildup(), 0.0001);
        assertSyncItemCount(3, 0, 0);
        SyncBaseItem attacker = findSyncBaseItem(playerBaseFull, FallbackConfig.ATTACKER_ITEM_TYPE_ID);
        Assert.assertEquals(0, attacker.getBuildup(), 1);
        Assert.assertEquals(20, attacker.getHealth(), 1);

        // showDisplay();
    }

    @Test
    public void coastWater() {
        setup();

        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().build(builder, new DecimalPosition(175, 172), getBaseItemType(FallbackConfig.HARBOUR_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem harbour = findSyncBaseItem(playerBaseFull, FallbackConfig.HARBOUR_ITEM_TYPE_ID);
        getCommandService().fabricate(harbour, getBaseItemType(FallbackConfig.SHIP_ATTACKER_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        assertSyncItemCount(3, 0, 0);
        SyncBaseItem ship = findSyncBaseItem(playerBaseFull, FallbackConfig.SHIP_ATTACKER_ITEM_TYPE_ID);
        Assert.assertEquals(0, ship.getBuildup(), 1);
        Assert.assertEquals(30, ship.getHealth(), 1);

        // showDisplay();
    }

    @Test
    public void landBuildQueue() {
        setup();

        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().build(builder, new DecimalPosition(104, 144), getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem factory = findSyncBaseItem(playerBaseFull, FallbackConfig.FACTORY_ITEM_TYPE_ID);
        SyncFactory syncFactory = factory.getSyncFactory();

        // Fabricate three attackers back-to-back (no drain in between) so two get queued behind the
        // active one. All three queued commands execute in the next single tick.
        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        tickPlanetService();
        Assert.assertTrue(syncFactory.isActive());
        Assert.assertEquals(2, syncFactory.getBuildQueue().size());

        // Draining the whole queue produces all three units and leaves the factory idle.
        tickPlanetServiceBaseServiceActive();
        Assert.assertFalse(syncFactory.isActive());
        Assert.assertEquals(0, syncFactory.getBuildQueue().size());
        assertSyncItemCount(5, 0, 0); // builder + factory + 3 attackers

        // showDisplay();
    }

    @Test
    public void landBuildQueueCancel() {
        setup();

        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().build(builder, new DecimalPosition(104, 144), getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem factory = findSyncBaseItem(playerBaseFull, FallbackConfig.FACTORY_ITEM_TYPE_ID);
        SyncFactory syncFactory = factory.getSyncFactory();

        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        tickPlanetService();
        Assert.assertEquals(2, syncFactory.getBuildQueue().size());

        // Cancel one waiting entry -> queue shrinks, active build unaffected.
        getCommandService().cancelFactoryQueue(factory.getId(), 0);
        tickPlanetService();
        Assert.assertEquals(1, syncFactory.getBuildQueue().size());
        Assert.assertTrue(syncFactory.isActive());

        // Two units total remain (active + one queued).
        tickPlanetServiceBaseServiceActive();
        Assert.assertFalse(syncFactory.isActive());
        assertSyncItemCount(4, 0, 0); // builder + factory + 2 attackers

        // showDisplay();
    }

    /**
     * Six Vipers in the queue, factory and Viper as on PROD (factory radius 2.55, rally point 4 m off,
     * 1 s intro; Viper radius 1, 2 s build): one every 3 s. On the phone they came every 8.000 s -
     * each one waited the full 5 s spawn wait because the one before still stood where it is created
     * (PROD game_history 2026-12-28 17:23:12-17:23:52, phone test). Radar, powerplant and four idle
     * Vipers in front of the door as there do not slow it down - the 8 s were not the way out.
     */
    @Test
    public void sixVipersComeOutOneAfterTheOther() {
        StaticGameConfig staticGameConfig = FallbackConfig.setupStaticGameConfig();
        for (BaseItemType type : staticGameConfig.getBaseItemTypes()) {
            if (type.getId() == FallbackConfig.FACTORY_ITEM_TYPE_ID) {
                type.getPhysicalAreaConfig().setRadius(2.55);
                type.getFactoryType().setProgress(1).setAnimationIntroSeconds(1).setAnimationOutroSeconds(2).setRallyOffsetX(4).setRallyOffsetY(0);
            } else if (type.getId() == FallbackConfig.CONSUMER_ITEM_TYPE_ID) {
                type.getPhysicalAreaConfig().setRadius(2.05);
            } else if (type.getId() == FallbackConfig.ATTACKER_ITEM_TYPE_ID) {
                type.setBuildup(2);
                type.getPhysicalAreaConfig().setRadius(1.0);
                type.getPhysicalAreaConfig().setSpeed(17.0);
                type.getPhysicalAreaConfig().setAcceleration(3.0);
                type.getPhysicalAreaConfig().setAngularVelocity(3.0);
            }
        }
        setupMasterEnvironment(staticGameConfig);

        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().build(builder, new DecimalPosition(104, 144), getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem factory = findSyncBaseItem(playerBaseFull, FallbackConfig.FACTORY_ITEM_TYPE_ID);
        SyncFactory syncFactory = factory.getSyncFactory();
        // Radar and powerplant as on PROD: 0.5 m beside the factory
        getCommandService().build(builder, new DecimalPosition(104 - 5, 144 - 1), getBaseItemType(FallbackConfig.CONSUMER_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        getCommandService().build(builder, new DecimalPosition(104 + 1, 144 + 5), getBaseItemType(FallbackConfig.GENERATOR_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        getCommandService().move(builder, new DecimalPosition(130, 170));
        tickPlanetServiceBaseServiceActive();

        // The Vipers the player brought along from his first base, standing in front of the door
        for (int i = 0; i < 4; i++) {
            getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        }
        tickPlanetServiceBaseServiceActive();
        DecimalPosition factoryPos = factory.getAbstractSyncPhysical().getPosition();
        DecimalPosition[] crowd = {factoryPos.add(4, 0), factoryPos.add(4, 2.2), factoryPos.add(4, -2.2), factoryPos.add(6.2, 1.1)};
        int c = 0;
        List<SyncBaseItem> crowdUnits = new ArrayList<>();
        for (SyncBaseItem item : playerBaseFull.getItems()) {
            if (item.getItemType().getId() == FallbackConfig.ATTACKER_ITEM_TYPE_ID) {
                crowdUnits.add(item);
            }
        }
        for (SyncBaseItem unit : crowdUnits) {
            getCommandService().move(unit, crowd[c++]);
        }
        tickPlanetServiceBaseServiceActive();
        int before = crowdUnits.size();

        for (int i = 0; i < 6; i++) {
            getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        }
        tickPlanetService();
        List<Double> spawnSeconds = new ArrayList<>();
        int ticks = 0;
        int known = before;
        while ((syncFactory.isActive() || spawnSeconds.size() < 6) && ticks < 120 * PlanetService.TICKS_PER_SECONDS) {
            tickPlanetService();
            ticks++;
            int attackers = 0;
            for (SyncBaseItem item : playerBaseFull.getItems()) {
                if (item.getItemType().getId() == FallbackConfig.ATTACKER_ITEM_TYPE_ID) {
                    attackers++;
                }
            }
            while (known < attackers) {
                known++;
                spawnSeconds.add((double) ticks / PlanetService.TICKS_PER_SECONDS);
            }
        }
        Assert.assertEquals(6, spawnSeconds.size());
        for (int i = 1; i < spawnSeconds.size(); i++) {
            double gap = spawnSeconds.get(i) - spawnSeconds.get(i - 1);
            Assert.assertTrue("Viper " + (i + 1) + " came " + gap + " s after the one before: " + spawnSeconds, gap < 3.5);
        }
    }

    @Test
    public void landMultiple() {
        setup();

        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().build(builder, new DecimalPosition(104, 144), getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem factory = findSyncBaseItem(playerBaseFull, FallbackConfig.FACTORY_ITEM_TYPE_ID);

        for (int i = 0; i < 10; i++) {
            getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
            tickPlanetServiceBaseServiceActive();
        }
        assertSyncItemCount(12, 0, 0);

        // showDisplay();
    }
}
