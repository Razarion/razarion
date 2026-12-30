package com.btxtech.server.rest.engine;

import com.btxtech.server.gameengine.ClientSystemConnectionService;
import com.btxtech.server.gameengine.ServerGameEngineControl;
import com.btxtech.server.gameengine.ServerRestartAnnouncementService;
import com.btxtech.server.model.Roles;
import com.btxtech.server.model.engine.BackupPlanetOverview;
import com.btxtech.server.model.engine.PlanetServerInfo;
import com.btxtech.server.model.UserEntity;
import com.btxtech.server.repository.UserRepository;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.server.service.engine.PlanetBackupService;
import com.btxtech.server.service.engine.PlanetCrudService;
import com.btxtech.server.service.engine.PlanetRouteService;
import com.btxtech.server.service.engine.ServerGameEngineService;
import com.btxtech.server.service.engine.ServerTerrainShapeService;
import com.btxtech.shared.datatypes.LifecyclePacket;
import com.btxtech.shared.dto.ServerGameEngineConfig;
import com.btxtech.shared.gameengine.LevelService;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.packets.PlayerBaseInfo;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.bot.BotService;
import com.fasterxml.jackson.core.JsonProcessingException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/rest/planet-mgmt-controller")
public class PlanetMgmtController {
    private final Logger logger = LoggerFactory.getLogger(PlanetMgmtController.class);
    private final BaseItemService baseItemService;
    private final ServerGameEngineControl serverGameEngineControl;
    private final ServerTerrainShapeService serverTerrainShapeService;
    private final ClientSystemConnectionService clientSystemConnectionService;
    private final ServerGameEngineService serverGameEngineService;
    private final PlanetBackupService planetBackupService;
    private final BotService botService;
    private final ServerRestartAnnouncementService serverRestartAnnouncementService;
    private final LevelService levelService;
    private final UserRepository userRepository;
    private final PlanetRouteService planetRouteService;
    private final PlanetCrudService planetCrudService;
    private final Object reloadLook = new Object();

    public PlanetMgmtController(BaseItemService baseItemService,
                                ServerGameEngineControl serverGameEngineControl,
                                ServerTerrainShapeService serverTerrainShapeService,
                                ClientSystemConnectionService clientSystemConnectionService,
                                ServerGameEngineService serverGameEngineService,
                                PlanetBackupService planetBackupService, BotService botService,
                                ServerRestartAnnouncementService serverRestartAnnouncementService,
                                LevelService levelService,
                                UserRepository userRepository,
                                PlanetRouteService planetRouteService,
                                PlanetCrudService planetCrudService) {
        this.planetRouteService = planetRouteService;
        this.planetCrudService = planetCrudService;
        this.userRepository = userRepository;
        this.serverRestartAnnouncementService = serverRestartAnnouncementService;
        this.levelService = levelService;
        this.baseItemService = baseItemService;
        this.serverGameEngineControl = serverGameEngineControl;
        this.serverTerrainShapeService = serverTerrainShapeService;
        this.clientSystemConnectionService = clientSystemConnectionService;
        this.serverGameEngineService = serverGameEngineService;
        this.planetBackupService = planetBackupService;
        this.botService = botService;
    }

    @PostMapping("restartBots")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void restartBots() {
        ServerGameEngineConfig serverGameEngineConfig = serverGameEngineService.serverGameEngineConfig();
        synchronized (reloadLook) {
            botService.killAllBots();
            botService.startBots(serverGameEngineConfig.getBotConfigs());
        }
    }

    @PostMapping("reloadStatic")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void reloadStatic() {
        try {
            serverGameEngineControl.reloadStatic();
        } catch (Throwable e) {
            logger.warn(e.getMessage(), e);
            throw e;
        }
    }

    @PostMapping("restartResourceRegions")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void restartResourceRegions() {
        try {
            serverGameEngineControl.restartResourceRegions();
        } catch (Throwable e) {
            logger.warn(e.getMessage(), e);
            throw e;
        }
    }

    @PostMapping("reloadPlanetShapes")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void reloadPlanetShapes() {
        throw new UnsupportedOperationException("...TODO...");
    }

    @PostMapping("restartBoxRegions")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void restartBoxRegions() {
        try {
            serverGameEngineControl.restartBoxRegions();
        } catch (Throwable e) {
            logger.warn(e.getMessage(), e);
            throw e;
        }
    }

