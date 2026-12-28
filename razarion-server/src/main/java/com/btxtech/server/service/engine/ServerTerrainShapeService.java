package com.btxtech.server.service.engine;

import com.btxtech.server.service.ContentDigest;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.ServerGameEngineConfig;
import com.btxtech.shared.dto.StartRegionConfig;
import com.btxtech.shared.gameengine.InitializeService;
import com.btxtech.shared.gameengine.TerrainTypeService;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.planet.bot.BotService;
import com.btxtech.shared.gameengine.planet.terrain.BabylonDecal;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainShapeManager;
import com.btxtech.shared.gameengine.planet.terrain.container.json.NativeTerrainShape;
import com.btxtech.shared.system.alarm.AlarmService;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

import static com.btxtech.shared.system.alarm.Alarm.Type.TERRAIN_SHAPE_SETUP_FAILED;
import static com.btxtech.shared.utils.CollectionUtils.convertToUnsignedIntArray;

@Service
public class ServerTerrainShapeService {
    private static final double START_PAD_SIZE = 25;
    final private Logger logger = Logger.getLogger(ServerTerrainShapeService.class.getName());
    private final Map<Integer, NativeTerrainShape> terrainShapes = new HashMap<>();
    /** The shapes as served, see {@link #getSerializedTerrainShape}. Dropped whenever a shape is rebuilt. */
    private final Map<Integer, SerializedTerrainShape> serializedTerrainShapes = new ConcurrentHashMap<>();
    private final JsonMapper jsonMapper;
    private final PlanetCrudService planetCrudPersistence;
    private final TerrainTypeService terrainTypeService;
    private final AlarmService alarmService;
    private final InitializeService initializeService;
    private final StaticGameConfigService staticGameConfigService;
    private final BotService botService;
    private int[] groundHeightMap;

    public ServerTerrainShapeService(PlanetCrudService planetCrudPersistence,
                                     TerrainTypeService terrainTypeService,
                                     AlarmService alarmService,
                                     InitializeService initializeService,
                                     StaticGameConfigService staticGameConfigService,
                                     BotService botService,
                                     JsonMapper jsonMapper) {
        this.planetCrudPersistence = planetCrudPersistence;
        this.terrainTypeService = terrainTypeService;
        this.alarmService = alarmService;
        this.initializeService = initializeService;
        this.staticGameConfigService = staticGameConfigService;
        this.botService = botService;
        this.jsonMapper = jsonMapper;
    }

    /**
     * One start pad per configured spawn point, centred on it. Without any configured spawn point
     * the twelve pads of the old Noob Island, which never lined up with its spawn path.
     */
    static List<BabylonDecal> generateDecals(List<StartRegionConfig> startRegionConfigs) {
        List<BabylonDecal> babylonDecals = new ArrayList<>();
        if (startRegionConfigs != null) {
            startRegionConfigs.stream()
                    .filter(startRegionConfig -> startRegionConfig.getSpawnPositions() != null)
                    .flatMap(startRegionConfig -> startRegionConfig.getSpawnPositions().stream())
                    .forEach(spawn -> babylonDecals.add(createBaseBabylonDecal(spawn.sub(START_PAD_SIZE / 2, START_PAD_SIZE / 2))));
        }
        if (!babylonDecals.isEmpty()) {
            return babylonDecals;
        }
        for (int i = 0; i < 6; i++) {
            babylonDecals.add(createBaseBabylonDecal(new DecimalPosition(25 + i * 35, 2)));
        }
        for (int i = 0; i < 6; i++) {
            babylonDecals.add(createBaseBabylonDecal(new DecimalPosition(7, 35 + i * 35)));
        }
        return babylonDecals;
    }

    private static BabylonDecal createBaseBabylonDecal(DecimalPosition start) {
        BabylonDecal babylonDecal = new BabylonDecal();
        babylonDecal.babylonMaterialId = 1;
        babylonDecal.xPos = start.getX();
        babylonDecal.yPos = start.getY();
        babylonDecal.xSize = START_PAD_SIZE;
        babylonDecal.ySize = START_PAD_SIZE;
        return babylonDecal;
    }

