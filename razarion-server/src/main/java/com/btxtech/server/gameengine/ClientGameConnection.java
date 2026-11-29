package com.btxtech.server.gameengine;

import com.btxtech.server.service.engine.ServerInventoryService;
import com.btxtech.server.user.UserService;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.server.rest.CallSign;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.UseInventoryItem;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.command.BaseCommand;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.CommandService;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.connection.GameConnectionPacket;
import com.btxtech.shared.system.ConnectionMarshaller;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Scope;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.util.Date;

@Component
@Scope("prototype")
public class ClientGameConnection {
    public static final ObjectMapper MAPPER = new ObjectMapper();
    private final Logger logger = LoggerFactory.getLogger(ClientGameConnection.class);
    private final BaseItemService baseItemService;
    private final PlanetService planetService;
    private final UserService userService;
    private final CommandService commandService;
    private final ClientGameConnectionService clientGameConnectionService;
    private final ServerInventoryService serverInventoryService;
    private WebSocketSession wsSession;
    private String userId;
    /** When this connection was opened - the only thing that says how long a client has been here. */
    private Date time;
    private Date lastMessageSent;
    private Date lastMessageReceived;
    /**
     * When the player last did something: a command, a base, a sale, an inventory item. The two
     * timestamps above move every second whatever the player does - the tick broadcast goes out and
     * the client asks for the tick count - so as "idle" they said 1 s for everybody.
     */
    private Date lastPlayerAction;
    /** Taken once at the handshake; see ClientSystemConnection, this is the same header. */
    private String userAgent;
    private String gameSessionUuid;
    /** The recorder's connection: it is sent the world like everybody, and what it sends is ignored. */
    private boolean readOnly;

    public ClientGameConnection(BaseItemService baseItemService,
                                PlanetService planetService,
                                UserService userService,
                                CommandService commandService,
                                ClientGameConnectionService clientGameConnectionService,
                                ServerInventoryService serverInventoryService) {
        this.baseItemService = baseItemService;
        this.planetService = planetService;
        this.userService = userService;
        this.commandService = commandService;
        this.clientGameConnectionService = clientGameConnectionService;
        this.serverInventoryService = serverInventoryService;
    }

    public void init(WebSocketSession wsSession, String userId, boolean readOnly) {
        this.wsSession = wsSession;
        this.userId = userId;
        this.readOnly = readOnly;
        time = new Date();
        userAgent = wsSession.getHandshakeHeaders().getFirst(HttpHeaders.USER_AGENT);
    }

    public Date getTime() {
        return time;
    }

    public String getUserAgent() {
        return userAgent;
    }

    public void handleMessage(WebSocketMessage<?> message) {
        handleText(message.getPayload().toString());
    }

    public void setGameSessionUuid(String gameSessionUuid) {
        this.gameSessionUuid = gameSessionUuid;
    }

    public void handleText(String text) {
        lastMessageReceived = new Date();
        try {
            GameConnectionPacket packet = ConnectionMarshaller.deMarshallPackage(text, GameConnectionPacket.class);
            String payload = ConnectionMarshaller.deMarshallPayload(text);
            Object param = MAPPER.readValue(payload, packet.getTheClass());
            onPackageReceived(packet, param);
        } catch (Throwable t) {
            logger.warn("message: {} session: {}", text, wsSession, t);
        }
    }

    public void sendToClient(String text) throws IOException {
        lastMessageSent = new Date();
        wsSession.sendMessage(new TextMessage(text));
    }

    public void sendInitialSlaveSyncInfo(String userId) {
        try {
            sendToClient(GameConnectionPacket.INITIAL_SLAVE_SYNC_INFO, planetService.generateSlaveSyncItemInfo(userId));
        } catch (Throwable throwable) {
            logger.warn("throwable", throwable);
        }
    }

