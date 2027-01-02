package com.btxtech.server.service.engine;

import com.btxtech.server.model.Roles;
import com.btxtech.server.model.engine.BaseItemTypeEntity;
import com.btxtech.server.model.engine.PlanetEntity;
import com.btxtech.server.model.engine.TerrainObjectPositionEntity;
import com.btxtech.server.repository.engine.PlanetRepository;
import com.btxtech.server.service.ContentDigest;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.TerrainEditorUpdate;
import com.btxtech.shared.dto.TerrainObjectPosition;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import org.springframework.security.access.prepost.PreAuthorize;
import jakarta.transaction.Transactional;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Service
public class PlanetCrudService extends AbstractConfigCrudService<PlanetConfig, PlanetEntity> {
    private final TerrainObjectService terrainObjectCrudPersistence;
    private final BaseItemTypeService baseItemTypeCrudPersistence;
    private final GroundCrudService groundCrudPersistence;

    public PlanetCrudService(PlanetRepository planetRepository,
                             TerrainObjectService terrainObjectCrudPersistence,
                             BaseItemTypeService baseItemTypeCrudPersistence,
                             GroundCrudService groundCrudPersistence) {
        super(PlanetEntity.class, planetRepository);
        this.terrainObjectCrudPersistence = terrainObjectCrudPersistence;
        this.baseItemTypeCrudPersistence = baseItemTypeCrudPersistence;
        this.groundCrudPersistence = groundCrudPersistence;
    }

    @Override
    protected PlanetConfig toConfig(PlanetEntity planetEntity) {
        return planetEntity.toPlanetConfig();
    }

    @Override
    protected void fromConfig(PlanetConfig planetConfig, PlanetEntity planetEntity) {
        planetEntity.fromPlanetConfig(planetConfig,
                groundCrudPersistence.getEntity(planetConfig.getGroundConfigId()),
                baseItemTypeCrudPersistence.getEntity(planetConfig.getStartBaseItemTypeId()),
                baseItemTypeLimitation(planetConfig.getItemTypeLimitation()));
    }

    private Map<BaseItemTypeEntity, Integer> baseItemTypeLimitation(Map<Integer, Integer> input) {
        if (input == null) {
            return Collections.emptyMap();
        }
        return input.entrySet()
                .stream()
                .collect(Collectors.toMap(entry -> baseItemTypeCrudPersistence.getEntity(entry.getKey()), Map.Entry::getValue));
    }

    @Override
    protected PlanetConfig newConfig() {
        PlanetConfig planetConfig = new PlanetConfig();
        planetConfig.setSize(new DecimalPosition(640, 640));
        return planetConfig;
    }

    @Transactional
    public List<TerrainObjectPosition> getTerrainObjectPositions(int planetId) {
        return getJpaRepository()
                .findById(planetId)
                .orElseThrow()
                .getTerrainObjectPositionEntities()
                .stream()
                .map(TerrainObjectPositionEntity::toTerrainObjectPosition)
                .collect(Collectors.toList());
    }

    /**
     * All of it or nothing: what was created before a later part failed would be there twice after the next try.
     */
    @Transactional
    @PreAuthorize("hasAuthority('ADMIN')")
    public void updateTerrainObjectPositions(int planetId, TerrainEditorUpdate update) {
        if (update.getCreatedTerrainObjects() != null && !update.getCreatedTerrainObjects().isEmpty()) {
            createTerrainObjectPositions(planetId, update.getCreatedTerrainObjects());
        }
        if (update.getUpdatedTerrainObjects() != null && !update.getUpdatedTerrainObjects().isEmpty()) {
            updateTerrainObjectPositions(planetId, update.getUpdatedTerrainObjects());
        }
        if (update.getDeletedTerrainObjectsIds() != null && !update.getDeletedTerrainObjectsIds().isEmpty()) {
            deleteTerrainObjectPositionIds(planetId, update.getDeletedTerrainObjectsIds());
        }
    }

    @Transactional
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void createTerrainObjectPositions(int planetId, List<TerrainObjectPosition> createdTerrainObjects) {
        List<TerrainObjectPositionEntity> terrainObjectPositionEntities = new ArrayList<>();
        for (TerrainObjectPosition terrainObjectPosition : createdTerrainObjects) {
            TerrainObjectPositionEntity terrainObjectPositionEntity = new TerrainObjectPositionEntity();
            terrainObjectPositionEntity.fromTerrainObjectPosition(terrainObjectPosition, terrainObjectCrudPersistence);
            terrainObjectPositionEntities.add(terrainObjectPositionEntity);
        }

        PlanetEntity planetEntity = getEntity(planetId);
        planetEntity.getTerrainObjectPositionEntities().addAll(terrainObjectPositionEntities);
        getJpaRepository().save(planetEntity);
    }