    public void start(ServerGameEngineConfig serverGameEngineConfig) {
        terrainShapes.clear();
        serializedTerrainShapes.clear();
        // Only the planet this server runs. There is one ground height map field, and the decals and bot
        // grounds come from this server's configuration, so a shape built for another planet would be
        // wrong - and with planets of different sizes the last one read would replace the height map.
        PlanetConfig planetConfig = planetCrudPersistence.read(serverGameEngineConfig.getPlanetConfigId());
        try {
            createTerrainShape(serverGameEngineConfig, planetConfig);
        } catch (Throwable t) {
            alarmService.riseAlarm(TERRAIN_SHAPE_SETUP_FAILED, planetConfig.getId());
            logger.log(Level.SEVERE, "createTerrainShape failed", t);
        }
    }

    private void createTerrainShape(ServerGameEngineConfig serverGameEngineConfig, PlanetConfig planetConfig) {
        try {
            groundHeightMap = setupGroundHeightMap(planetCrudPersistence.getCompressedHeightMap(planetConfig.getId()));
        } catch (Throwable t) {
            alarmService.riseAlarm(TERRAIN_SHAPE_SETUP_FAILED, planetConfig.getId());
            logger.log(Level.SEVERE, "createTerrainShape failed", t);
        }

        TerrainShapeManager terrainShapeManager = new TerrainShapeManager(planetConfig,
                terrainTypeService,
                alarmService,
                planetCrudPersistence.getTerrainObjectPositions(planetConfig.getId()),
                ServerTerrainShapeService.generateDecals(serverGameEngineConfig.getStartRegionConfigs()),
                BotService.generateBotGrounds(serverGameEngineConfig.getBotConfigs()));
        terrainShapes.put(planetConfig.getId(), terrainShapeManager.toNativeTerrainShape());
        serializedTerrainShapes.remove(planetConfig.getId());
    }

    public void createTerrainShape(ServerGameEngineConfig serverGameEngineConfig, int planetConfigId) {
        initializeService.setStaticGameConfig(staticGameConfigService.loadStaticGameConfig());
        createTerrainShape(serverGameEngineConfig, planetCrudPersistence.read(planetConfigId));
    }

    public NativeTerrainShape getNativeTerrainShape(int planetId) {
        NativeTerrainShape nativeTerrainShape = terrainShapes.get(planetId);
        if (nativeTerrainShape == null) {
            // throw new NoTerrainShapeException(planetId);
            throw new IllegalArgumentException("Planet " + planetId + " does not exist");
        }
        return nativeTerrainShape;
    }

    /**
     * The shape as the worker receives it: JSON, gzipped, with an entity tag over the JSON.
     * <p>
     * It used to go out no-store and serialized per request - a megabyte gzip that every start
     * fetches and no cache could keep. With a tag the browser may keep it and ask again with
     * If-None-Match, which is what lets the game page fetch it while its own JavaScript is still
     * arriving and hand it to the worker through the HTTP cache (terrain-prefetch.ts). Serialized
     * with the MVC's own mapper, so the bytes are the ones the controller produced before.
     */
    public SerializedTerrainShape getSerializedTerrainShape(int planetId) {
        return serializedTerrainShapes.computeIfAbsent(planetId, id -> {
            byte[] json = jsonMapper.writeValueAsBytes(getNativeTerrainShape(id));
            return new SerializedTerrainShape(gzip(json), ContentDigest.eTag(ContentDigest.of(json) + "-shape"));
        });
    }

    private static byte[] gzip(byte[] content) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream(content.length / 8);
            try (GZIPOutputStream gzip = new GZIPOutputStream(out)) {
                gzip.write(content);
            }
            return out.toByteArray();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    public record SerializedTerrainShape(byte[] gzippedJson, String eTag) {
    }

    public int getGroundHeightAt(int index) {
        if (index < 0 || index >= groundHeightMap.length) {
            logger.warning("getGroundHeightAt: index " + index + " out of bounds (0-" + groundHeightMap.length + "), returning 0");
            return 0;
        }
        return groundHeightMap[index];
    }

    private int[] setupGroundHeightMap(byte[] compressedHeightMap) throws IOException {
        byte[] byteArray = decompressed(compressedHeightMap);
        return convertToUnsignedIntArray(byteArray);
    }

    private byte[] decompressed(byte[] compressed) throws IOException {
        if (compressed == null || compressed.length == 0) {
            return null;
        }

        ByteArrayInputStream bis = new ByteArrayInputStream(compressed);
        GZIPInputStream gis = new GZIPInputStream(bis);
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();

        byte[] tmp = new byte[256];
        int n;
        while ((n = gis.read(tmp)) != -1) {
            buffer.write(tmp, 0, n);
        }
        return buffer.toByteArray();
    }

}
