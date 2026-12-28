package com.btxtech.client;

import com.btxtech.client.jso.JsConsole;
import com.btxtech.client.jso.JsJson;
import com.btxtech.client.jso.JsMessageEvent;
import com.btxtech.client.jso.JsObject;
import com.btxtech.client.jso.JsWindow;
import com.btxtech.client.jso.PlanetPath;
import com.btxtech.client.rest.JsonDeserializer;
import com.btxtech.client.system.TeaVMWebSocketWrapper;
import com.btxtech.shared.CommonUrl;
import com.btxtech.shared.system.ConnectionMarshaller;
import com.btxtech.shared.datatypes.ChatMessage;
import com.btxtech.shared.datatypes.LevelUpPacket;
import com.btxtech.shared.datatypes.LifecyclePacket;
import com.btxtech.shared.datatypes.UnlockedItemPacket;
import com.btxtech.shared.gameengine.datatypes.BoxContent;
import com.btxtech.shared.gameengine.datatypes.config.QuestConfig;
import com.btxtech.shared.gameengine.datatypes.packets.QuestProgressInfo;
import com.btxtech.shared.system.SystemConnectionPacket;
import com.btxtech.uiservice.cockpit.ChatCockpitService;
import com.btxtech.uiservice.control.AbstractServerSystemConnection;
import com.btxtech.uiservice.control.GameUiControl;
import com.btxtech.uiservice.inventory.InventoryUiService;
import com.btxtech.uiservice.system.boot.Boot;
import com.btxtech.uiservice.user.UserUiService;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSObject;

import jakarta.inject.Inject;
import jakarta.inject.Provider;
import jakarta.inject.Singleton;

/**
 * The one connection of the page (CommonUrl#CONNECTION_WEB_SOCKET_ENDPOINT). The system packets,
 * prefixed with ConnectionMarshaller#SYSTEM_PREFIX, are handled here; the game packets go to the
 * worker and come from it (TeaVMClientServerGameConnection there), handed through untouched.
 * <p>
 * Held by the page and not the worker: the page lives as long as the connection should - the
 * engine in the worker stops on HOLD and starts over on a warm restart, and the lifecycle packets
 * that say so come on this connection. Until 2026-11-29 each had its own, and they died apart.
 */
@Singleton
public class TeaVMClientServerSystemConnection extends AbstractServerSystemConnection {
    private final TeaVMLifecycleService lifecycleService;
    private final TeaVMWebSocketWrapper webSocketWrapper;
    private final Provider<TeaVMClientGameEngineControl> gameEngineControl;
    /**
     * The game session uuid of the worker's GAME_JOIN while it takes part, null while not. Kept
     * because the worker may join before the connection is up, and to join again after a reconnect.
     */
    private String gameJoinUuid;

    @Inject
    public TeaVMClientServerSystemConnection(TeaVMWebSocketWrapper webSocketWrapper,
                                             TeaVMLifecycleService lifecycleService,
                                             Boot boot,
                                             ChatCockpitService chatUiService,
                                             InventoryUiService inventoryUiService,
                                             UserUiService userUiService,
                                             GameUiControl gameUiControl,
                                             Provider<TeaVMClientGameEngineControl> gameEngineControl) {
        super(boot, chatUiService, inventoryUiService, userUiService, gameUiControl);
        this.webSocketWrapper = webSocketWrapper;
        this.lifecycleService = lifecycleService;
        this.gameEngineControl = gameEngineControl;
    }

    @Override
    public void init() {
        String wsUrl = JsWindow.getWebSocketProtocol() + "//" + JsWindow.getLocationHost()
                + PlanetPath.get()
                + CommonUrl.CONNECTION_WEB_SOCKET_ENDPOINT
                + JwtHelper.bearerTokenToUrl(JwtHelper.getBearerTokenFromLocalStorage());
        webSocketWrapper.enableHeartbeat(ConnectionMarshaller.SYSTEM_PREFIX + ConnectionMarshaller.marshall(SystemConnectionPacket.PING, "null"));
        webSocketWrapper.start(wsUrl,
                this::onOpen,
                this::handleMessage,
                lifecycleService::handleServerRestart,
                () -> lifecycleService.onConnectionLost("ClientServerConnection"));
    }

    /** Also after every reconnect: the server knows nothing of the socket before. */
    private void onOpen() {
        sendGameSessionUuid();
        if (gameJoinUuid != null) {
            // The world comes whole again, and the worker carries on with it in place
            // (GameEngineWorker#onInitialSlaveSyncItemInfo), as after a reconnect of its own socket.
            sendGameJoin();
        }
    }

