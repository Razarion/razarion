package com.btxtech.shared.gameengine.planet.pathing.move;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.datatypes.Vertex;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.dto.TerrainObjectConfig;
import com.btxtech.shared.dto.TerrainObjectPosition;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.datatypes.config.StaticGameConfig;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.terrain.DaggerTerrainServiceTestBase;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.planet.testframework.LinkedGame;
import com.btxtech.shared.gameengine.planet.testframework.SyncCondition;
import com.btxtech.shared.gameengine.planet.testframework.SyncReport;
import org.junit.Assert;
import org.junit.Before;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * The worker drives a unit out of a cluster of plants the way the server does.
 * <p>
 * Until 2026-12-15 plants stopped a unit, and the server let a stuck one brush through them for 3 s; since
 * then units drive through plants, on the server and in the worker alike. What happened before:
 * The worker did not know about it: its ORCA kept the unit wedged, standing, while the server drove it out,
 * and every sync put it metres forward. PROD 13.12.2026 (Hawk-36): all 11 [SyncSnap] lines with the worker
 * standing (localSpeed 0, crowded) and the server driving (serverVel 4-9 m/s) were in clusters of plants -
 * Vipers on the way to a box and to bots, a Badger on its way to a transporter. The player saw the group
 * "twitch extremely" around the plants.
 * <p>
 * Same cluster as {@link PlantClusterEscapeTest}.
 */
public class PlantClusterSlaveSyncTest extends DaggerTerrainServiceTestBase {
    private static final double OFFSET_X = -500;
    private static final double OFFSET_Y = -350;
    private static final double[][] PLANTS = {
            {563, 396, 0.5}, {563, 399, 0.4}, {561, 397, 0.45}, {560, 403, 0.45}, {561, 401, 0.5}, {560, 400, 0.55},
            {560, 404, 0.55}, {563, 402, 0.45}, {563, 403, 0.4}, {559, 403, 0.55}, {557, 401, 0.45}};
    private static final double[][] VIPERS = {
            {559.80, 394.70}, {561.50, 395.70}, {559.60, 401.60}, {561.80, 399.70}, {559.60, 396.70}, {560.30, 398.50}};
    /**
     * The slave here applies the tick info of a tick one tick later than the master ran it, so a Viper at
     * full speed is 1.7 m apart without any divergence. [SyncSnap] reports from 3 m; when only the
     * server let the units through the plants, the worker fell 11.6 m behind.
     */
    private static final double MAX_GAP = 3;
    private final List<TerrainObjectPosition> positions = new ArrayList<>();

    @Before
    public void before() {
        positions.clear();
        StaticGameConfig staticGameConfig = FallbackConfig.setupStaticGameConfig();
        staticGameConfig.getBaseItemTypes().stream()
                .filter(type -> type.getId() == FallbackConfig.MOVING_TEST_ITEM_TYPE_ID)
                .forEach(type -> type.getPhysicalAreaConfig().setRadius(1.0));
        List<TerrainObjectConfig> configs = new ArrayList<>();
        for (double[] plant : PLANTS) {
            int id = configs.size() + 1;
            configs.add(new TerrainObjectConfig().id(id).radius(plant[2]));
            positions.add(new TerrainObjectPosition().id(id).terrainObjectConfigId(id).scale(new Vertex(1, 1, 1))
                    .position(new DecimalPosition(plant[0] + OFFSET_X, plant[1] + OFFSET_Y)));
        }
        staticGameConfig.setTerrainObjectConfigs(configs);
        PlanetConfig planetConfig = FallbackConfig.setupPlanetConfig();
        planetConfig.setSize(new DecimalPosition(512, 512));
        setupEnvironment(staticGameConfig, planetConfig);
        getTestNativeTerrainShapeAccess().setPlanetConfig(planetConfig);
        getTestNativeTerrainShapeAccess().setTerrainObjectPositions(positions);
        getPlanetService().initialise(getPlanetConfig(), GameEngineMode.MASTER, setupMasterPlanetConfig(), null, () -> getPlanetService().start(), null);
    }

