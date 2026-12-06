package com.btxtech.server.gameengine;

import com.btxtech.server.AuthHandshakeInterceptor;
import com.btxtech.server.model.Roles;
import com.btxtech.server.user.UserService;
import com.btxtech.shared.system.ConnectionMarshaller;
import com.btxtech.shared.system.SystemConnectionPacket;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.SessionLimitExceededException;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.socket.server.support.HttpSessionHandshakeInterceptor;

import java.io.IOException;

/**
 * The one connection a game page holds (CommonUrl#CONNECTION_WEB_SOCKET_ENDPOINT): the system
 * packets, with ConnectionMarshaller#SYSTEM_PREFIX, and - from GAME_JOIN to GAME_LEAVE - the game
 * packets, as they are.
 * <p>
 * Until 2026-11-29 a page held two, the system connection on the page and the game connection in
 * the worker, and the server knew a player as online by the first alone. They died apart: on PROD a
 * phone in Instagram's browser lost its system connection and played on over the game connection
 * for 37 minutes, to level 15, without its level-up or its next quest and offline for everybody
 * else; another lost its game connection and stood in the presence list as a newcomer new players
 * were put next to. One connection is either there or not.
 * <p>
 * Behind it the two connections are what they were: a ClientSystemConnection for the whole life of
 * the socket and a ClientGameConnection while the worker takes part, both on the same session.
 * <p>
 * The recorder joins the game here too, but gets no system half: it is no player, and with one it
 * would stand in everybody's online and presence lists and be sent quests. The two old endpoints,
 * /systemconnection and /gameconnection, were kept for pages loaded before 2026-11-29 and for the
 * recorder, and taken out on 2026-12-06: no page had been on them since the deploys after that.
 */
@Service
public class ClientConnectionService extends TextWebSocketHandler {
    private static final String SYSTEM = "ClientConnection.system";
    private static final String GAME = "ClientConnection.game";
    /** The user id of the recorder's session, in place of a system half. */
    private static final String RECORDER = "ClientConnection.recorder";
    /**
     * How long one send may take before the session is given up, and how much may queue behind it.
     * The world a game connection starts with is some 340 kB (PROD 22.11.2026).
     */
    private static final int SEND_TIME_LIMIT_MS = 20_000;
    private static final int BUFFER_SIZE_LIMIT = 8 * 1024 * 1024;
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private final Logger logger = LoggerFactory.getLogger(ClientConnectionService.class);
    private final ClientSystemConnectionService clientSystemConnectionService;
    private final ClientGameConnectionService clientGameConnectionService;
    private final Converter<Jwt, AbstractAuthenticationToken> jwtAuthenticationConverter;
    private final UserService userService;

    public ClientConnectionService(ClientSystemConnectionService clientSystemConnectionService,
                                   ClientGameConnectionService clientGameConnectionService,
                                   Converter<Jwt, AbstractAuthenticationToken> jwtAuthenticationConverter,
                                   UserService userService) {
        this.clientSystemConnectionService = clientSystemConnectionService;
        this.clientGameConnectionService = clientGameConnectionService;
        this.jwtAuthenticationConverter = jwtAuthenticationConverter;
        this.userService = userService;
    }

    /**
     * One send at a time on a session, from whichever thread: the game engine's tick, the quests,
     * the request threads (chat, emotes) and the socket's own (PONG, the world after GAME_JOIN). A
     * Tomcat session taking a second send while the first is still going fails it with
     * TEXT_PARTIAL_WRITING - PROD, 2026-11-29, on a game connection. Two connections on one session
     * would only make that more likely.
     */
    static WebSocketSession decorate(WebSocketSession wsSession) {
        return new LimitClosingSessionDecorator(wsSession);
    }

    /**
     * Closes a session that went over its limits: the decorator itself only throws once and from
     * then on drops every send without a word, and the socket stayed open with nothing going out -
     * not even the PONG - until the client gave up on its heartbeat or the server on its silence.
     */
    private static class LimitClosingSessionDecorator extends ConcurrentWebSocketSessionDecorator {
        private static final Logger LOGGER = LoggerFactory.getLogger(LimitClosingSessionDecorator.class);

        LimitClosingSessionDecorator(WebSocketSession delegate) {
            super(delegate, SEND_TIME_LIMIT_MS, BUFFER_SIZE_LIMIT);
        }