    /**
     * Warns all connected players that the server itself is going down. Called by deploy.ps1
     * before the rollout; the game keeps running until the server actually stops.
     */
    @PostMapping("announceServerRestart")
    @PreAuthorize("hasAuthority('ADMIN')")
    public void announceServerRestart(@RequestParam("inSeconds") int inSeconds) {
        serverRestartAnnouncementService.announceRestart(inSeconds);
    }

    /**
     * Withdraws an announcement, e.g. when the deployment was aborted after announcing.
     */
    @PostMapping("cancelServerRestart")
    @PreAuthorize("hasAuthority('ADMIN')")
    public void cancelServerRestart() {
        serverRestartAnnouncementService.cancelRestart();
    }

    @PostMapping("restartPlanetWarm")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void restartPlanetWarm() {
        restartPlanet(LifecyclePacket.Type.PLANET_RESTART_WARM);
    }

    @PostMapping("restartPlanetCold")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void restartPlanetCold() {
        restartPlanet(LifecyclePacket.Type.PLANET_RESTART_COLD);
    }

    @PostMapping("addResources/{baseId}")
    @PreAuthorize("hasAuthority('ADMIN')")
    public void addResources(@PathVariable int baseId, @RequestParam("amount") int amount) {
        synchronized (reloadLook) {
            PlayerBase base = baseItemService.getPlayerBase4BaseId(baseId);
            if (base == null) {
                throw new IllegalStateException("Base not found: " + baseId);
            }
            base.addResource(amount);
            // Push the new balance to the owning client so its money counter updates.
            serverGameEngineControl.onResourcesBalanceChanged(base, (int) base.getResources());
        }
    }

    /**
     * Everything about a base that a client cannot see, by base id: level, balance, house space,
     * item count. A client knows its own numbers and nothing about anybody else's - those live on
     * the master - so the base management has to ask the server for them.
     * <p>
     * The level is reported as its number rather than its id, because that is what the game calls
     * it everywhere else, and stays null for bases that have none, which is every bot. Balance and
     * house space are what this endpoint was widened for: a base at zero Razarion cannot build and
     * a base at its cap cannot earn, and from the outside both look like "nothing happens".
     */
    @GetMapping("baseDetails")
    @PreAuthorize("hasAuthority('ADMIN')")
    public Map<Integer, BaseDetail> baseDetails() {
        Map<Integer, BaseDetail> details = new HashMap<>();
        List<PlayerBaseInfo> playerBaseInfos = baseItemService.getPlayerBaseInfos();
        // One query for all owners instead of one per base
        Map<String, UserEntity> owners = new HashMap<>();
        List<String> ownerIds = playerBaseInfos.stream()
                .filter(info -> info.getUserId() != null && info.getBotId() == null)
                .map(PlayerBaseInfo::getUserId)
                .toList();
        if (!ownerIds.isEmpty()) {
            userRepository.findByUserIdIn(ownerIds).forEach(user -> owners.put(user.getUserId(), user));
        }
        Map<String, ?> openConnections = clientSystemConnectionService.getOpenConnections();
        for (PlayerBaseInfo playerBaseInfo : playerBaseInfos) {
            PlayerBase playerBase = baseItemService.getPlayerBase4BaseId(playerBaseInfo.getBaseId());
            if (playerBase == null) {
                continue;
            }
            BaseDetail detail = new BaseDetail()
                    .resources((int) playerBase.getResources())
                    .maxRazarion((int) playerBase.getMaxRazarion());
            if (playerBase instanceof PlayerBaseFull playerBaseFull) {
                detail.usedHouseSpace(playerBaseFull.getUsedHouseSpace())
                        .houseSpace(playerBaseFull.getHouseSpace())
                        .itemCount(playerBaseFull.getItemCount())
                        .levelNumber(levelNumber(playerBaseFull));
            }
            UserEntity owner = playerBaseInfo.getBotId() == null && playerBaseInfo.getUserId() != null
                    ? owners.get(playerBaseInfo.getUserId()) : null;
            if (owner != null) {
                // The open-connection map is the authority on who is playing; the row's close
                // timestamp is missing for sockets that died without a close frame
                detail.online(openConnections.containsKey(owner.getUserId()))
                        .lastOnlineMillis(lastOnlineMillis(owner))
                        .registered(owner.createRegisterState() != UserContext.RegisterState.UNREGISTERED);
            }
            details.put(playerBase.getBaseId(), detail);
        }
        return details;
    }

