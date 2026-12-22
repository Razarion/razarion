package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.BotAttackCommandConfig;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import org.junit.Ignore;
import org.junit.Test;

import java.util.Collections;

/**
 * Created by Beat
 * on 18.11.2017.
 */
public class AttackTest extends BaseBasicTest {
    @Test
    public void land() {
        setup();

        // Setup target land bot
        SyncBaseItem botItem = setupBot("Kenny", FallbackConfig.HARVESTER_ITEM_TYPE_ID, new DecimalPosition(230, 90), 1);

        // Human base
        UserContext userContext = createLevel1UserContext();
        DaggerSlaveEmulator permSlave = new DaggerSlaveEmulator();
        permSlave.connectToMaster(userContext, this);
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        permSlave.tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().build(builder, new DecimalPosition(104, 144), getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        permSlave.tickPlanetServiceBaseServiceActive();
        SyncBaseItem factory = findSyncBaseItem(playerBaseFull, FallbackConfig.FACTORY_ITEM_TYPE_ID);
        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        permSlave.tickPlanetServiceBaseServiceActive();
        SyncBaseItem attacker = findSyncBaseItem(playerBaseFull, FallbackConfig.ATTACKER_ITEM_TYPE_ID);

        assertSyncItemCount(4, 0, 0);
        permSlave.assertSyncItemCount(4, 0, 0);

        // Attack
        getCommandService().attack(attacker, botItem, true);
        tickPlanetServiceBaseServiceActive();
        permSlave.tickPlanetServiceBaseServiceActive();

        assertSyncItemCount(3, 0, 0);
        permSlave.assertSyncItemCount(3, 0, 0);

        // showDisplay();
    }

    @Ignore("Positions on the test height map that was replaced on 2026-05-21 - they lie on other ground now. Needs positions on today's map (2026-12-22)")
    @Test
    public void waterLandAttack() {
        setup();

        // Setup attacker water bot
        setupBot("Kenny2", FallbackConfig.SHIP_ATTACKER_ITEM_TYPE_ID, new DecimalPosition(140, 222), 2);

        // Human water target base
        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().build(builder, new DecimalPosition(104, 144), getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem factory = findSyncBaseItem(playerBaseFull, FallbackConfig.FACTORY_ITEM_TYPE_ID);
        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.HARVESTER_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem target = findSyncBaseItem(playerBaseFull, FallbackConfig.HARVESTER_ITEM_TYPE_ID);
        getCommandService().move(target, new DecimalPosition(133, 185));
        tickPlanetServiceBaseServiceActive();

        assertSyncItemCount(4, 0, 0);

        // Attack
        BotAttackCommandConfig botAttackCommandConfig = new BotAttackCommandConfig();
        botAttackCommandConfig.setBotAuxiliaryId(2);
        botAttackCommandConfig.setTargetItemTypeId(FallbackConfig.HARVESTER_ITEM_TYPE_ID);
        botAttackCommandConfig.setTargetSelection(new PlaceConfig().position(new DecimalPosition(133, 185)).radius(100.0));
        botAttackCommandConfig.setActorItemTypeId(FallbackConfig.SHIP_ATTACKER_ITEM_TYPE_ID);
        getBotService().executeCommands(Collections.singletonList(botAttackCommandConfig));

        tickPlanetServiceBaseServiceActive();
        assertSyncItemCount(3, 0, 0);

    }

    @Ignore("Positions on the test height map that was replaced on 2026-05-21 - they lie on other ground now. Needs positions on today's map (2026-12-22)")
    @Test
    public void landWaterAttack() {
        setup();

        // Setup target water bot
        SyncBaseItem botItem = setupBot("Kenny3", FallbackConfig.SHIP_HARVESTER_ITEM_TYPE_ID, new DecimalPosition(145, 199), 2);

        // Human land base
        UserContext userContext = createLevel1UserContext();
        DaggerSlaveEmulator permSlave = new DaggerSlaveEmulator();
        permSlave.connectToMaster(userContext, this);
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        permSlave.tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().build(builder, new DecimalPosition(104, 144), getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        permSlave.tickPlanetServiceBaseServiceActive();
        SyncBaseItem factory = findSyncBaseItem(playerBaseFull, FallbackConfig.FACTORY_ITEM_TYPE_ID);
        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        permSlave.tickPlanetServiceBaseServiceActive();
        SyncBaseItem attacker = findSyncBaseItem(playerBaseFull, FallbackConfig.ATTACKER_ITEM_TYPE_ID);

        assertSyncItemCount(4, 0, 0);
        permSlave.assertSyncItemCount(4, 0, 0);

        // Attack
        getCommandService().attack(attacker, botItem, true);
        tickPlanetServiceBaseServiceActive();
        permSlave.tickPlanetServiceBaseServiceActive();
        // tickPlanetService(10000);

        assertSyncItemCount(3, 0, 0);
        permSlave.assertSyncItemCount(3, 0, 0);

        // showDisplay();
    }
}
