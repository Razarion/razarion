package com.btxtech.shared.gameengine.planet.terrain.container;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.datatypes.Line;
import com.btxtech.shared.dto.TerrainObjectPosition;
import com.btxtech.shared.gameengine.TerrainTypeService;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.planet.terrain.BabylonDecal;
import com.btxtech.shared.gameengine.planet.terrain.BotGround;
import com.btxtech.shared.gameengine.planet.terrain.TerrainUtil;
import com.btxtech.shared.gameengine.planet.terrain.container.json.NativeTerrainShape;
import com.btxtech.shared.gameengine.planet.terrain.container.json.NativeTerrainShapeAccess;
import com.btxtech.shared.gameengine.planet.terrain.container.json.NativeTerrainShapeTile;
import com.btxtech.shared.system.alarm.AlarmService;
import com.btxtech.shared.utils.ExceptionUtil;
import com.btxtech.shared.utils.GeometricUtil;

import java.util.List;
import java.util.function.Consumer;
import java.util.logging.Level;
import java.util.logging.Logger;

public class TerrainShapeManager {
    private final static Logger logger = Logger.getLogger(TerrainShapeManager.class.getName());
    private final NativeTerrainShapeAccess nativeTerrainShapeAccess;
    private final TerrainTypeService terrainTypeService;
    private TerrainShapeTile[][] terrainShapeTiles;
    private TerrainAnalyzer terrainAnalyzer;
    private int tileXCount;
    private int tileYCount;

    public TerrainShapeManager(TerrainTypeService terrainTypeService, NativeTerrainShapeAccess nativeTerrainShapeAccess) {
        this.terrainTypeService = terrainTypeService;
        this.nativeTerrainShapeAccess = nativeTerrainShapeAccess;
    }

    public TerrainShapeManager(PlanetConfig planetConfig,
                               TerrainTypeService terrainTypeService,
                               AlarmService alarmService,
                               List<TerrainObjectPosition> terrainObjectPositions,
                               List<BabylonDecal> babylonDecals,
                               List<BotGround> botGrounds) {
        this.terrainTypeService = terrainTypeService;
        long time = System.currentTimeMillis();
        this.nativeTerrainShapeAccess = null;
        terrainAnalyzer = new TerrainAnalyzer(
                index -> getNativeTerrainShapeAccess().getGroundHeightAt(index),
                this);
        setupDimension(planetConfig);
        terrainShapeTiles = new TerrainShapeTile[tileXCount][tileYCount];
        TerrainShapeManagerSetup terrainShapeSetup = new TerrainShapeManagerSetup(this, terrainTypeService, alarmService);
        terrainShapeSetup.processTerrainObject(terrainObjectPositions);
        terrainShapeSetup.processBotDecals(babylonDecals);
        terrainShapeSetup.processBotGrounds(botGrounds);
        logger.info("Setup TerrainShape: " + (System.currentTimeMillis() - time) + " for planet config: " + planetConfig.getId());
    }

    public void lazyInit(PlanetConfig planetConfig, DecimalPosition startPosition, Runnable finishCallback, Consumer<String> failCallback) {
        terrainAnalyzer = new TerrainAnalyzer(
                index -> getNativeTerrainShapeAccess().getGroundHeightAt(index),
                this);
        setupDimension(planetConfig);
        Index startTile = startPosition != null
                ? TerrainUtil.terrainPositionToTileIndex(startPosition)
                : null;
        nativeTerrainShapeAccess.load(planetConfig.getId(), tileXCount, tileYCount, startTile, nativeTerrainShape -> {
            try {
                terrainShapeTiles = new TerrainShapeTile[tileXCount][tileYCount];
                for (int x = 0; x < tileXCount; x++) {
                    for (int y = 0; y < tileYCount; y++) {
                        NativeTerrainShapeTile nativeTerrainShapeTile = nativeTerrainShape.nativeTerrainShapeTiles[x][y];
                        if (nativeTerrainShapeTile != null) {
                            TerrainShapeTile terrainShapeTile = new TerrainShapeTile();
                            terrainShapeTiles[x][y] = terrainShapeTile;
                            terrainShapeTile.setNativeTerrainShapeObjectLists(nativeTerrainShapeTile.nativeTerrainShapeObjectLists);
                            terrainShapeTile.setNativeBabylonDecals(nativeTerrainShapeTile.nativeBabylonDecals);
                            terrainShapeTile.setNativeBotGrounds(nativeTerrainShapeTile.nativeBotGrounds);
                        }
                    }
                }
                finishCallback.run();
            } catch (Throwable t) {
                logger.log(Level.SEVERE, "NativeTerrainShapeAccess load callback failed", t);
                failCallback.accept(ExceptionUtil.setupStackTrace("NativeTerrainShapeAccess load callback failed", t));
            }
        }, failCallback);
    }

