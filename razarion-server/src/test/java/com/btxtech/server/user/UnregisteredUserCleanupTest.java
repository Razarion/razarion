package com.btxtech.server.user;

import com.btxtech.server.gameengine.ClientGameConnection;
import com.btxtech.server.gameengine.ClientGameConnectionService;
import com.btxtech.server.gameengine.ClientSystemConnection;
import com.btxtech.server.gameengine.ClientSystemConnectionService;
import com.btxtech.server.model.UserEntity;
import com.btxtech.server.model.engine.LevelEntity;
import com.btxtech.server.repository.UserRepository;
import com.btxtech.server.service.engine.PlanetRouteService;
import com.btxtech.server.service.engine.ServerGameEngineService;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Anonymous players are deleted sixty minutes after their connection closed, and that is the only
 * thing that ever frees a start-region spawn point again. Two ways of never being seen by it were
 * measured on PROD on 2026-09-16, and both leave the row standing until the next server restart:
 * a connection that ended without a close event, and a user that never connected at all.
 */
class UnregisteredUserCleanupTest {
    private static final String PLAYING = "playing";
    private static final String GONE = "gone";

    private UserRepository userRepository;
    private ClientSystemConnectionService connectionService;
    private ClientGameConnectionService gameConnectionService;
    private UserService userService;

