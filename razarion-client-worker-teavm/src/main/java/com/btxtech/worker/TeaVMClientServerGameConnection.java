package com.btxtech.worker;

import com.btxtech.shared.gameengine.GameEngineWorker;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.BoxService;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.ResourceService;
import com.btxtech.shared.gameengine.planet.connection.AbstractServerGameConnection;
import com.btxtech.shared.gameengine.planet.connection.GameConnectionPacket;
import com.btxtech.shared.system.ConnectionMarshaller;
import com.btxtech.worker.jso.JsConsole;
import org.teavm.jso.JSBody;

import jakarta.inject.Inject;

/**
 * The worker's part of the page's one connection (CommonUrl#CONNECTION_WEB_SOCKET_ENDPOINT, held by
 * TeaVMClientServerSystemConnection on the page): the game packets come from the page and go to it,
 * as {razConn: 'msg' | 'join' | 'leave' | 'send', text} messages.
 * <p>
 * Until 2026-11-29 the worker held a web socket of its own, /gameconnection, which died apart from
 * the page's: the server then had a player playing who was offline for it, or one online who no
 * longer played. #init takes part in the game (GAME_JOIN, and the server sends the world), #close
 * stops taking part (GAME_LEAVE) - the connection itself stays with the page.
 */
public class TeaVMClientServerGameConnection extends AbstractServerGameConnection {
    /** The one taking part now: the page's game packets go to it, none to one closed before. */
    private static TeaVMClientServerGameConnection active;
    private final GameEngineWorker gameEngineWorker;
    /**
     * Until the world of this join: what comes before it is still for the engine that left - in
     * flight when it did - and has nothing to apply to.
     */
    private boolean synced;

    @Inject
    public TeaVMClientServerGameConnection(GameEngineWorker gameEngineWorker,
                                           PlanetService planetService,
                                           BoxService boxService,
                                           ResourceService resourceService,
                                           BaseItemService baseItemService) {
        super(planetService, boxService, resourceService, baseItemService, gameEngineWorker);
        this.gameEngineWorker = gameEngineWorker;
    }

    /** The page has the bearer token on its connection; the worker no longer needs it. */
    @Override
    public void init(String bearerToken) {
        if (active != null && active != this) {
            active.close();
        }
        active = this;
        synced = false;
        String uuid = gameEngineWorker.getGameSessionUuid();
        postToPage("join", uuid != null ? uuid : "");
    }

    /** From the worker's message handler: a game packet the page received. */
    public static void onRelayedText(String text) {
        if (active != null) {
            active.onRelayed(text);
        }
    }

    private void onRelayed(String text) {
        try {
            if (!synced) {
                if (ConnectionMarshaller.deMarshallPackage(text, GameConnectionPacket.class) != GameConnectionPacket.INITIAL_SLAVE_SYNC_INFO) {
                    return;
                }
                synced = true;
            }
            onMessageText(text);
        } catch (Throwable throwable) {
            JsConsole.error("TeaVMClientServerGameConnection.handleMessage() failed: " + throwable.getMessage());
        }
    }

    @Override
    protected void sendToServer(String text) {
        if (active == this) {
            postToPage("send", text);
        }
    }

    @Override
    protected String toJson(Object param) {
        return TeaVMWorkerMarshaller.toJson(param);
    }

    @Override
    protected Object fromJson(String jsonString, GameConnectionPacket packet) {
        return TeaVMWorkerMarshaller.fromJson(jsonString, packet.getTheClass());
    }

    @Override
    public void close() {
        if (active == this) {
            active = null;
            postToPage("leave", null);
        }
    }

    @JSBody(params = {"kind", "text"}, script = "self.postMessage({razConn: kind, text: text});")
    private static native void postToPage(String kind, String text);
}