    private void setupDimension(PlanetConfig planetConfig) {
        DecimalPosition planetSize = planetConfig.getSize();
        tileXCount = TerrainUtil.terrainPositionToTileIndexCeil(planetSize).getX();
        tileYCount = TerrainUtil.terrainPositionToTileIndexCeil(planetSize).getY();
    }

    public NativeTerrainShape toNativeTerrainShape() {
        NativeTerrainShape nativeTerrainShape = new NativeTerrainShape();
        nativeTerrainShape.nativeTerrainShapeTiles = new NativeTerrainShapeTile[tileXCount][tileYCount];
        for (int x = 0; x < tileXCount; x++) {
            for (int y = 0; y < tileYCount; y++) {
                TerrainShapeTile terrainShapeTile = terrainShapeTiles[x][y];
                if (terrainShapeTile != null) {
                    nativeTerrainShape.nativeTerrainShapeTiles[x][y] = terrainShapeTile.toNativeTerrainShapeTile();
                }
            }
        }
        return nativeTerrainShape;
    }

    public int getTileXCount() {
        return tileXCount;
    }

    public int getTileYCount() {
        return tileYCount;
    }

    public TerrainShapeTile getTerrainShapeTile(Index terrainTileIndex) {
        if (terrainTileIndex.getX() < 0 || terrainTileIndex.getY() < 0 || terrainTileIndex.getX() >= tileXCount || terrainTileIndex.getY() >= tileYCount) {
            return null;
        }
        return terrainShapeTiles[terrainTileIndex.getX()][terrainTileIndex.getY()];
    }

    public TerrainShapeTile getOrCreateTerrainShapeTile(Index terrainTileIndex) {
        TerrainShapeTile terrainShapeTile = getTerrainShapeTile(terrainTileIndex);
        if (terrainShapeTile == null) {
            terrainShapeTile = createTerrainShapeTile(terrainTileIndex);
        }
        return terrainShapeTile;
    }

    private TerrainShapeTile createTerrainShapeTile(Index terrainTileIndex) {
        if (terrainTileIndex.getX() < 0) {
            throw new IllegalArgumentException("terrainTileIndex X < 0: " + terrainTileIndex);
        }
        if (terrainTileIndex.getY() < 0) {
            throw new IllegalArgumentException("terrainTileIndex Y < 0: " + terrainTileIndex);
        }
        if (terrainTileIndex.getX() >= tileXCount) {
            throw new IllegalArgumentException("terrainTileIndex X >= " + tileXCount + ": " + terrainTileIndex);
        }
        if (terrainTileIndex.getY() >= tileYCount) {
            throw new IllegalArgumentException("terrainTileIndex Y >= " + tileYCount + ": " + terrainTileIndex);
        }
        TerrainShapeTile terrainShapeTile = new TerrainShapeTile();
        terrainShapeTiles[terrainTileIndex.getX()][terrainTileIndex.getY()] = terrainShapeTile;
        return terrainShapeTile;
    }

    public TerrainAnalyzer getTerrainAnalyzer() {
        return terrainAnalyzer;
    }

    public boolean isSightBlocked(Line line, TerrainType terrainType) {
        return GeometricUtil.rasterizeLine(line, (int) TerrainUtil.NODE_SIZE)
                .stream()
                .map(nodeIndex -> terrainAnalyzer.getDriveTerrainType(nodeIndex))
                .anyMatch(nodeTerrainType -> nodeTerrainType != terrainType);
    }

    public TerrainTypeService getTerrainTypeService() {
        return terrainTypeService;
    }

    public NativeTerrainShapeAccess getNativeTerrainShapeAccess() {
        return nativeTerrainShapeAccess;
    }
}
