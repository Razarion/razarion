package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.command.LoadContainerCommand;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import org.junit.Assert;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

/**
 * A unit sent to a container on a way that ends short of it drives on and gets loaded.
 * <p>
 * PROD 13.12.2026 (Hawk-36, quest 498 "Load the Badger"): the Badger stood 980 m from the transporter, the
 * search in the worker gave up short of it ([SlowPath] 2.8 s, shortOfDestination=true). At the end of the
 * way the load stayed active and the Badger stood still until the player ordered it again, twice.
 */
public class LoadContainerShortWayTest extends BaseBasicTest {

    @Test
    public void aWayShortOfTheContainerIsPlannedAgain() {
        setup();
        HumanBaseContext humanBaseContext = createHumanBaseBFA();
        // In the water nearest to the base (the harbour is not built in this set-up)
        com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType transporterType = getBaseItemType(FallbackConfig.SHIP_TRANSPORTER_ITEM_TYPE_ID);
        DecimalPosition base = humanBaseContext.getBuilder().getAbstractSyncPhysical().getPosition();
        DecimalPosition water = null;
        for (int x = 0; x < 320; x += 4) {
            for (int y = 0; y < 320; y += 4) {
                DecimalPosition candidate = new DecimalPosition(x, y);
                if (getTerrainService().getTerrainAnalyzer().isTerrainTypeAllowed(com.btxtech.shared.gameengine.planet.terrain.container.TerrainType.WATER, candidate, transporterType.getPhysicalAreaConfig().getRadius() + 4)
                        && (water == null || candidate.getDistance(base) < water.getDistance(base))) {
                    water = candidate;
                }
            }
        }
        Assert.assertNotNull("water on the test planet", water);
        SyncBaseItem transporter;
        try {
            transporter = getBaseItemService().spawnSyncBaseItem(transporterType, water, 0, humanBaseContext.getPlayerBaseFull(), true);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
        tickPlanetServiceBaseServiceActive();

        SyncBaseItem unit = humanBaseContext.getBuilder();
        double range = transporter.getBaseItemType().getItemContainerType().getRange();
        SimplePath full = getPathingService().setupPathToDestination(unit, range, transporter);
        // The way as a search that gave up would give it: it ends well out of range
        List<DecimalPosition> shortWay = new ArrayList<>();
        for (DecimalPosition wayPosition : full.getWayPositions()) {
            shortWay.add(wayPosition);
            if (transporter.getAbstractSyncPhysical().getDistance(wayPosition, 0) < range + 15) {
                break;
            }
        }
        DecimalPosition end = shortWay.get(shortWay.size() - 1);
        Assert.assertTrue("the short way ends out of range", transporter.getAbstractSyncPhysical().getDistance(end, 0) > range + 5);
        SimplePath path = new SimplePath();
        path.setWayPositions(shortWay);
        path.setShortOfDestination(true);
        LoadContainerCommand command = new LoadContainerCommand();
        command.setId(unit.getId());
        command.setItemContainer(transporter.getId());
        command.setSimplePath(path);
        command.updateTimeStamp();
        getCommandService().executeCommand(command);

        for (int tick = 0; tick < 600 && unit.getContainedIn() == null; tick++) {
            tickPlanetService();
        }
        Assert.assertEquals("loaded, standing at " + unit.getAbstractSyncPhysical().getPosition(), transporter, unit.getContainedIn());
    }
}
