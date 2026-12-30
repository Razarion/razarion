package com.btxtech.server.service.engine;

import com.btxtech.server.model.engine.PlanetServerInfo;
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
        when(planet1.getMinimalLevelNumber()).thenReturn(1);
        when(planet2.getMinimalLevelNumber()).thenReturn(12);
        when(gameUiContextRepository.findByMinimalLevelNumberDesc(Integer.MAX_VALUE)).thenReturn(List.of(planet2, planet1));
        when(serverGameEngineService.planetId()).thenReturn(thisPlanetId);
        return new PlanetRouteService(gameUiContextRepository, levelCrudService, serverGameEngineService, paths);
    }

    private static GameUiContextEntity gameUiContext(int planetId) {
        GameUiContextEntity gameUiContextEntity = mock(GameUiContextEntity.class);
        when(gameUiContextEntity.getPlanetId()).thenReturn(planetId);
        return gameUiContextEntity;
    }

    /** The page reports to the root server whatever the planet; its path says which one it meant. */
    @Test
    void planetIdOfPath() {
        PlanetRouteService planetRouteService = setup(117, "117:,118:/planet2");
        Assertions.assertEquals(118, planetRouteService.planetIdOfPath("/planet2"));
        Assertions.assertEquals(117, planetRouteService.planetIdOfPath(""));
        Assertions.assertEquals(117, planetRouteService.planetIdOfPath(null));
        Assertions.assertEquals(117, planetRouteService.planetIdOfPath("/nobody"));
        // The client itself talks to the server of its planet and names no path
        Assertions.assertEquals(118, setup(118, "117:,118:/planet2").planetIdOfPath(null));
    }

    @Test
    void planetServersLowestLevelFirst() {
        List<PlanetServerInfo> planetServers = setup(118, "118:/planet2,117:").planetServers();
        Assertions.assertEquals(List.of(117, 118), planetServers.stream().map(PlanetServerInfo::getPlanetId).toList());
        Assertions.assertEquals(List.of("", "/planet2"), planetServers.stream().map(PlanetServerInfo::getPath).toList());
        Assertions.assertEquals(List.of(1, 12), planetServers.stream().map(PlanetServerInfo::getMinimalLevel).toList());
    }

    @Test
    void onePlanetIsItsOwnServer() {
        List<PlanetServerInfo> planetServers = setup(117, "").planetServers();
        Assertions.assertEquals(1, planetServers.size());
        Assertions.assertEquals(117, planetServers.get(0).getPlanetId());
        Assertions.assertEquals("", planetServers.get(0).getPath());
    }
}