    private void onPackageReceived(GameConnectionPacket packet, Object param) {
        if (readOnly && packet != GameConnectionPacket.TICK_COUNT_REQUEST) {
            logger.warn("Read-only connection of {} sent {}, ignored", userId, packet);
            return;
        }
        if (packet != GameConnectionPacket.TICK_COUNT_REQUEST && packet != GameConnectionPacket.SET_GAME_SESSION_UUID) {
            lastPlayerAction = new Date();
        }
        switch (packet) {
            case CREATE_BASE:
                UserContext userContext = userService.getUserContextTransactional(userId);
                baseItemService.createHumanBaseWithBaseItem(
                        userContext.getLevelId(),
                        userContext.getUnlockedItemLimit(),
                        userContext.getUserId(),
                        // Without a name of his own a player goes by his call sign, as in the chat and
                        // the ticker - other players see it over his units instead of nothing.
                        userContext.getName() != null && !userContext.getName().isBlank()
                                ? userContext.getName() : CallSign.of(userContext.getUserId()),
                        (DecimalPosition) param);
                break;
            case FACTORY_COMMAND:
            case FACTORY_CANCEL_QUEUE_COMMAND:
            case UNLOAD_CONTAINER_COMMAND:
            case ATTACK_COMMAND:
            case BUILDER_COMMAND:
            case BUILDER_FINALIZE_COMMAND:
            case HARVESTER_COMMAND:
            case LOAD_CONTAINER_COMMAND:
            case MOVE_COMMAND:
            case PICK_BOX_COMMAND:
                // Executed on the MASTER and nowhere else. The result reaches the other players
                // through TickInfo like every other change to the world.
                //
                // It used to be broadcast to them as well, so their clients could run the command
                // locally and predict the outcome. That half was removed from the client in
                // 4adfe4d75 ("removal of local command forwarding in SLAVE mode") and the server
                // kept sending: AbstractServerGameConnection has no case for these packets, so
                // every recipient threw IllegalArgumentException on arrival.
                //
                // Seven days of PROD: 330 "Unknown Packet" errors reaching the tracking, in 18 %
                // of all sessions, and concentrated exactly where it hurts — 59 % of the sessions
                // that got as far as issuing a command saw one, against 6 % of those that never
                // placed a base. Nobody is listening; this stops shouting.
                commandService.executeCommand((BaseCommand) param);
                break;
            case SELL_ITEMS:
                baseItemService.sellItems(((IdsDto) param).getIds(), getPlayerBase());
                break;
            case SURRENDER_BASE:
                baseItemService.surrenderHumanBase(userId);
                break;
            case USE_INVENTORY_ITEM:
                serverInventoryService.useInventoryItem((UseInventoryItem) param, userId);
                break;
            case SET_GAME_SESSION_UUID:
                gameSessionUuid = (String) param;
                break;
            case TICK_COUNT_REQUEST:
                sendTickSync();
                break;
            default:
                throw new IllegalArgumentException("Unknown Packet: " + packet);
        }
    }

    private void sendToClient(GameConnectionPacket packet, Object object) {
        try {
            lastMessageSent = new Date();
            String text = ConnectionMarshaller.marshall(packet, MAPPER.writeValueAsString(object));
            wsSession.sendMessage(new TextMessage(text));
        } catch (Throwable throwable) {
            logger.warn(throwable.getMessage(), throwable);
        }
    }

    public String getUserId() {
        return userId;
    }

    public boolean isReadOnly() {
        return readOnly;
    }

    private PlayerBase getPlayerBase() {
        return baseItemService.getPlayerBase4UserId(userId);
    }

    private void sendTickSync() {
        try {
            sendToClient(ConnectionMarshaller.marshall(GameConnectionPacket.TICK_COUNT_RESPONSE, MAPPER.writeValueAsString((double) planetService.getTickCount())));
        } catch (Throwable throwable) {
            logger.warn(throwable.getMessage(), throwable);
        }
    }

    public Date getLastMessageSent() {
        return lastMessageSent;
    }

    public Date getLastPlayerAction() {
        return lastPlayerAction;
    }

    public Date getLastMessageReceived() {
        return lastMessageReceived;
    }

    @Override
    public String toString() {
        return "ClientGameConnection{userId='" + userId + "', gameSessionUuid='" + gameSessionUuid + "'" + (readOnly ? ", read-only" : "") + "}";
    }
}
