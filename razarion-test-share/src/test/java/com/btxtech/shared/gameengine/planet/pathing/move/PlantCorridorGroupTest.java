package com.btxtech.shared.gameengine.planet.pathing.move;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.datatypes.Vertex;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.dto.TerrainObjectConfig;
import com.btxtech.shared.dto.TerrainObjectPosition;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.datatypes.config.StaticGameConfig;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncPhysicalMovable;
import com.btxtech.shared.gameengine.planet.terrain.DaggerTerrainServiceTestBase;
import com.btxtech.shared.gameengine.planet.terrain.TerrainUtil;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainAnalyzer;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import org.junit.Assert;
import org.junit.Before;
import org.junit.Test;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;

/**
 * A group of Vipers drives north through the plants between the L10 Spire camps and the L11 Uplink
 * camps, and every one of them arrives.
 * <p>
 * Local test 2026-12-15 (Sierra-30, L11, quest 412): the group on its way from a Spire camp at
 * (807,451) to an Uplink camp at (751,648) left a Viper behind in the plants again and again.
 * Server: "[PathingStuck] gave up item=5948 pos=(784.57/615.39) dest=(758.95/647.62) remaining=41.17
 * replans=3 nearestUnit=Viper#5944@0.93 sameDest=4" - next to a row of palms, ferns and banana plants
 * at 784 / 609-622 - and "replan returned the identical path" at (756.55/637.92), in a clump of
 * bushes at 755-763 / 637-643.
 * <p>
 * The ground is PROD planet 117 in x 620-940, y 480-800: its heights (pathing/plant-corridor-117-heights.bin.gz,
 * 2 x 2 tiles in the layout of the planet's height map) and every terrain object with a radius
 * (pathing/plant-corridor-117-objects.csv, x,y,radius of its config as the TerrainAnalyzer takes it).
 */
public class PlantCorridorGroupTest extends DaggerTerrainServiceTestBase {
    private static final double OFFSET_X = -620;
    private static final double OFFSET_Y = -480;
    private static final int MAX_TICKS = 1500;
    private final List<TerrainObjectPosition> positions = new ArrayList<>();