    private void handleMessage(JsMessageEvent messageEvent) {
        try {
            JSObject data = messageEvent.getData();
            if (!isSystemData(data)) {
                gameEngineControl.get().relayToWorker(data);
                return;
            }
            handleMessage(messageEvent.getDataAsString().substring(ConnectionMarshaller.SYSTEM_PREFIX.length()));
        } catch (Throwable throwable) {
            JsConsole.error("ClientServerSystemConnection.handleMessage() failed: " + throwable.getMessage());
        }
    }

    /**
     * What the worker's TeaVMClientServerGameConnection posts: join (with the game session uuid),
     * leave, or send (a game packet).
     */
    public void onWorkerMessage(String kind, String text) {
        try {
            switch (kind) {
                case "join":
                    gameJoinUuid = text != null ? text : "";
                    sendGameJoin();
                    break;
                case "leave":
                    if (gameJoinUuid != null) {
                        gameJoinUuid = null;
                        sendToServer(ConnectionMarshaller.marshall(SystemConnectionPacket.GAME_LEAVE, "null"));
                    }
                    break;
                case "send":
                    if (text != null) {
                        // Game packets are the orders, and the questions the worker waits on
                        webSocketWrapper.sendOrder(text);
                    }
                    break;
                default:
                    JsConsole.warn("Unknown connection message from the worker: " + kind);
            }
        } catch (Throwable throwable) {
            JsConsole.error("onWorkerMessage(" + kind + ") failed: " + throwable.getMessage());
        }
    }

    private void sendGameJoin() {
        sendToServer(ConnectionMarshaller.marshall(SystemConnectionPacket.GAME_JOIN, toJson(gameJoinUuid)));
    }

    /** A system packet starts with ConnectionMarshaller#SYSTEM_PREFIX (!), a game packet never. */
    @JSBody(params = {"data"}, script = "return typeof data === 'string' && data.charCodeAt(0) === 33;")
    private static native boolean isSystemData(JSObject data);

    @Override
    protected void sendToServer(String text) {
        webSocketWrapper.send(ConnectionMarshaller.SYSTEM_PREFIX + text);
    }

    @Override
    protected String toJson(Object param) {
        // TODO: implement proper JSON serialization for TeaVM
        if (param instanceof String) {
            return "\"" + param + "\"";
        } else if (param instanceof Integer) {
            return param.toString();
        }
        return String.valueOf(param);
    }

    @Override
    protected Object fromJson(String jsonString, SystemConnectionPacket packet) {
        if (packet.getTheClass() == Void.class) {
            return null;
        }
        if (jsonString == null || jsonString.isEmpty() || "null".equals(jsonString)) {
            return null;
        }
        Class<?> type = packet.getTheClass();
        if (type == String.class) {
            if (jsonString.startsWith("\"") && jsonString.endsWith("\"")) {
                return jsonString.substring(1, jsonString.length() - 1);
            }
            return jsonString;
        }
        if (type == Integer.class) {
            return Integer.valueOf(jsonString);
        }
        JsObject obj = JsJson.parseObject(jsonString);
        if (type == QuestConfig.class) {
            return JsonDeserializer.deserializeQuestConfig(obj);
        }
        if (type == QuestProgressInfo.class) {
            return JsonDeserializer.deserializeQuestProgressInfo(obj);
        }
        if (type == LifecyclePacket.class) {
            return JsonDeserializer.deserializeLifecyclePacket(obj);
        }
        if (type == LevelUpPacket.class) {
            return JsonDeserializer.deserializeLevelUpPacket(obj);
        }
        if (type == BoxContent.class) {
            return JsonDeserializer.deserializeBoxContent(obj);
        }
        if (type == UnlockedItemPacket.class) {
            return JsonDeserializer.deserializeUnlockedItemPacket(obj);
        }
        if (type == ChatMessage.class) {
            return JsonDeserializer.deserializeChatMessage(obj);
        }
        if (type == com.btxtech.shared.datatypes.EmotePacket.class) {
            return JsonDeserializer.deserializeEmotePacket(obj);
        }
        JsConsole.warn("fromJson: unsupported packet type: " + packet.name());
        return null;
    }

    @Override
    public void close() {
        webSocketWrapper.close();
    }

    @Override
    protected void onLifecyclePacket(LifecyclePacket lifecyclePacket) {
        lifecycleService.onLifecyclePacket(lifecyclePacket);
    }
}
