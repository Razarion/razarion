package com.btxtech.server.gameengine;

import com.btxtech.server.AuthHandshakeInterceptor;
import com.btxtech.server.model.Roles;
import com.btxtech.server.model.tracking.PageRequest;
import com.btxtech.server.service.tracking.MetaConversionService;
import com.btxtech.server.service.tracking.PageRequestService;
import com.btxtech.server.service.tracking.RedditConversionService;
import com.btxtech.server.service.tracking.XConversionService;
import com.btxtech.server.user.UserService;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.datatypes.packets.PlayerBaseInfo;
import com.btxtech.shared.gameengine.datatypes.packets.ProjectileFiredInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncItemDeletedInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncItemSpawnStart;
import com.btxtech.shared.gameengine.datatypes.packets.TickInfo;
import com.btxtech.shared.gameengine.planet.connection.GameConnectionPacket;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncBoxItem;
import com.btxtech.shared.gameengine.planet.model.SyncItem;
import com.btxtech.shared.gameengine.planet.model.SyncResourceItem;
import com.btxtech.shared.system.ConnectionMarshaller;
import jakarta.inject.Provider;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.socket.server.support.HttpSessionHandshakeInterceptor;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static com.btxtech.server.gameengine.ClientGameConnection.MAPPER;