    @Before
    public void before() throws Exception {
        StaticGameConfig staticGameConfig = FallbackConfig.setupStaticGameConfig();
        // A Viper's footprint
        staticGameConfig.getBaseItemTypes().stream()
                .filter(type -> type.getId() == FallbackConfig.MOVING_TEST_ITEM_TYPE_ID)
                .forEach(type -> type.getPhysicalAreaConfig().setRadius(1.0));
        List<TerrainObjectConfig> configs = new ArrayList<>();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(getClass().getResourceAsStream("/pathing/plant-corridor-117-objects.csv"), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.isBlank()) {
                    continue;
                }
                String[] values = line.split(",");
                int id = configs.size() + 1;
                configs.add(new TerrainObjectConfig().id(id).radius(Double.parseDouble(values[2])));
                positions.add(new TerrainObjectPosition().id(id).terrainObjectConfigId(id).scale(new Vertex(1, 1, 1))
                        .position(prod(Double.parseDouble(values[0]), Double.parseDouble(values[1]))));
            }
        }
        staticGameConfig.setTerrainObjectConfigs(configs);
        PlanetConfig planetConfig = FallbackConfig.setupPlanetConfig();
        planetConfig.setSize(new DecimalPosition(320, 320));
        setupEnvironment(staticGameConfig, planetConfig);
        getTestNativeTerrainShapeAccess().loadHeightMap("/pathing/plant-corridor-117-heights.bin.gz", PlantCorridorGroupTest.class);
        getTestNativeTerrainShapeAccess().setPlanetConfig(planetConfig);
        getTestNativeTerrainShapeAccess().setTerrainObjectPositions(positions);
        getPlanetService().initialise(getPlanetConfig(), GameEngineMode.MASTER, setupMasterPlanetConfig(), null, () -> getPlanetService().start(), null);
    }

    @Test
    public void nineVipersFromTheSpireCampReachTheUplink() {
        // L11 has nine Vipers (quest 419); they gather south of the plants after the Spire camp.
        driveGroup(prod(790, 535), 9, prod(758.95, 647.62));
    }

    @Test
    public void sixVipersFromTheSpireCampReachTheUplink() {
        driveGroup(prod(790, 535), 6, prod(758.95, 647.62));
    }

    @Test
    public void vipersFromTheEastReachTheUplink() {
        driveGroup(prod(805, 590), 9, prod(758.95, 647.62));
    }

    @Test
    public void vipersOnTheWayToTheNextUplink() {
        // The replan of the identical path: from the bushes at 756/638 on to 869/739
        driveGroup(prod(750, 625), 9, prod(869.63, 739.56));
    }

    /**
     * Local test 2026-12-15: a Viper from (747,346) to (758,757) stopped in front of plants four times, 50 s
     * instead of 33 s. A* did not see most of the plants (no node centre inside), ORCA did.
     */
    @Test
    public void aViperDrivesThroughPlantsWithoutStopping() {
        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBase = getBaseItemService().createHumanBase(0, userContext.getLevelId(), Collections.emptyMap(), userContext.getUserId(), userContext.getName());
        SyncBaseItem unit = spawn(prod(805, 535), playerBase);
        tickPlanetService();
        DecimalPosition destination = prod(758, 757);
        getCommandService().move(new IdsDto().ids(Collections.singletonList(unit.getId())), destination);
        tickPlanetService(); // the order is executed in the next tick
        SyncPhysicalMovable movable = unit.getSyncPhysicalMovable();
        boolean underWay = false;
        int ticks = 0;
        while (movable.hasDestination() && ticks < MAX_TICKS) {
            tickPlanetService();
            ticks++;
            double speed = movable.getVelocity() != null ? movable.getVelocity().magnitude() : 0;
            underWay |= speed > 10;
            if (underWay && movable.getPosition().getDistance(destination) > 40) {
                Assert.assertTrue("stopped at " + movable.getPosition().add(-OFFSET_X, -OFFSET_Y) + " speed " + speed + " tick " + ticks, speed > 3);
            }
        }
        Assert.assertTrue("remaining " + movable.getPosition().getDistance(destination), movable.getPosition().getDistance(destination) < 2);
    }

    /** Units drive through plants and round rocks; a place to build on is free of both. */
    @Test
    public void plantsBlockBuildingOnlyRocksBlockDrivingToo() {
        TerrainAnalyzer terrainAnalyzer = getTerrainService().getTerrainAnalyzer();
        int plants = 0;
        int rocks = 0;
        for (TerrainObjectPosition position : positions) {
            double radius = getTerrainService().getTerrainAnalyzer().getTerrainShapeManager().getTerrainTypeService()
                    .getTerrainObjectConfig(position.getTerrainObjectConfigId()).getRadius();
            Index node = TerrainUtil.terrainPositionToNodeIndex(position.getPosition());
            if (radius >= 1.25) {
                rocks++;
                Assert.assertEquals(TerrainType.BLOCKED, terrainAnalyzer.getDriveTerrainType(node));
                Assert.assertEquals(TerrainType.BLOCKED, terrainAnalyzer.getTerrainType(node));
                Assert.assertFalse(terrainAnalyzer.getObstacles(position.getPosition(), 0.5).isEmpty());
            } else if (terrainAnalyzer.getTerrainType(node) == TerrainType.BLOCKED && terrainAnalyzer.getDriveTerrainType(node) == TerrainType.LAND) {
                plants++;
            }
        }
        Assert.assertTrue("rocks " + rocks, rocks > 0);
        Assert.assertTrue("plants " + plants, plants > 50);
    }

    private void driveGroup(DecimalPosition center, int count, DecimalPosition destination) {
        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBase = getBaseItemService().createHumanBase(0, userContext.getLevelId(), Collections.emptyMap(), userContext.getUserId(), userContext.getName());
        playerBase.setResources(Double.MAX_VALUE);
        List<SyncBaseItem> units = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            units.add(spawn(center.add((i % 3 - 1) * 3.0, (i / 3 - 1) * 3.0), playerBase));
        }
        tickPlanetService();
        getCommandService().move(new IdsDto().ids(units.stream().map(SyncBaseItem::getId).collect(Collectors.toList())), destination);
        tickPlanetService(); // the orders are executed in the next tick
        int ticks = 0;
        while (units.stream().anyMatch(unit -> unit.getSyncPhysicalMovable().hasDestination()) && ticks < MAX_TICKS) {
            tickPlanetService();
            ticks++;
        }
        StringBuilder report = new StringBuilder();
        boolean allThere = true;
        for (SyncBaseItem unit : units) {
            SyncPhysicalMovable movable = unit.getSyncPhysicalMovable();
            double remaining = movable.getPosition().getDistance(destination);
            boolean there = remaining < 15 && !movable.isDestinationUnreachable();
            allThere &= there;
            report.append(System.lineSeparator()).append("  unit ").append(unit.getId())
                    .append(" at ").append(movable.getPosition().add(-OFFSET_X, -OFFSET_Y))
                    .append(" remaining ").append(String.format("%.1f", remaining))
                    .append(movable.hasDestination() ? " STILL MOVING" : "")
                    .append(movable.isDestinationUnreachable() ? " GAVE UP" : "");
        }
        Assert.assertTrue(count + " Vipers, " + ticks + " ticks:" + report, allThere);
    }


    private static DecimalPosition prod(double x, double y) {
        return new DecimalPosition(x + OFFSET_X, y + OFFSET_Y);
    }

    private SyncBaseItem spawn(DecimalPosition position, PlayerBaseFull playerBase) {
        try {
            return getBaseItemService().spawnSyncBaseItem(getTestShareDagger().itemTypeService().getBaseItemType(FallbackConfig.MOVING_TEST_ITEM_TYPE_ID), position, 0, playerBase, true);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
