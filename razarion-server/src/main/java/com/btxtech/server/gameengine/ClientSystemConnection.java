package com.btxtech.server.gameengine;

import com.btxtech.server.service.tracking.UserActivityService;
import com.btxtech.server.user.UserService;
import com.btxtech.shared.system.ConnectionMarshaller;
import com.btxtech.shared.system.SystemConnectionPacket;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Scope;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.util.Date;

@Component
@Scope("prototype")
public class ClientSystemConnection {
    /** Close code for a connection the server gave up on as silent; the client reconnects. */
    public static final int CLOSE_SILENT = 4001;
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private final Logger logger = LoggerFactory.getLogger(ClientSystemConnection.class);
    private final UserService userService;
    private final UserActivityService userActivityService;
    private Date time;
    private String gameSessionUuid;
    private WebSocketSession wsSession;
    private String userId;
    private Date lastMessageSent;
    private Date lastMessageReceived;
    /**
     * Taken once at the handshake rather than read from the session later: a closing connection is
     * exactly when this is most worth having, and by then the session may no longer say.
     */
    private String userAgent;
    /**
     * On the one connection (CommonUrl#CONNECTION_WEB_SOCKET_ENDPOINT), which the game packets share:
     * what goes out carries the ConnectionMarshaller#SYSTEM_PREFIX.
     */
    private boolean shared;

    public ClientSystemConnection(UserService userService,
                                  UserActivityService userActivityService) {
        this.userService = userService;
        this.userActivityService = userActivityService;
    }

    public void init(WebSocketSession wsSession, String userId, boolean shared) {
        this.wsSession = wsSession;
        this.shared = shared;
        time = new Date();
        this.userId = userId;
        userAgent = wsSession.getHandshakeHeaders().getFirst(HttpHeaders.USER_AGENT);
    }

    public void handleMessage(WebSocketMessage<?> message) {
        handleText(message.getPayload().toString());
    }

    /** Anything that came on the socket is a sign of life - on the shared one also the game's packets. */
    public void touch() {
        lastMessageReceived = new Date();
    }

    /** A system packet, on the shared connection already without its ConnectionMarshaller#SYSTEM_PREFIX. */
    public void handleText(String text) {
        try {
            lastMessageReceived = new Date();
            SystemConnectionPacket packet = ConnectionMarshaller.deMarshallPackage(text, SystemConnectionPacket.class);
            String payload = ConnectionMarshaller.deMarshallPayload(text);
            Object param = MAPPER.readValue(payload, packet.getTheClass());
            onPackageReceived(packet, param);
        } catch (Throwable t) {
            logger.warn("message: {} session: {}", text, wsSession, t);
        }
    }

    private void onPackageReceived(SystemConnectionPacket packet, Object param) {
        switch (packet) {
            case SET_GAME_SESSION_UUID:
                String newGameSessionUuid = (String) param;
                // A warm restart sends a fresh uuid on the same connection, which is a new session
                // and deserves its own row. The same uuid twice is not.
                if (newGameSessionUuid != null && !newGameSessionUuid.equals(gameSessionUuid)) {
                    userActivityService.onGameSessionStarted(userId, newGameSessionUuid);
                }
                gameSessionUuid = newGameSessionUuid;
                break;
            case PING:
                try {
                    sendToClient(ConnectionMarshaller.marshall(SystemConnectionPacket.PONG, null));
                } catch (IOException e) {
                    // The socket is going; its close event does the rest.
                    logger.debug("PONG not sent to {}: {}", userId, e.getMessage());
                }
                break;
            default:
                throw new IllegalArgumentException("ClientSystemConnection Unknown Packet: " + packet);
        }
    }

    /**
     * Synchronized: a web socket session takes one send at a time, and this one is written from the
     * game engine (quests, xp), the request threads (chat, emotes) and the socket's own thread (PONG).
     */
    public synchronized void sendToClient(String text) throws IOException {
        lastMessageSent = new Date();
        wsSession.sendMessage(new TextMessage(shared ? ConnectionMarshaller.SYSTEM_PREFIX + text : text));
    }

    public Date getTime() {
        return time;
    }

    public int getDuration() {
        return (int) (System.currentTimeMillis() - time.getTime());
    }

    public String getUserId() {
        return userId;
    }

    public Date getLastMessageSent() {
        return lastMessageSent;
    }

    public Date getLastMessageReceived() {
        return lastMessageReceived;
    }

    /** Since the client last said anything - its heartbeat pings every 20 s - or since it connected. */
    public long millisSilent(long now) {
        Date last = lastMessageReceived != null ? lastMessageReceived : time;
        return now - last.getTime();
    }

    /**
     * The client gets a close frame, should it still be there: code 4001, which it answers with a
     * reconnect (TeaVMWebSocketWrapper).
     */
    public void closeSilent() {
        try {
            wsSession.close(new CloseStatus(CLOSE_SILENT, "silent"));
        } catch (Throwable t) {
            logger.debug("Closing silent connection of {}: {}", userId, t.getMessage());
        }
    }

    /** On the one connection of a page (/connection), not a socket of its own (/systemconnection). */
    public boolean isShared() {
        return shared;
    }

    public String getUserAgent() {
        return userAgent;
    }

    @Override
    public String toString() {
        return "ClientSystemConnection{" +
                "time=" + time +
                ", gameSessionUuid='" + gameSessionUuid + '\'' +
                ", userId='" + userId + '\'' +
                '}';
    }
}
