package com.btxtech.server.service.engine;

import com.btxtech.server.model.engine.PlanetServerInfo;
import com.btxtech.server.model.ui.GameUiContextEntity;
import com.btxtech.server.repository.ui.GameUiContextRepository;
import jakarta.transaction.Transactional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Which server runs the planet of a level. Every server runs one planet (ServerGameEngineService);
 * the planet of a level is the GAME_UI_CONTEXT with the highest minimal level up to it. A server
 * reaches the others under a path: razarion.planet.paths=117:,500:/planet2 - planet 117 at the
 * root, planet 500 under /planet2. Without the property there is one planet and nobody is sent
 * anywhere. See docs/game-design/planet-split.md.
 */
@Service
public class PlanetRouteService {
    private final Logger logger = LoggerFactory.getLogger(PlanetRouteService.class);
    private final GameUiContextRepository gameUiContextRepository;
    private final LevelCrudService levelCrudService;
    private final ServerGameEngineService serverGameEngineService;
    private final Map<Integer, String> paths;
    // Level id -> planet id. The cleanup asks for every inactive player every minute, and a
    // GAME_UI_CONTEXT changes only in the editor - after which the server is restarted anyway.
    private final Map<Integer, Integer> planetIds4LevelIds = new ConcurrentHashMap<>();
    private volatile Integer thisPlanetId;

    public PlanetRouteService(GameUiContextRepository gameUiContextRepository,
                              LevelCrudService levelCrudService,
                              ServerGameEngineService serverGameEngineService,
                              @Value("${razarion.planet.paths:}") String paths) {
        this.gameUiContextRepository = gameUiContextRepository;
        this.levelCrudService = levelCrudService;
        this.serverGameEngineService = serverGameEngineService;
        this.paths = parsePaths(paths);
        if (!this.paths.isEmpty()) {
            logger.info("Planet paths: {}", this.paths);
        }
    }

    static Map<Integer, String> parsePaths(String property) {
        if (property == null || property.isBlank()) {
            return Collections.emptyMap();
        }
        Map<Integer, String> result = new HashMap<>();
        for (String entry : property.split(",")) {
            String[] planetPath = entry.trim().split(":", 2);
            result.put(Integer.parseInt(planetPath[0].trim()), planetPath.length > 1 ? planetPath[1].trim() : "");
        }
        return result;
    }

    @Transactional
    public int planetId4Level(int levelId) {
        Integer cached = planetIds4LevelIds.get(levelId);
        if (cached != null) {
            return cached;
        }
        int planetId = gameUiContextRepository.findByMinimalLevelNumberDesc(levelCrudService.getLevelNumber4Id(levelId))
                .stream()
                .findFirst()
                .map(GameUiContextEntity::getPlanetId)
                .orElseThrow(() -> new IllegalStateException("No GAME_UI_CONTEXT for level id " + levelId));
        planetIds4LevelIds.put(levelId, planetId);
        return planetId;
    }

    /** The planet this server runs, read once: a server runs one planet for its whole life. */
    public int thisPlanetId() {
        if (thisPlanetId == null) {
            thisPlanetId = serverGameEngineService.planetId();
        }
        return thisPlanetId;
    }

    /** For the tracking, which must never fail because of it. */
    public Integer thisPlanetIdOrNull() {
        try {
            return thisPlanetId();
        } catch (Exception e) {
            logger.warn("This server's planet is unknown: {}", e.getMessage());
            return null;
        }
    }

    /**
     * The planet a page meant that remembers this path. This server's planet for a sender that says
     * nothing - the client talks to the server of its planet - and for a path nobody serves.
     */
    public Integer planetIdOfPath(String path) {
        if (path != null) {
            for (Map.Entry<Integer, String> planetPath : paths.entrySet()) {
                if (planetPath.getValue().equals(path)) {
                    return planetPath.getKey();
                }
            }
        }
        return thisPlanetIdOrNull();
    }

    /**
     * Every planet with the path of its server, lowest level first; without the property the one of
     * this server. The names are the caller's to add.
     */
    @Transactional
    public List<PlanetServerInfo> planetServers() {
        if (paths.isEmpty()) {
            return List.of(new PlanetServerInfo().planetId(thisPlanetId()).path("").minimalLevel(1));
        }
        Map<Integer, Integer> minimalLevels = new HashMap<>();
        gameUiContextRepository.findByMinimalLevelNumberDesc(Integer.MAX_VALUE).stream()
                .filter(gameUiContext -> gameUiContext.getPlanetId() != null)
                .forEach(gameUiContext -> minimalLevels.merge(gameUiContext.getPlanetId(),
                        gameUiContext.getMinimalLevelNumber(), Math::min));
        return paths.entrySet().stream()
                .map(planetPath -> new PlanetServerInfo()
                        .planetId(planetPath.getKey())
                        .path(planetPath.getValue())
                        .minimalLevel(minimalLevels.getOrDefault(planetPath.getKey(), 1)))
                .sorted(Comparator.comparingInt(PlanetServerInfo::getMinimalLevel))
                .toList();
    }

    /**
     * Whether there is more than one planet at all.
     */
    public boolean isConfigured() {
        return !paths.isEmpty();
    }

    /**
     * The path of the server that runs the planet of the level, or null when it is this one.
     */
    @Transactional
    public String foreignPlanetPath(int levelId) {
        if (paths.isEmpty()) {
            return null;
        }
        int planetId = planetId4Level(levelId);
        if (planetId == thisPlanetId()) {
            return null;
        }
        String path = paths.get(planetId);
        if (path == null) {
            logger.warn("Planet {} of level id {} has no path in razarion.planet.paths {}", planetId, levelId, paths);
        }
        return path;
    }
}
