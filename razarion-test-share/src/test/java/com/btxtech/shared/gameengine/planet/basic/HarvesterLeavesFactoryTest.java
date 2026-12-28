package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.StaticGameConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.HarvesterType;
import com.btxtech.shared.gameengine.datatypes.itemtype.ResourceItemType;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncResourceItem;
import org.junit.Assert;
import org.junit.Test;

/**
 * A factory placed right at a crystal field: the harvester it makes is in reach of a crystal from the
 * factory's middle, where it is created. It harvested from there, inside the factory, and never came
 * out (local playtest 2026-12-28). Sizes as on PROD: factory 2.55, harvester 1 with reach 2.
 */
public class HarvesterLeavesFactoryTest extends BaseBasicTest {

    @Test
    public void harvestsOutsideTheFactory() {
        StaticGameConfig staticGameConfig = FallbackConfig.setupStaticGameConfig();
        for (BaseItemType type : staticGameConfig.getBaseItemTypes()) {
            if (type.getId() == FallbackConfig.FACTORY_ITEM_TYPE_ID) {
                type.getPhysicalAreaConfig().setRadius(2.55);
                type.getFactoryType().setRallyOffsetX(4).setRallyOffsetY(0);
            } else if (type.getId() == FallbackConfig.HARVESTER_ITEM_TYPE_ID) {
                type.setBuildup(2);
                type.getPhysicalAreaConfig().setRadius(1.0);
                type.setHarvesterType(new HarvesterType().progress(2.0).range(2));
            }
        }
        for (ResourceItemType type : staticGameConfig.getResourceItemTypes()) {
            type.setRadius(1);
        }
        setupMasterEnvironment(staticGameConfig);

        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBaseFull = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBaseFull, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        DecimalPosition factoryPosition = new DecimalPosition(104, 144);
        getCommandService().build(builder, factoryPosition, getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem factory = findSyncBaseItem(playerBaseFull, FallbackConfig.FACTORY_ITEM_TYPE_ID);
        getCommandService().move(builder, new DecimalPosition(140, 170));
        tickPlanetServiceBaseServiceActive();
        // A crystal 0.25 m off the factory's edge, away from the rally point
        SyncResourceItem crystal = getResourceService().createResource(FallbackConfig.RESOURCE_ITEM_TYPE_ID, factoryPosition.add(-3.8, 0), 0);

        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.HARVESTER_ITEM_TYPE_ID));
        SyncBaseItem harvester = null;
        for (int i = 0; i < 20 * 10 && harvester == null; i++) {
            tickPlanetService();
            harvester = playerBaseFull.getItems().stream().filter(item -> item.getItemType().getId() == FallbackConfig.HARVESTER_ITEM_TYPE_ID).findFirst().orElse(null);
        }
        Assert.assertNotNull(harvester);
        // The order that came first: auto harvest sends a new harvester to the nearest crystal
        getCommandService().harvest(harvester, crystal);
        tickPlanetServiceSeconds(15);

        Assert.assertTrue("Not harvesting", harvester.getSyncHarvester().isHarvesting());
        double fromFactory = harvester.getAbstractSyncPhysical().getPosition().getDistance(factoryPosition);
        Assert.assertTrue("Harvests inside the factory: " + fromFactory + " m from its middle", fromFactory >= 2.55 + 1.0 - 0.05);
    }
}
