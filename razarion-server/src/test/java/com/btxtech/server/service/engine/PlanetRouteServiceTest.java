package com.btxtech.server.service.engine;

import com.btxtech.server.model.ui.GameUiContextEntity;
import com.btxtech.server.repository.ui.GameUiContextRepository;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Which server runs the planet of a level (docs/game-design/planet-split.md): planet 117 from L1,
 * planet 118 from L12, planet 118 under /planet2.
 */
class PlanetRouteServiceTest {
    private static final int LEVEL_ID_1 = 272;
    private static final int LEVEL_ID_12 = 281;

    @Test
    void parsePaths() {
        Assertions.assertEquals(Map.of(), PlanetRouteService.parsePaths(""));
        Assertions.assertEquals(Map.of(), PlanetRouteService.parsePaths(null));
        Assertions.assertEquals(Map.of(117, "", 118, "/planet2"), PlanetRouteService.parsePaths("117:, 118:/planet2"));
    }

    @Test
    void onePlanetSendsNobodyAnywhere() {
        PlanetRouteService planetRouteService = setup(117, "");
        Assertions.assertFalse(planetRouteService.isConfigured());
        Assertions.assertNull(planetRouteService.foreignPlanetPath(LEVEL_ID_1));
        Assertions.assertNull(planetRouteService.foreignPlanetPath(LEVEL_ID_12));
    }

    @Test
    void serverOfPlanet1() {
        PlanetRouteService planetRouteService = setup(117, "117:,118:/planet2");
        Assertions.assertTrue(planetRouteService.isConfigured());
        Assertions.assertNull(planetRouteService.foreignPlanetPath(LEVEL_ID_1));
        Assertions.assertEquals("/planet2", planetRouteService.foreignPlanetPath(LEVEL_ID_12));
    }

    @Test
    void serverOfPlanet2() {
        PlanetRouteService planetRouteService = setup(118, "117:,118:/planet2");
        Assertions.assertEquals("", planetRouteService.foreignPlanetPath(LEVEL_ID_1));
        Assertions.assertNull(planetRouteService.foreignPlanetPath(LEVEL_ID_12));
    }

    private PlanetRouteService setup(int thisPlanetId, String paths) {
        GameUiContextRepository gameUiContextRepository = mock(GameUiContextRepository.class);
        LevelCrudService levelCrudService = mock(LevelCrudService.class);
        ServerGameEngineService serverGameEngineService = mock(ServerGameEngineService.class);
        when(levelCrudService.getLevelNumber4Id(LEVEL_ID_1)).thenReturn(1);
        when(levelCrudService.getLevelNumber4Id(LEVEL_ID_12)).thenReturn(12);
        GameUiContextEntity planet1 = gameUiContext(117);
        GameUiContextEntity planet2 = gameUiContext(118);
        when(gameUiContextRepository.findByMinimalLevelNumberDesc(1)).thenReturn(List.of(planet1));
        when(gameUiContextRepository.findByMinimalLevelNumberDesc(12)).thenReturn(List.of(planet2, planet1));
        when(serverGameEngineService.planetId()).thenReturn(thisPlanetId);
        return new PlanetRouteService(gameUiContextRepository, levelCrudService, serverGameEngineService, paths);
    }

    private static GameUiContextEntity gameUiContext(int planetId) {
        GameUiContextEntity gameUiContextEntity = mock(GameUiContextEntity.class);
        when(gameUiContextEntity.getPlanetId()).thenReturn(planetId);
        return gameUiContextEntity;
    }
}