    @Test
    public void workerDrivesOutOfThePlantsWithTheServer() {
        UserContext userContext = createLevel1UserContext();
        DaggerSlaveEmulator slave = new DaggerSlaveEmulator();
        slave.connectToMaster(userContext, this, terrain -> {
            terrain.setPlanetConfig(getPlanetConfig());
            terrain.setTerrainObjectPositions(positions);
        });
        PlayerBaseFull playerBase = getBaseItemService().createHumanBase(0, userContext.getLevelId(), Collections.emptyMap(), userContext.getUserId(), userContext.getName());
        playerBase.setResources(Double.MAX_VALUE);
        List<SyncBaseItem> units = new ArrayList<>();
        for (double[] viper : VIPERS) {
            units.add(spawn(new DecimalPosition(viper[0] + OFFSET_X, viper[1] + OFFSET_Y), playerBase));
        }
        tickBoth(slave, 2);
        DecimalPosition destination = new DecimalPosition(140, 120);
        for (int i = 0; i < units.size(); i++) {
            getCommandService().move(units.get(i), destination.add(i * 3, 0));
        }

        tickBoth(slave, 1); // the orders are executed in the next tick
        Assert.assertTrue(units.stream().allMatch(unit -> unit.getSyncPhysicalMovable().hasDestination()));
        double worst = 0;
        String worstAt = "";
        for (int tick = 0; tick < 300 && units.stream().anyMatch(unit -> unit.getSyncPhysicalMovable().hasDestination()); tick++) {
            tickBoth(slave, 1);
            for (SyncBaseItem unit : units) {
                DecimalPosition server = unit.getAbstractSyncPhysical().getPosition();
                DecimalPosition worker = slave.getSyncItemContainerService().getSyncBaseItemSave(unit.getId()).getAbstractSyncPhysical().getPosition();
                double gap = server.getDistance(worker);
                if (gap > worst) {
                    worst = gap;
                    worstAt = "unit " + unit.getId() + " tick " + tick + " server " + server + " worker " + worker;
                }
            }
        }
        Assert.assertTrue("the worker fell " + String.format("%.2f", worst) + " m behind the server: " + worstAt, worst < MAX_GAP);
    }

    /**
     * The same drive through the browser of the player, see {@link LinkedGame}: on a desktop, in a mobile network and on a
     * phone under load.
     */
    @Test
    public void driveOutOfThePlantsOnEveryBrowser() {
        List<SyncCondition> conditions = SyncCondition.all();
        List<SyncReport> reports = new ArrayList<>();
        for (SyncCondition condition : conditions) {
            if (!reports.isEmpty()) {
                before(); // fresh world
            }
            UserContext userContext = createLevel1UserContext();
            PlayerBaseFull playerBase = getBaseItemService().createHumanBase(0, userContext.getLevelId(), Collections.emptyMap(), userContext.getUserId(), userContext.getName());
            playerBase.setResources(Double.MAX_VALUE);
            List<SyncBaseItem> units = new ArrayList<>();
            for (double[] viper : VIPERS) {
                units.add(spawn(new DecimalPosition(viper[0] + OFFSET_X, viper[1] + OFFSET_Y), playerBase));
            }
            tickPlanetService();
            DaggerSlaveEmulator slave = new DaggerSlaveEmulator();
            slave.connectToMaster(userContext, this, terrain -> {
                terrain.setPlanetConfig(getPlanetConfig());
                terrain.setTerrainObjectPositions(positions);
            });
            LinkedGame game = condition.apply(new LinkedGame(this, slave));
            IdsDto ids = new IdsDto();
            ids.setIds(new ArrayList<>(units.stream().map(SyncBaseItem::getId).toList()));
            game.slaveCommands().move(ids, new DecimalPosition(140, 120));
            game.runUntil(() -> units.stream().anyMatch(unit -> unit.getSyncPhysicalMovable().hasDestination()), 5000);
            Assert.assertTrue(condition.name() + ": still driving", game.runUntil(() -> units.stream().noneMatch(unit -> unit.getSyncPhysicalMovable().hasDestination()), 60_000));
            game.runMillis(2000);
            reports.add(game.getReport());
        }
        System.out.println("### 6 out of the plants");
        for (int i = 0; i < reports.size(); i++) {
            System.out.println(String.format("  %-17s %s", conditions.get(i).name(), reports.get(i)));
        }
        for (SyncReport report : reports) {
            Assert.assertTrue("corrections: " + report, report.maxJump() <= 0.05);
        }
    }

    private void tickBoth(DaggerSlaveEmulator slave, int ticks) {
        for (int i = 0; i < ticks; i++) {
            tickPlanetService();
            slave.tickPlanetService();
        }
    }

    private SyncBaseItem spawn(DecimalPosition position, PlayerBaseFull playerBase) {
        try {
            return getBaseItemService().spawnSyncBaseItem(getTestShareDagger().itemTypeService().getBaseItemType(FallbackConfig.MOVING_TEST_ITEM_TYPE_ID), position, 0, playerBase, true);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