@Service
public class ClientGameConnectionService extends TextWebSocketHandler {
    private static final String CLIENT_GAME_CONNECTION = "ClientGameConnection";
    private final Logger logger = LoggerFactory.getLogger(ClientGameConnectionService.class);
    /**
     * Every open game connection of a user, oldest first. A list, not one per user: a second tab of
     * the same player used to replace the first, which from then on got nothing from the server -
     * no base, no builder, no tick - while its orders still arrived and were carried out (local
     * test, 2026-10-11). Each of the user's tabs is served now; sends to the user go to all of them.
     */
    private final Map<String, List<ClientGameConnection>> gameConnections = new HashMap<>();
    /**
     * The game sessions - page loads - whose startup went to the ad networks. A page joins the game
     * again after every reconnect of its connection and every warm restart, and each join is still
     * registered for the later events, but the startup is one per page load, as it was when a page
     * opened its game connection once: a warm restart would otherwise report every player online
     * at once. Bounded; the oldest go first.
     */
    private final Map<String, Boolean> startupReported = new LinkedHashMap<>(16, 0.75f, false) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Boolean> eldest) {
            return size() > 10_000;
        }
    };
    private final Provider<ClientGameConnection> provider;
    private final Converter<Jwt, AbstractAuthenticationToken> jwtAuthenticationConverter;
    private final UserService userService;
    private final PageRequestService pageRequestService;
    private final RedditConversionService redditConversionService;
    private final XConversionService xConversionService;
    private final MetaConversionService metaConversionService;

    public ClientGameConnectionService(Provider<ClientGameConnection> provider,
                                       Converter<Jwt, AbstractAuthenticationToken> jwtAuthenticationConverter,
                                       UserService userService,
                                       PageRequestService pageRequestService,
                                       RedditConversionService redditConversionService,
                                       XConversionService xConversionService,
                                       MetaConversionService metaConversionService) {
        this.provider = provider;
        this.jwtAuthenticationConverter = jwtAuthenticationConverter;
        this.userService = userService;
        this.pageRequestService = pageRequestService;
        this.redditConversionService = redditConversionService;
        this.xConversionService = xConversionService;
        this.metaConversionService = metaConversionService;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession wsSession) {
        Authentication auth = WebSocketUtils.getJwtFromWsSession(wsSession, jwtAuthenticationConverter);
        var httpSessionId = (String) wsSession.getAttributes().get(HttpSessionHandshakeInterceptor.HTTP_SESSION_ID_ATTR_NAME);
        var anonymousToken = (String) wsSession.getAttributes().get(AuthHandshakeInterceptor.ANONYMOUS_TOKEN);
        String userId = userService.getOrCreateUserId(auth, httpSessionId, anonymousToken);
        var clientGameConnection = open(ClientConnectionService.decorate(wsSession), userId, isRecorder(auth), null);
        wsSession.getAttributes().put(CLIENT_GAME_CONNECTION, clientGameConnection);
    }

    /**
     * The user takes part in the game on this session: from here on it is sent the world - right
     * away, whole - and every change to it. Its own session (/gameconnection), or the one it shares
     * with the system packets after GAME_JOIN (ClientConnectionService).
     */
    ClientGameConnection open(WebSocketSession wsSession, String userId, boolean recorder, String gameSessionUuid) {
        var clientGameConnection = provider.get();
        clientGameConnection.init(wsSession, userId, recorder);
        clientGameConnection.setGameSessionUuid(gameSessionUuid);
        synchronized (gameConnections) {
            gameConnections.computeIfAbsent(userId, id -> new ArrayList<>()).add(clientGameConnection);
        }
        clientGameConnection.sendInitialSlaveSyncInfo(clientGameConnection.getUserId());
        if (!recorder) {
            // Not for the recorder: not a visitor, nothing to report to the ad networks, whatever
            // the HTTP session says.
            registerConversions(userId, (String) wsSession.getAttributes().get(HttpSessionHandshakeInterceptor.HTTP_SESSION_ID_ATTR_NAME), firstJoin(gameSessionUuid));
        }
        return clientGameConnection;
    }

    /** True the first time a game session joins; always true without one (/gameconnection, a page loaded before). */
    private boolean firstJoin(String gameSessionUuid) {
        if (gameSessionUuid == null || gameSessionUuid.isEmpty()) {
            return true;
        }
        synchronized (startupReported) {
            return startupReported.put(gameSessionUuid, Boolean.TRUE) == null;
        }
    }

    private void registerConversions(String userId, String httpSessionId, boolean reportStartup) {
        String rdtCid = pageRequestService.findRdtCidByHttpSessionId(httpSessionId);
        if (rdtCid != null) {
            redditConversionService.registerUser(userId, rdtCid);
            if (reportStartup) {
                redditConversionService.sendClientStartupEvent(rdtCid);
            }
        }
        String twclid = pageRequestService.findTwclidByHttpSessionId(httpSessionId);
        if (twclid != null) {
            xConversionService.registerUser(userId, twclid);
            if (reportStartup) {
                xConversionService.sendClientStartupEvent(twclid);
            }
        }
        // The whole visit, not only the click id: it carries the browser Meta wants with every
        // event, and this is the last moment it is known.
        PageRequest metaVisit = pageRequestService.findFbclidPageRequest(httpSessionId);
        if (metaVisit != null) {
            metaConversionService.registerUser(userId, metaVisit.getFbclid(), metaVisit.getUserAgent());
            if (reportStartup) {
                metaConversionService.sendClientStartupEvent(metaVisit.getFbclid(), metaVisit.getUserAgent());
            }
        }
        // TODO connectionTrackingPersistence.onGameConnectionOpened(clientSystemConnection.getSession().getHttpSessionId(), clientSystemConnection.getSession());
    }

    private static boolean isRecorder(Authentication auth) {
        return auth != null && auth.getAuthorities().stream()
                .anyMatch(authority -> Roles.RECORDER.equals(authority.getAuthority()));
    }

    @Override
    public void handleMessage(WebSocketSession session, WebSocketMessage<?> message) {
        var clientGameConnection = (ClientGameConnection) session.getAttributes().get(CLIENT_GAME_CONNECTION);
        clientGameConnection.handleMessage(message);
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        WebSocketUtils.logTransportError(logger, session, exception);
    }

    @Override
    public void afterConnectionClosed(WebSocketSession wsSession, CloseStatus closeStatus) {
        close((ClientGameConnection) wsSession.getAttributes().get(CLIENT_GAME_CONNECTION), "closed");
    }

    /** The user no longer takes part in the game on this connection; idempotent. */
    void close(ClientGameConnection clientGameConnection, String reason) {
        if (clientGameConnection == null) {
            // afterConnectionEstablished() failed before it registered anything
            return;
        }
        boolean last;
        synchronized (gameConnections) {
            List<ClientGameConnection> connections = gameConnections.get(clientGameConnection.getUserId());
            if (connections == null || !connections.contains(clientGameConnection)) {
                return;
            }
            // Only this connection - see ClientSystemConnectionService.afterConnectionClosed. Removing
            // by user id took out the newer connection of a reload, and from then on the player's tab
            // got no base, no builder and no tick from the server while its orders still arrived.
            last = ClientSystemConnectionService.removeConnection(gameConnections, clientGameConnection.getUserId(), clientGameConnection);
            logger.info("Websocket clientGameConnection {} {}{}", reason, clientGameConnection,
                    last ? "" : " (the user still holds another connection)");
        }
        if (!last) {
            // The conversion registrations go on for the connection that is still open.
            return;
        }
        redditConversionService.unregisterUser(clientGameConnection.getUserId());
        xConversionService.unregisterUser(clientGameConnection.getUserId());
        metaConversionService.unregisterUser(clientGameConnection.getUserId());
    }

    public void onBaseCreated(PlayerBaseFull playerBase) {
        sendToClients(GameConnectionPacket.BASE_CREATED, playerBase.getPlayerBaseInfo());
    }

    public void onBaseDeleted(PlayerBase playerBase) {
        sendToClients(GameConnectionPacket.BASE_DELETED, playerBase.getBaseId());
    }

    public void onBaseNameChanged(PlayerBase playerBase) {
        sendToClients(GameConnectionPacket.BASE_NAME_CHANGED, new PlayerBaseInfo().baseId(playerBase.getBaseId()).name(playerBase.getName()));
    }

    public void sendTickinfo(TickInfo tickInfo) {
        sendToClients(GameConnectionPacket.TICK_INFO, tickInfo);
    }

    public void sendResourcesBalanceChanged(PlayerBase playerBase, int resources) {
        sendToClient(playerBase.getUserId(), GameConnectionPacket.RESOURCE_BALANCE_CHANGED, resources);
    }

    public void onSyncItemSpawnStart(SyncBaseItem syncBaseItem) {
        SyncItemSpawnStart syncItemSpawnStart = new SyncItemSpawnStart();
        syncItemSpawnStart.setBaseItemTypeId(syncBaseItem.getBaseItemType().getId());
        syncItemSpawnStart.setPosition(syncBaseItem.getAbstractSyncPhysical().getPosition());
        sendToClients(GameConnectionPacket.SYNC_ITEM_SPAWN_START, syncItemSpawnStart);
    }

    public void onProjectileFired(int actorSyncBaseItemId, int targetSyncBaseItemId, DecimalPosition targetPosition) {
        ProjectileFiredInfo info = new ProjectileFiredInfo();
        info.setActorSyncBaseItemId(actorSyncBaseItemId);
        info.setTargetSyncBaseItemId(targetSyncBaseItemId);
        info.setTargetPosition(targetPosition);
        sendToClients(GameConnectionPacket.PROJECTILE_FIRED, info);
    }

    public void onSyncItemRemoved(SyncItem syncItem, boolean explode) {
        SyncItemDeletedInfo syncItemDeletedInfo = new SyncItemDeletedInfo();
        syncItemDeletedInfo.setId(syncItem.getId()).setExplode(explode);
        sendToClients(GameConnectionPacket.SYNC_ITEM_DELETED, syncItemDeletedInfo);
    }

    public void onSyncResourceItemCreated(SyncResourceItem syncResourceItem) {
        sendToClients(GameConnectionPacket.SYNC_RESOURCE_ITEM_CHANGED, syncResourceItem.getSyncInfo());
    }

    public void onSyncBoxCreated(SyncBoxItem syncBoxItem) {
        sendToClients(GameConnectionPacket.SYNC_BOX_ITEM_CHANGED, syncBoxItem.getSyncInfo());
    }

    /** The user's newest connection, or null when he has none. */
    public ClientGameConnection getClientGameConnection(String userId) {
        synchronized (gameConnections) {
            return ClientSystemConnectionService.newest(gameConnections.get(userId));
        }
    }

    /**
     * A copy, taken under the same lock the senders use. Callers get a stable list to work with
     * instead of a view that a closing connection could pull out from under them.
     */
    public Map<String, ClientGameConnection> getOpenConnections() {
        synchronized (gameConnections) {
            Map<String, ClientGameConnection> open = new HashMap<>();
            gameConnections.forEach((userId, connections) -> open.put(userId, ClientSystemConnectionService.newest(connections)));
            return open;
        }
    }

    private void sendToClients(GameConnectionPacket packet, Object object) {
        String text;
        try {
            text = ConnectionMarshaller.marshall(packet, MAPPER.writeValueAsString(object));
        } catch (Throwable throwable) {
            logger.warn(throwable.getMessage(), throwable);
            return;
        }

        // Over a copy: a send that fails closes its socket on this very thread, and the close takes the
        // connection out of the lists (the lock is reentrant). Iterating the lists themselves then threw
        // a ConcurrentModificationException past the per-connection catch into the game engine - on PROD
        // 2026-12-03 into createHumanBaseWithBaseItem, which dropped the new base and left its first unit
        // without one, and from then on every planet backup failed on that unit. Still sent under the
        // lock, so that the packets of two threads reach every client in one order as before.
        synchronized (gameConnections) {
            List<ClientGameConnection> all = new ArrayList<>();
            gameConnections.values().forEach(all::addAll);
            for (ClientGameConnection gameConnection : all) {
                try {
                    gameConnection.sendToClient(text);
                } catch (Throwable throwable) {
                    logger.warn(throwable.getMessage(), throwable);
                }
            }
        }
    }

    private void sendToClient(String userId, GameConnectionPacket packet, Object object) {
        List<ClientGameConnection> connections;
        synchronized (gameConnections) {
            List<ClientGameConnection> open = gameConnections.get(userId);
            if (open == null) {
                return;
            }
            connections = new ArrayList<>(open);
        }
        try {
            String text = ConnectionMarshaller.marshall(packet, MAPPER.writeValueAsString(object));
            for (ClientGameConnection clientGameConnection : connections) {
                try {
                    clientGameConnection.sendToClient(text);
                } catch (Throwable throwable) {
                    logger.warn(throwable.getMessage(), throwable);
                }
            }
        } catch (Throwable throwable) {
            logger.warn(throwable.getMessage(), throwable);
        }
    }
}