    @Transactional
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void updateTerrainObjectPositions(int planetId, List<TerrainObjectPosition> updatedTerrainObjects) {
        PlanetEntity planetEntity = getEntity(planetId);
        for (TerrainObjectPosition terrainObjectPosition : updatedTerrainObjects) {
            TerrainObjectPositionEntity terrainObjectPositionEntity = getTerrainObjectPositionEntity(planetEntity, terrainObjectPosition.getId());
            terrainObjectPositionEntity.fromTerrainObjectPosition(terrainObjectPosition, terrainObjectCrudPersistence);
        }
        getJpaRepository().save(planetEntity);
    }

    @Transactional
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void deleteTerrainObjectPositionIds(int planetId, List<Integer> deletedTerrainIds) {
        PlanetEntity planetEntity = getEntity(planetId);
        for (int terrainSlopePositionId : deletedTerrainIds) {
            planetEntity.getTerrainObjectPositionEntities().remove(getTerrainObjectPositionEntity(planetEntity, terrainSlopePositionId));
        }
    }

    private TerrainObjectPositionEntity getTerrainObjectPositionEntity(PlanetEntity planetEntity, int id) {
        for (TerrainObjectPositionEntity terrainObjectPositionEntity : planetEntity.getTerrainObjectPositionEntities()) {
            if (terrainObjectPositionEntity.getId() == id) {
                return terrainObjectPositionEntity;
            }
        }
        throw new IllegalArgumentException("No TerrainObjectPositionEntity on planet for id: " + id);
    }

    @Transactional
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void updateMiniMapImage(int planetId, byte[] data) {
        PlanetEntity planetEntity = getEntity(planetId);
        planetEntity.setMiniMapImage(data);
        // In the same transaction as the bytes, for the reason given at the height map below.
        planetEntity.setMiniMapDigest(data != null ? ContentDigest.of(data) : null);
        getJpaRepository().save(planetEntity);
    }

    @Transactional
    public byte[] getMiniMapImage(int planetId) {
        return getEntity(planetId).getMiniMapImage();
    }

    /**
     * The entity tag for one planet's minimap image, or null if there is none. Like the height
     * map's: the column alone answers, and a planet stored before the column existed gets its
     * digest on the first request that needs it.
     */
    @Transactional
    public String getMiniMapDigest(int planetId) {
        PlanetEntity planetEntity = getEntity(planetId);
        if (planetEntity.getMiniMapDigest() == null) {
            byte[] image = planetEntity.getMiniMapImage();
            if (image == null) {
                return null;
            }
            planetEntity.setMiniMapDigest(ContentDigest.of(image));
            getJpaRepository().save(planetEntity);
        }
        return planetEntity.getMiniMapDigest();
    }

    @Transactional
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void updateCompressedHeightMap(int planetId, byte[] data) {
        PlanetEntity planetEntity = getEntity(planetId);
        planetEntity.setCompressedHeightMap(data);
        // In the same transaction as the bytes. A digest written separately could survive a failed
        // write of the height map, and every browser holding the old one would then be told it is
        // current - the one outcome this must never produce.
        planetEntity.setHeightMapDigest(data != null ? ContentDigest.of(data) : null);
        getJpaRepository().save(planetEntity);
    }

    /**
     * The entity tag for one planet's height map, or null if there is none.
     * <p>
     * Reads the digest column and nothing else, so answering "still the same?" costs a small row
     * instead of four megabytes of blob. A planet stored before this column existed has none yet;
     * it is computed once, on the first request that needs it, and kept.
     */
    @Transactional
    public String getCompressedHeightMapDigest(int planetId) {
        PlanetEntity planetEntity = getEntity(planetId);
        if (planetEntity.getHeightMapDigest() == null) {
            byte[] heightMap = planetEntity.getCompressedHeightMap();
            if (heightMap == null) {
                return null;
            }
            planetEntity.setHeightMapDigest(ContentDigest.of(heightMap));
            getJpaRepository().save(planetEntity);
        }
        return planetEntity.getHeightMapDigest();
    }

    @Transactional
    public byte[] getCompressedHeightMap(int planetId) {
        return getEntity(planetId).getCompressedHeightMap();
    }

    public int getHeightmapSize(int planetId) {
        return ((PlanetRepository) getJpaRepository()).findHeightmapSize(planetId);
    }
}