    /** The end of the last connection, or its start when no end was recorded; written as server local time. */
    private static Long lastOnlineMillis(UserEntity user) {
        LocalDateTime last = user.getSystemConnectionClosed() != null ? user.getSystemConnectionClosed() : user.getSystemConnectionOpened();
        return last != null ? last.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli() : null;
    }

    private Integer levelNumber(PlayerBaseFull playerBaseFull) {
        if (playerBaseFull.getLevelId() == null) {
            return null;
        }
        try {
            return levelService.getLevel(playerBaseFull.getLevelId()).getNumber();
        } catch (IllegalArgumentException e) {
            // A level that was deleted while a base still pointed at it must not take the whole
            // table down - that base simply has no level to show.
            logger.warn("Base {} refers to unknown level {}", playerBaseFull.getBaseId(),
                    playerBaseFull.getLevelId());
            return null;
        }
    }

    @DeleteMapping("delete/{baseId}")
    @PreAuthorize("hasAuthority('ADMIN')")
    public void deleteBase(@PathVariable int baseId) {
        try {
            baseItemService.deleteBase(baseId);
        } catch (Throwable e) {
            logger.warn(e.getMessage(), e);
            throw e;
        }
    }

    /**
     * The planets and where their servers are. The backend page asks each of them for what only it
     * knows: who is connected and who has a base.
     */
    @GetMapping("planetServers")
    @PreAuthorize("hasAuthority('ADMIN')")
    public List<PlanetServerInfo> planetServers() {
        List<PlanetServerInfo> planetServers = planetRouteService.planetServers();
        planetServers.forEach(planetServer ->
                planetServer.setName(planetCrudService.read(planetServer.getPlanetId()).getInternalName()));
        return planetServers;
    }

    @GetMapping("loadAllBackupBaseOverviews")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public List<BackupPlanetOverview> loadAllBackupBaseOverviews() {
        try {
            return planetBackupService.loadAllBackupBaseOverviews();
        } catch (Throwable t) {
            logger.warn(t.getMessage(), t);
            throw t;
        }
    }

    @PostMapping("doBackup")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public List<BackupPlanetOverview> doBackup() {
        try {
            serverGameEngineControl.backupPlanet();
            return planetBackupService.loadAllBackupBaseOverviews();
        } catch (JsonProcessingException e) {
            logger.warn(e.getMessage(), e);
            throw new RuntimeException(e);
        } catch (Throwable t) {
            logger.warn(t.getMessage(), t);
            throw t;
        }
    }

    @PostMapping("doRestore")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public void doRestore(@RequestBody BackupPlanetOverview backupPlanetOverview) {
        try {
            serverGameEngineControl.restorePlanet(backupPlanetOverview);
        } catch (Throwable t) {
            logger.warn(t.getMessage(), t);
            throw t;
        }
    }

    @DeleteMapping("deleteBackup")
    @PreAuthorize("hasAuthority('ADMIN')") 
    public List<BackupPlanetOverview> deleteBackup(@RequestBody BackupPlanetOverview backupPlanetOverview) {
        try {
            planetBackupService.deleteBackup(backupPlanetOverview);
            return planetBackupService.loadAllBackupBaseOverviews();
        } catch (Throwable t) {
            logger.warn(t.getMessage(), t);
            throw t;
        }
    }

    private void restartPlanet(LifecyclePacket.Type type) {
        try {
            clientSystemConnectionService.sendLifecyclePacket(
                    new LifecyclePacket().setType(LifecyclePacket.Type.HOLD)
                            .setDialog(LifecyclePacket.Dialog.PLANET_RESTART)
            );
            ServerGameEngineConfig serverGameEngineConfig = serverGameEngineService.serverGameEngineConfig();
            serverTerrainShapeService.createTerrainShape(
                    serverGameEngineConfig,
                    serverGameEngineConfig.getPlanetConfigId()
            );
            serverGameEngineControl.restartPlanet();
            clientSystemConnectionService.sendLifecyclePacket(new LifecyclePacket().setType(type));
        } catch (Throwable e) {
            logger.warn(e.getMessage(), e);
            throw e;
        }
    }
}
