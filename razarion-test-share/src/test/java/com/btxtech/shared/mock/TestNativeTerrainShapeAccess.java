package com.btxtech.shared.mock;

import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.datatypes.Uint16ArrayEmu;
import com.btxtech.shared.dto.TerrainObjectPosition;
import com.btxtech.shared.gameengine.TerrainTypeService;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotConfig;
import com.btxtech.shared.gameengine.planet.bot.BotService;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainShapeManager;
import com.btxtech.shared.gameengine.planet.terrain.container.json.NativeTerrainShape;
import com.btxtech.shared.gameengine.planet.terrain.container.json.NativeTerrainShapeAccess;
import com.btxtech.shared.mocks.TestUint16Array;
import com.btxtech.shared.system.alarm.AlarmService;

import jakarta.inject.Inject;
import jakarta.inject.Singleton;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.Consumer;
import java.util.zip.GZIPInputStream;

import static com.btxtech.shared.utils.CollectionUtils.convertToUnsignedIntArray;

@Singleton
public class TestNativeTerrainShapeAccess implements NativeTerrainShapeAccess {
    private final TerrainTypeService terrainTypeService;
    private final AlarmService alarmService;
    private PlanetConfig planetConfig;
    private int[] groundHeightMap;
    /** Non-null: every node has this uint16 height, see #useFlatGround. */
    private Integer flatGroundHeight;
    private List<BotConfig> botConfigs = new ArrayList<>();
    /** Empty unless a test asks for terrain objects - the recorded scenarios were made without them. */
    private List<TerrainObjectPosition> terrainObjectPositions = Collections.emptyList();

    @Inject
    public TestNativeTerrainShapeAccess(TerrainTypeService terrainTypeService,
                                        AlarmService alarmService) {
        this.terrainTypeService = terrainTypeService;
        this.alarmService = alarmService;
    }

    @Override
    public void load(int planetId, int tileXCount, int tileYCount, Index startTile, Consumer<NativeTerrainShape> loadedCallback, Consumer<String> failCallback) {
        TerrainShapeManager terrainShapeManager = new TerrainShapeManager(
                planetConfig,
                terrainTypeService,
                alarmService,
                terrainObjectPositions,
                Collections.emptyList(),
                botConfigs != null ? BotService.generateBotGrounds(botConfigs) : Collections.emptyList()
        );
        loadedCallback.accept(terrainShapeManager.toNativeTerrainShape());
    }

    @Override
    public Uint16ArrayEmu createTileGroundHeightMap(Index terrainTileIndex) {
        return new TestUint16Array(new int[]{});
    }

    @Override
    public int getGroundHeightAt(int index) {
        if (flatGroundHeight != null) {
            return flatGroundHeight;
        }
        if (groundHeightMap == null) {
            throw new IllegalStateException("groundHeightMap == null");
        }
        // Test planets (e.g. ScenarioBaseTest's 5120x512) are larger than the bundled
        // CompressedHeightMap.bin (4 tiles). Wrap the index so any planet position
        // produces a valid LAND-ish height rather than an out-of-bounds crash.
        int wrapped = ((index % groundHeightMap.length) + groundHeightMap.length) % groundHeightMap.length;
        return groundHeightMap[wrapped];
    }

    /**
     * Level land of this height everywhere, instead of the bundled height map. The bundled map has
     * four tiles and repeats itself on a larger planet, so on a 5120 m test planet the ground under a
     * scenario changed whenever the map was replaced (2026-05-21): start points of the move
     * scenarios came to lie on slopes and in water. A scenario that wants an obstacle places one.
     */
    public void useFlatGround(double heightMeters) {
        flatGroundHeight = (int) Math.round((heightMeters - com.btxtech.shared.gameengine.planet.terrain.TerrainUtil.HEIGHT_MIN) / com.btxtech.shared.gameengine.planet.terrain.TerrainUtil.HEIGHT_PRECISION);
    }

    public void setPlanetConfig(PlanetConfig planetConfig) {
        this.planetConfig = planetConfig;
    }

    public void setTerrainObjectPositions(List<TerrainObjectPosition> terrainObjectPositions) {
        this.terrainObjectPositions = terrainObjectPositions;
    }

    public void setBotConfigs(List<BotConfig> botConfigs) {
        this.botConfigs = botConfigs;
    }

    public void loadHeightMap(String expectedResource, Class resourceLoader) {
        try {
            InputStream inputStream = resourceLoader.getResourceAsStream(expectedResource);
            if (inputStream == null) {
                throw new IOException("No Resource " + expectedResource + " found in " + resourceLoader);
            }
            GZIPInputStream gis = new GZIPInputStream(inputStream);
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();

            byte[] tmp = new byte[256];
            int n;
            while ((n = gis.read(tmp)) != -1) {
                buffer.write(tmp, 0, n);
            }

            groundHeightMap = convertToUnsignedIntArray(buffer.toByteArray());
        } catch (Throwable t) {
            throw new RuntimeException(t);
        }
    }


}