    private static UserEntity anonymous(String userId) {
        UserEntity userEntity = new UserEntity();
        userEntity.setUserId(userId);
        userEntity.setCreationDate(new Date(0));
        return userEntity;
    }

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        connectionService = mock(ClientSystemConnectionService.class);
        userService = new UserService(null, userRepository, null, null, null, null, null, null);
        ReflectionTestUtils.setField(userService, "clientSystemConnectionService", connectionService);
        gameConnectionService = mock(ClientGameConnectionService.class);
        ReflectionTestUtils.setField(userService, "clientGameConnectionService", gameConnectionService);
        when(gameConnectionService.getOpenConnections()).thenReturn(new TreeMap<>());
        when(userRepository.findInactiveForGood(any(), any())).thenReturn(List.of());
        when(userRepository.findOpenSince(any())).thenReturn(List.of());
        when(userRepository.findNeverConnectedBefore(any())).thenReturn(List.of());
        when(connectionService.getOpenConnections()).thenReturn(new TreeMap<>());
    }

    /**
     * The row says connected and the socket is gone. Nothing else would ever notice: the close
     * timestamp comes from the close event alone, and no idle timeout is configured.
     */
    @Test
    void stampsAConnectionThatEndedWithoutACloseEvent() {
        UserEntity gone = anonymous(GONE);
        gone.setSystemConnectionOpened(LocalDateTime.now().minusHours(3));
        when(userRepository.findOpenSince(any())).thenReturn(List.of(gone));

        userService.cleanupDisconnectedUnregisteredUsers();

        assertNotNull(gone.getSystemConnectionClosed(),
                "a connection nobody holds any more has ended, whatever the row says");
        verify(userRepository).save(gone);
    }

    /**
     * The open-connection map is the authority, not the row - which is the whole point, because the
     * row is the thing that is wrong. A player who is still holding the socket keeps his base.
     */
    @Test
    void leavesAPlayerWhoIsStillConnectedAlone() {
        UserEntity playing = anonymous(PLAYING);
        playing.setSystemConnectionOpened(LocalDateTime.now().minusHours(3));
        when(userRepository.findOpenSince(any())).thenReturn(List.of(playing));
        Map<String, ClientSystemConnection> open = new TreeMap<>();
        open.put(PLAYING, mock(ClientSystemConnection.class));
        when(connectionService.getOpenConnections()).thenReturn(open);

        userService.cleanupDisconnectedUnregisteredUsers();

        assertNull(playing.getSystemConnectionClosed());
        verify(userRepository, never()).save(playing);
    }

    /**
     * Stamped rather than deleted, so the sixty minutes keep meaning "after the connection ended".
     * A player who is reloading is stamped and clears it again on reconnect; deleting here would
     * take his base during those seconds.
     */
    @Test
    void doesNotDeleteTheStampedUserInTheSamePass() {
        UserEntity gone = anonymous(GONE);
        gone.setSystemConnectionOpened(LocalDateTime.now().minusHours(3));
        when(userRepository.findOpenSince(any())).thenReturn(List.of(gone));

        userService.cleanupDisconnectedUnregisteredUsers();

        verify(userRepository, never()).delete(gone);
    }

    /**
     * A player who saved his progress stays unregistered, but he is never gone for good - the query
     * leaves him out, and should it ever hand him over, the loop does not delete him either.
     */
    @Test
    void neverDeletesAPlayerWhoSavedHisProgress() {
        UserEntity saved = anonymous("saved");
        saved.setProgressLinkState("fingerprint", null, null, null);
        saved.setProgressSaved(new java.util.Date(), null);
        saved.setSystemConnectionClosed(LocalDateTime.now().minusDays(60));
        when(userRepository.findInactiveForGood(any(), any())).thenReturn(List.of(saved));

        userService.cleanupDisconnectedUnregisteredUsers();

        verify(userRepository, never()).delete(saved);
    }

    /**
     * The bigger of the two leaks: every game start writes more than one anonymous user, and only
     * one of them ever connects. The rest own nothing and were invisible to every cleanup.
     */
    @Test
    void deletesAnAnonymousUserThatNeverConnected() {
        UserEntity neverConnected = anonymous("never");
        when(userRepository.findNeverConnectedBefore(any())).thenReturn(List.of(neverConnected));

        userService.cleanupDisconnectedUnregisteredUsers();

        verify(userRepository).delete(neverConnected);
    }

    /**
     * A player the cookie can bring back loses his base after the grace - the spawn point cannot
     * wait two weeks - but keeps his row: level, xp, quests and unlocks.
     */
    @Test
    void takesTheBaseButKeepsTheProgressOfAPlayerWhoCanComeBack() {
        BaseItemService baseItemService = mock(BaseItemService.class);
        ReflectionTestUtils.setField(userService, "baseItemService", baseItemService);
        PlayerBase playerBase = mock(PlayerBase.class);
        when(playerBase.getBaseId()).thenReturn(7);
        when(baseItemService.getPlayerBase4UserId(GONE)).thenReturn(playerBase);
        when(userRepository.findRetainedUserIdsInactiveSince(any())).thenReturn(List.of(GONE));

        userService.cleanupDisconnectedUnregisteredUsers();

        verify(baseItemService).deleteBase(7);
        verify(userRepository, never()).delete(any());
    }

    /**
     * A player who saved his progress by the mail link keeps his base like a registered one. The
     * query leaves him out; should it ever hand him over, the base stays all the same.
     */
    @Test
    void keepsTheBaseOfAPlayerWhoSavedHisProgress() {
        BaseItemService baseItemService = mock(BaseItemService.class);
        ReflectionTestUtils.setField(userService, "baseItemService", baseItemService);
        PlayerBase playerBase = mock(PlayerBase.class);
        when(playerBase.getBaseId()).thenReturn(9);
        when(baseItemService.getPlayerBase4UserId("saved")).thenReturn(playerBase);
        UserEntity saved = anonymous("saved");
        saved.setProgressSaved(new Date(), null);
        when(userRepository.findByUserId("saved")).thenReturn(Optional.of(saved));
        when(userRepository.findRetainedUserIdsInactiveSince(any())).thenReturn(List.of("saved"));

        userService.cleanupDisconnectedUnregisteredUsers();

        verify(baseItemService, never()).deleteBase(9);
    }

    /**
     * Gone for good - no cookie, or past the retention: the base goes along with the row, or it
     * would hold its spawn point with nobody left who could ever free it.
     */
    @Test
    void deletesBaseAndRowOfAPlayerWhoCannotComeBack() {
        BaseItemService baseItemService = mock(BaseItemService.class);
        ReflectionTestUtils.setField(userService, "baseItemService", baseItemService);
        PlayerBase playerBase = mock(PlayerBase.class);
        when(playerBase.getBaseId()).thenReturn(8);
        when(baseItemService.getPlayerBase4UserId(GONE)).thenReturn(playerBase);
        UserEntity gone = anonymous(GONE);
        when(userRepository.findInactiveForGood(any(), any())).thenReturn(List.of(gone));

        userService.cleanupDisconnectedUnregisteredUsers();

        verify(baseItemService).deleteBase(8);
        verify(userRepository).delete(gone);
    }

    /**
     * The expensive mistake this guards. A registered player is expected to come back and keeps his
     * base regardless - and the query cannot tell the two apart, so the check has to be here.
     */
    @Test
    void keepsARegisteredUserThatNeverConnected() {
        UserEntity registered = anonymous("registered");
        // createRegisterState() reads the verification dates, not the email.
        registered.setVerifiedDone();
        when(userRepository.findNeverConnectedBefore(any())).thenReturn(List.of(registered));

        userService.cleanupDisconnectedUnregisteredUsers();

        verify(userRepository, never()).delete(registered);
    }

    /**
     * PROD, 2026-11-29: the system connection of a phone died at 08:39 and the player played on over
     * the game connection for another 37 minutes. The close stamp has to move along with him, or the
     * grace runs out in the middle of his game and his base goes.
     */
    @Test
    void movesTheCloseStampAlongWhileTheGameConnectionIsOpen() {
        UserEntity playing = anonymous(PLAYING);
        LocalDateTime closedLongAgo = LocalDateTime.now().minusMinutes(59);
        playing.setSystemConnectionClosed(closedLongAgo);
        when(userRepository.findByUserId(PLAYING)).thenReturn(Optional.of(playing));
        gameConnectionOpen(PLAYING);

        userService.cleanupDisconnectedUnregisteredUsers();

        assertTrue(playing.getSystemConnectionClosed().isAfter(closedLongAgo.plusMinutes(58)),
                "the grace starts again from the last minute the game connection was seen open");
        verify(userRepository).save(playing);
    }

    /** Nothing to move for a player whose system connection is open as well. */
    @Test
    void leavesTheRowAloneWhenBothConnectionsAreOpen() {
        UserEntity playing = anonymous(PLAYING);
        playing.setSystemConnectionOpened(LocalDateTime.now().minusMinutes(5));
        when(userRepository.findByUserId(PLAYING)).thenReturn(Optional.of(playing));
        gameConnectionOpen(PLAYING);

        userService.cleanupDisconnectedUnregisteredUsers();

        assertNull(playing.getSystemConnectionClosed());
        verify(userRepository, never()).save(playing);
    }

    /** A user with an open game connection is not one that never connected. */
    @Test
    void keepsAnAnonymousUserWhoseGameConnectionIsOpen() {
        UserEntity gameOnly = anonymous(PLAYING);
        when(userRepository.findNeverConnectedBefore(any())).thenReturn(List.of(gameOnly));
        gameConnectionOpen(PLAYING);

        userService.cleanupDisconnectedUnregisteredUsers();

        verify(userRepository, never()).delete(gameOnly);
    }

    /**
     * Two servers share one database, one planet each. An unverified account of the other planet is
     * that server's to delete: only it can take the base out of its running planet with the row.
     */
    @Test
    void leavesAnUnverifiedUserOfTheOtherPlanetToItsServer() {
        UserEntity elsewhere = anonymous(GONE);
        LevelEntity level12 = new LevelEntity();
        level12.setId(281);
        elsewhere.setLevel(level12);
        when(userRepository.findUnverifiedUsersOlderThan(any())).thenReturn(List.of(elsewhere));
        PlanetRouteService planetRouteService = mock(PlanetRouteService.class);
        when(planetRouteService.isConfigured()).thenReturn(true);
        when(planetRouteService.foreignPlanetPath(281)).thenReturn("/planet2");
        ReflectionTestUtils.setField(userService, "planetRouteService", planetRouteService);

        userService.cleanupUnverifiedUsersAfter24h();

        verify(userRepository, never()).delete(elsewhere);
    }

    /**
     * On the PvP planet bases stay for good: neither the base nor its owner goes, by none of the cleanups.
     */
    @Test
    void keepsEveryBaseAndItsOwnerOnThePvpPlanet() {
        ServerGameEngineService serverGameEngineService = mock(ServerGameEngineService.class);
        when(serverGameEngineService.isPvpPlanet()).thenReturn(true);
        ReflectionTestUtils.setField(userService, "serverGameEngineCrudPersistence", serverGameEngineService);
        BaseItemService baseItemService = mock(BaseItemService.class);
        ReflectionTestUtils.setField(userService, "baseItemService", baseItemService);
        PlayerBase playerBase = mock(PlayerBase.class);
        when(playerBase.getBaseId()).thenReturn(7);
        when(baseItemService.getPlayerBase4UserId(any())).thenReturn(playerBase);
        UserEntity gone = anonymous(GONE);
        when(userRepository.findRetainedUserIdsInactiveSince(any())).thenReturn(List.of(GONE));
        when(userRepository.findInactiveForGood(any(), any())).thenReturn(List.of(gone));
        when(userRepository.findUnverifiedUsersOlderThan(any())).thenReturn(List.of(gone));
        when(userRepository.findAll()).thenReturn(List.of(gone));

        userService.cleanupDisconnectedUnregisteredUsers();
        userService.cleanupUnverifiedUsersAfter24h();
        userService.cleanupUnregisteredUsersStartup();

        verify(baseItemService, never()).deleteBase(7);
        verify(userRepository, never()).delete(any());
    }

    private void gameConnectionOpen(String userId) {
        Map<String, ClientGameConnection> open = new TreeMap<>();
        open.put(userId, mock(ClientGameConnection.class));
        when(gameConnectionService.getOpenConnections()).thenReturn(open);
    }
}