        @Override
        public void sendMessage(WebSocketMessage<?> message) throws IOException {
            try {
                super.sendMessage(message);
            } catch (SessionLimitExceededException e) {
                LOGGER.warn("Closing web socket {}: {}", getId(), e.getMessage());
                try {
                    close(CloseStatus.SESSION_NOT_RELIABLE);
                } catch (Throwable t) {
                    LOGGER.warn("Closing web socket {} failed: {}", getId(), t.getMessage());
                }
            }
        }
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession rawSession) {
        Authentication auth = WebSocketUtils.getJwtFromWsSession(rawSession, jwtAuthenticationConverter);
        var httpSessionId = (String) rawSession.getAttributes().get(HttpSessionHandshakeInterceptor.HTTP_SESSION_ID_ATTR_NAME);
        var anonymousToken = (String) rawSession.getAttributes().get(AuthHandshakeInterceptor.ANONYMOUS_TOKEN);
        String userId = userService.getOrCreateUserId(auth, httpSessionId, anonymousToken);
        WebSocketSession wsSession = decorate(rawSession);
        // The same attributes on both: the decorator hands out the raw session's.
        rawSession.getAttributes().put(GAME + ".session", wsSession);
        if (isRecorder(auth)) {
            rawSession.getAttributes().put(RECORDER, userId);
            return;
        }
        rawSession.getAttributes().put(SYSTEM, clientSystemConnectionService.open(wsSession, userId));
    }

    static boolean isRecorder(Authentication auth) {
        return auth != null && auth.getAuthorities().stream()
                .anyMatch(authority -> Roles.RECORDER.equals(authority.getAuthority()));
    }

    @Override
    public void handleMessage(WebSocketSession rawSession, WebSocketMessage<?> message) {
        var system = (ClientSystemConnection) rawSession.getAttributes().get(SYSTEM);
        var recorderUserId = (String) rawSession.getAttributes().get(RECORDER);
        if (system == null && recorderUserId == null) {
            return;
        }
        String userId = system != null ? system.getUserId() : recorderUserId;
        String text = message.getPayload().toString();
        if (system != null) {
            system.touch();
        }
        if (!ConnectionMarshaller.isSystem(text)) {
            var game = (ClientGameConnection) rawSession.getAttributes().get(GAME);
            if (game != null) {
                game.handleText(text);
            } else {
                // In flight while the worker left, or before it joined.
                logger.debug("Game packet without GAME_JOIN from {}: {}", userId, text.substring(0, Math.min(40, text.length())));
            }
            return;
        }
        String systemText = text.substring(ConnectionMarshaller.SYSTEM_PREFIX.length());
        SystemConnectionPacket packet;
        try {
            packet = ConnectionMarshaller.deMarshallPackage(systemText, SystemConnectionPacket.class);
        } catch (Throwable t) {
            logger.warn("message: {} from {}", text, userId, t);
            return;
        }
        switch (packet) {
            case GAME_JOIN:
                join(rawSession, userId, recorderUserId != null, systemText);
                break;
            case GAME_LEAVE:
                leave(rawSession, "left");
                break;
            default:
                if (system != null) {
                    system.handleText(systemText);
                }
        }
    }

    /**
     * Again after a reconnect of the socket, and after a warm restart, when the engine starts over:
     * every time the world goes out whole, as it did with every new game connection.
     */
    private void join(WebSocketSession rawSession, String userId, boolean recorder, String systemText) {
        String gameSessionUuid = null;
        try {
            gameSessionUuid = MAPPER.readValue(ConnectionMarshaller.deMarshallPayload(systemText), String.class);
            if (gameSessionUuid != null && gameSessionUuid.isEmpty()) {
                // The worker had none yet
                gameSessionUuid = null;
            }
        } catch (Throwable t) {
            logger.warn("GAME_JOIN without a readable game session uuid from {}: {}", userId, systemText);
        }
        leave(rawSession, "replaced by a new GAME_JOIN");
        var wsSession = (WebSocketSession) rawSession.getAttributes().get(GAME + ".session");
        rawSession.getAttributes().put(GAME, clientGameConnectionService.open(wsSession, userId, recorder, gameSessionUuid));
    }

    private void leave(WebSocketSession rawSession, String reason) {
        var game = (ClientGameConnection) rawSession.getAttributes().remove(GAME);
        clientGameConnectionService.close(game, reason);
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        WebSocketUtils.logTransportError(logger, session, exception);
    }

    @Override
    public void afterConnectionClosed(WebSocketSession rawSession, CloseStatus closeStatus) {
        leave(rawSession, "closed (" + closeStatus.getCode() + ")");
        clientSystemConnectionService.close((ClientSystemConnection) rawSession.getAttributes().get(SYSTEM));
    }
}
