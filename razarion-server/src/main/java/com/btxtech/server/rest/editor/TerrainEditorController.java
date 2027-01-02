package com.btxtech.server.rest.editor;

import com.btxtech.server.model.DataUrlDecoder;
import com.btxtech.server.model.Roles;
import com.btxtech.server.service.engine.HeightMapRegionService;
import com.btxtech.server.service.engine.PlanetCrudService;
import com.btxtech.shared.dto.TerrainEditorUpdate;
import com.btxtech.shared.dto.TerrainObjectPosition;
import org.springframework.security.access.prepost.PreAuthorize;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/rest/editor/planeteditor")
public class TerrainEditorController {
    private final Logger logger = LoggerFactory.getLogger(TerrainEditorController.class);
    private final PlanetCrudService planetCrudPersistence;
    private final HeightMapRegionService heightMapRegionService;

    public TerrainEditorController(PlanetCrudService planetCrudPersistence, HeightMapRegionService heightMapRegionService) {
        this.planetCrudPersistence = planetCrudPersistence;
        this.heightMapRegionService = heightMapRegionService;
    }

    /**
     * The objects as they are in the database: the terrain shape has them as of the last restart only.
     */
    @GetMapping(value = "terrainObjectPositions/{planetId}", produces = MediaType.APPLICATION_JSON_VALUE)
    @PreAuthorize("hasAuthority('ADMIN')")
    public List<TerrainObjectPosition> getTerrainObjectPositions(@PathVariable("planetId") int planetId) {
        return planetCrudPersistence.getTerrainObjectPositions(planetId);
    }

    @PutMapping(value = "updateTerrain/{planetId}", consumes = MediaType.APPLICATION_JSON_VALUE)
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void updateTerrain(@PathVariable("planetId") int planetId, @RequestBody TerrainEditorUpdate terrainEditorUpdate) {
        try {
            // Check if terrain is valid
            // this does not make any sense terrainShapeService.setupTerrainShapeDryRun(planetId, terrainEditorUpdate);

            planetCrudPersistence.updateTerrainObjectPositions(planetId, terrainEditorUpdate);
        } catch (Throwable e) {
            logger.warn(e.getMessage(), e);
            throw e;
        }
    }


    @PutMapping(value = "updateMiniMapImage/{planetId}", consumes = MediaType.TEXT_PLAIN_VALUE)
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void updateMiniMapImage(@PathVariable("planetId") int planetId, @RequestBody String dataUrl) {
        try {
            DataUrlDecoder dataUrlDecoder = new DataUrlDecoder(dataUrl);
            planetCrudPersistence.updateMiniMapImage(planetId, dataUrlDecoder.getData());
        } catch (Throwable e) {
            logger.warn(e.getMessage(), e);
            throw e;
        }
    }

    @PostMapping(value = "updateCompressedHeightMap/{planetId}", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    @PreAuthorize("hasAuthority('ADMIN')")
    public void updateCompressedHeightMap(@PathVariable("planetId") int planetId, @RequestBody byte[] zippedHeightMap) {
        try {
            planetCrudPersistence.updateCompressedHeightMap(planetId, zippedHeightMap);
            // Encoded now, before the warm restart that follows brings every client back at once
            heightMapRegionService.warmUp(planetId);
        } catch (Throwable e) {
            logger.warn(e.getMessage(), e);
            throw e;
        }
    }

    @GetMapping("heightmapSize/{planetId}")
    public int getHeightmapSize(@PathVariable("planetId") int planetId) {
        return planetCrudPersistence.getHeightmapSize(planetId);
    }
}
