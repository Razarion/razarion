package com.btxtech.server.service.engine;

import com.btxtech.server.gameengine.ClientSystemConnectionService;
import com.btxtech.server.gameengine.ServerGameEngineControl;
import com.btxtech.server.gameengine.ServerUnlockService;
import com.btxtech.server.model.engine.LevelEntity;
import com.btxtech.server.service.history.HistoryService;
import com.btxtech.server.service.tracking.MetaConversionService;
import com.btxtech.server.service.tracking.RedditConversionService;
import com.btxtech.server.service.tracking.UserActivityService;
import com.btxtech.server.service.tracking.XConversionService;
import com.btxtech.server.user.UserService;
import com.btxtech.shared.datatypes.LifecyclePacket;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.gameengine.datatypes.config.QuestConfig;
import com.btxtech.shared.gameengine.planet.quest.QuestService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The level-up onto another planet tells the client the path of that planet's server, so that "Take
 * off" needs one reload. Without the path the old server had to send the page on, a second start.
 */
class ServerLevelQuestServicePlanetChangeTest {
    private static final String USER_ID = "user-1";

    private final UserService userService = mock(UserService.class);
    private final LevelCrudService levelCrudService = mock(LevelCrudService.class);
    private final ServerGameEngineControl serverGameEngineControl = mock(ServerGameEngineControl.class);
    private final ClientSystemConnectionService clientSystemConnectionService = mock(ClientSystemConnectionService.class);
    private final PlanetRouteService planetRouteService = mock(PlanetRouteService.class);

    private final ServerLevelQuestService serverLevelQuestService = new ServerLevelQuestService(mock(QuestService.class),
            mock(ServerGameEngineService.class),
            levelCrudService,
            userService,
            clientSystemConnectionService,
            () -> serverGameEngineControl,
            mock(ServerUnlockService.class),
            mock(QuestConfigService.class),
            mock(UserActivityService.class),
            mock(RedditConversionService.class),
            mock(XConversionService.class),
            mock(MetaConversionService.class),
            mock(HistoryService.class),
            new QueuedEngineEventExecutor(true),
            planetRouteService);

    @BeforeEach
    void setUp() {
        LevelEntity level11 = mock(LevelEntity.class);
        when(level11.getNumber()).thenReturn(11);
        when(level11.getXp2LevelUp()).thenReturn(30);
        LevelEntity level12 = mock(LevelEntity.class);
        when(level12.getId()).thenReturn(12);
        when(level12.getNumber()).thenReturn(12);
        when(levelCrudService.getEntity(11)).thenReturn(level11);
        when(levelCrudService.getNextLevel(level11)).thenReturn(level12);
        when(userService.getUserContextTransactional(USER_ID)).thenReturn(new UserContext().userId(USER_ID).levelId(11).xp(0));
        when(userService.findActiveQuestConfig4CurrentUser(USER_ID)).thenReturn(new QuestConfig());
    }

    @Test
    void namesThePathOfTheNewPlanet() {
        when(planetRouteService.foreignPlanetPath(12)).thenReturn("/planet2");

        serverLevelQuestService.onQuestPassed(USER_ID, new QuestConfig().id(392).xp(30));

        ArgumentCaptor<LifecyclePacket> packet = ArgumentCaptor.forClass(LifecyclePacket.class);
        verify(clientSystemConnectionService).sendLifecyclePacket(eq(USER_ID), packet.capture());
        assertEquals(LifecyclePacket.Type.PLANET_CHANGE, packet.getValue().getType());
        assertEquals("/planet2", packet.getValue().getPlanetPath());
        verify(serverGameEngineControl).leavePlanet(USER_ID);
    }

    @Test
    void staysOnThePlanetOfTheLevel() {
        when(planetRouteService.foreignPlanetPath(12)).thenReturn(null);

        serverLevelQuestService.onQuestPassed(USER_ID, new QuestConfig().id(392).xp(30));

        verify(clientSystemConnectionService, never()).sendLifecyclePacket(anyString(), any());
        verify(serverGameEngineControl, never()).leavePlanet(anyString());
    }
}
