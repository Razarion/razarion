package com.btxtech.server.gameengine;

import com.btxtech.server.AuthHandshakeInterceptor;
import com.btxtech.server.model.Roles;
import com.btxtech.server.service.tracking.MetaConversionService;
import com.btxtech.server.service.tracking.PageRequestService;
import com.btxtech.server.service.tracking.RedditConversionService;
import com.btxtech.server.service.tracking.XConversionService;
import com.btxtech.server.user.UserService;
import jakarta.inject.Provider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The one connection of a game page: the system part for as long as the socket is up, the game
 * part from GAME_JOIN to GAME_LEAVE - a HOLD or a warm restart stops the engine, not the connection.
 */
class ClientConnectionServiceTest {
    private static final String USER = "player";
    private UserService userService;
    private ClientSystemConnection system;
    private ClientGameConnection firstGame;
    private ClientGameConnection secondGame;
    private RedditConversionService reddit;
    private PageRequestService pageRequests;
    private ClientSystemConnectionService systemService;
    private ClientGameConnectionService gameService;
    private ClientConnectionService service;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        userService = mock(UserService.class);
        when(userService.getOrCreateUserId(any(), any(), any())).thenReturn(USER);
        system = mock(ClientSystemConnection.class);
        when(system.getUserId()).thenReturn(USER);
        firstGame = mock(ClientGameConnection.class);
        secondGame = mock(ClientGameConnection.class);
        when(firstGame.getUserId()).thenReturn(USER);
        when(secondGame.getUserId()).thenReturn(USER);
        Provider<ClientSystemConnection> systemProvider = mock(Provider.class);
        when(systemProvider.get()).thenReturn(system);
        Provider<ClientGameConnection> gameProvider = mock(Provider.class);
        when(gameProvider.get()).thenReturn(firstGame, secondGame);
        ObjectProvider<ServerRestartAnnouncementService> announcements = mock(ObjectProvider.class);
        when(announcements.getObject()).thenReturn(mock(ServerRestartAnnouncementService.class));
        reddit = mock(RedditConversionService.class);
        pageRequests = mock(PageRequestService.class);
        systemService = new ClientSystemConnectionService(systemProvider, userService, announcements, mock(ObjectProvider.class));
        gameService = new ClientGameConnectionService(gameProvider,
                pageRequests, reddit, mock(XConversionService.class), mock(MetaConversionService.class));
        service = new ClientConnectionService(systemService, gameService, null, userService);
    }

    private static WebSocketSession session() {
        WebSocketSession session = mock(WebSocketSession.class);
        Map<String, Object> attributes = new HashMap<>();
        when(session.getAttributes()).thenReturn(attributes);
        return session;
    }

    @Test
    void theGameTakesPartOnlyFromJoinToLeave() {
        WebSocketSession session = session();
        service.afterConnectionEstablished(session);

        verify(system).init(any(), eq(USER));
        assertSame(system, systemService.getOpenConnections().get(USER), "online from the first moment");
        assertTrue(gameService.getOpenConnections().isEmpty(), "no world before the worker joins");

        service.handleMessage(session, new TextMessage("TICK_COUNT_REQUEST#null"));
        verify(firstGame, never()).handleText(anyString());

        service.handleMessage(session, new TextMessage("!GAME_JOIN#\"uuid-1\""));
        assertSame(firstGame, gameService.getOpenConnections().get(USER));
        verify(firstGame).init(any(), eq(USER), eq(false));
        verify(firstGame).setGameSessionUuid("uuid-1");
        verify(firstGame).sendInitialSlaveSyncInfo(USER);

        service.handleMessage(session, new TextMessage("TICK_COUNT_REQUEST#null"));
        verify(firstGame).handleText("TICK_COUNT_REQUEST#null");
        service.handleMessage(session, new TextMessage("!PING#null"));
        verify(system).handleText("PING#null");
        verify(system, times(4)).touch();

        // HOLD: the engine stops, the player stays online
        service.handleMessage(session, new TextMessage("!GAME_LEAVE#null"));
        assertTrue(gameService.getOpenConnections().isEmpty());
        assertSame(system, systemService.getOpenConnections().get(USER));
        verify(userService, never()).onClientSystemConnectionClosed(USER);

        service.afterConnectionClosed(session, CloseStatus.GOING_AWAY);
        assertTrue(systemService.getOpenConnections().isEmpty());
        verify(userService, times(1)).onClientSystemConnectionClosed(USER);
        verify(reddit, times(1)).unregisterUser(USER);
    }

    @Test
    void aSecondJoinReplacesTheFirstAndTheCloseTakesBoth() {
        WebSocketSession session = session();
        service.afterConnectionEstablished(session);
        service.handleMessage(session, new TextMessage("!GAME_JOIN#\"uuid-1\""));
        // A warm restart, or the join again after a reconnect: the world goes out whole again
        service.handleMessage(session, new TextMessage("!GAME_JOIN#\"uuid-2\""));

        assertSame(secondGame, gameService.getOpenConnections().get(USER));
        verify(secondGame).sendInitialSlaveSyncInfo(USER);
        service.handleMessage(session, new TextMessage("MOVE_COMMAND#{}"));
        verify(secondGame).handleText("MOVE_COMMAND#{}");
        verify(firstGame, never()).handleText(anyString());

        service.afterConnectionClosed(session, CloseStatus.GOING_AWAY);
        assertTrue(gameService.getOpenConnections().isEmpty());
        assertFalse(systemService.getOpenConnections().containsKey(USER));
        verify(userService, times(1)).onClientSystemConnectionClosed(USER);
    }

    @Test
    void theWatchdogClosesTheSharedSocket() {
        WebSocketSession session = session();
        service.afterConnectionEstablished(session);
        service.handleMessage(session, new TextMessage("!GAME_JOIN#\"uuid-1\""));
        when(system.millisSilent(org.mockito.ArgumentMatchers.anyLong())).thenReturn(ClientSystemConnectionService.SILENT_LIMIT_MS + 1);

        systemService.closeSilentConnections();
        verify(system).closeSilent();
        // Tomcat's close event of that socket
        service.afterConnectionClosed(session, new CloseStatus(ClientSystemConnection.CLOSE_SILENT));

        assertTrue(gameService.getOpenConnections().isEmpty());
        verify(userService, times(1)).onClientSystemConnectionClosed(USER);
        verify(firstGame, never()).init(any(), anyString(), eq(true));
        verify(firstGame, times(1)).init(any(), anyString(), anyBoolean());
    }

    @Test
    void theStartupGoesToTheAdNetworksOncePerPageLoad() {
        when(pageRequests.findRdtCidByHttpSessionId(any())).thenReturn("rdt-1");
        WebSocketSession session = session();
        service.afterConnectionEstablished(session);

        service.handleMessage(session, new TextMessage("!GAME_JOIN#\"uuid-1\""));
        // A warm restart, and a reconnect: the same page joins again
        service.handleMessage(session, new TextMessage("!GAME_JOIN#\"uuid-1\""));
        service.handleMessage(session, new TextMessage("!GAME_LEAVE#null"));
        service.handleMessage(session, new TextMessage("!GAME_JOIN#\"uuid-1\""));

        verify(reddit, times(3)).registerUser(USER, "rdt-1");
        verify(reddit, times(1)).sendClientStartupEvent("rdt-1");

        // A reload: a new page, a new game session
        service.handleMessage(session, new TextMessage("!GAME_JOIN#\"uuid-2\""));
        verify(reddit, times(2)).sendClientStartupEvent("rdt-1");
    }

    /**
     * The recorder watches on the same endpoint as the pages since the old ones were taken out
     * (2026-12-06): it is sent the world from GAME_JOIN on, read-only, but gets no system half - it
     * is no player, and would otherwise stand in the online and presence lists and be sent quests.
     */
    @Test
    @SuppressWarnings("unchecked")
    void theRecorderJoinsTheGameWithoutASystemHalf() {
        Converter<Jwt, AbstractAuthenticationToken> converter = mock(Converter.class);
        TestingAuthenticationToken recorderAuth = new TestingAuthenticationToken("recorder", null, Roles.RECORDER);
        when(converter.convert(any())).thenReturn(recorderAuth);
        service = new ClientConnectionService(systemService, gameService, converter, userService);
        WebSocketSession session = session();
        session.getAttributes().put(AuthHandshakeInterceptor.JWT_BEARER_TOKEN, mock(Jwt.class));

        service.afterConnectionEstablished(session);
        service.handleMessage(session, new TextMessage("!GAME_JOIN#\"\""));

        assertTrue(systemService.getOpenConnections().isEmpty(), "not online, not in the presence list");
        verify(userService, never()).onClientSystemConnectionOpened(anyString());
        verify(system, never()).init(any(), anyString());
        assertSame(firstGame, gameService.getOpenConnections().get(USER));
        verify(firstGame).init(any(), eq(USER), eq(true));
        verify(firstGame).sendInitialSlaveSyncInfo(USER);
        verify(reddit, never()).registerUser(anyString(), anyString());

        // A system packet other than join and leave goes nowhere
        service.handleMessage(session, new TextMessage("!PING#null"));
        service.afterConnectionClosed(session, CloseStatus.GOING_AWAY);
        assertTrue(gameService.getOpenConnections().isEmpty());
        verify(userService, never()).onClientSystemConnectionClosed(anyString());
    }
}
