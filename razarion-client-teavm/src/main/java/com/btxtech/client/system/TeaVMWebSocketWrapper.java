package com.btxtech.client.system;

import com.btxtech.shared.system.SimpleExecutorService;
import com.btxtech.shared.system.SimpleScheduledFuture;
import com.btxtech.client.jso.JsCloseEvent;
import com.btxtech.client.jso.JsConsole;
import com.btxtech.client.jso.JsMessageEvent;
import com.btxtech.client.jso.JsWebSocket;

import jakarta.inject.Inject;
import java.util.function.Consumer;

public class TeaVMWebSocketWrapper {
    private static final int CLOSE_ABNORMAL = 1006;
    /** ClientSystemConnection#CLOSE_SILENT */
    private static final int CLOSE_SILENT = 4001;
    private static final int MAX_RETRIES = 5;
    private static final int MAX_ESTABLISH_CONNECTION_TIMEOUT = 5000;
    /** How often the heartbeat pings, and how long a ping may go without anything arriving. */
    private static final int HEARTBEAT_INTERVAL = 20000;
    /**
     * A heartbeat run this late was not the network's doing: a backgrounded tab throttles timers to
     * once a minute, a frozen page or a sleeping phone stops them. Silence across such a gap is the
     * page's own, so the run only pings again instead of judging the socket.
     */
    private static final int HEARTBEAT_MAX_GAP = 2 * HEARTBEAT_INTERVAL;

    private final SimpleExecutorService simpleExecutorService;
    private int retries;
    private String url;
    private Runnable openCallback;
    private Consumer<JsMessageEvent> messageEventCallback;
    private Runnable serverRestartCallback;
    private Runnable connectionLostCallback;
    private InnerWebSocket innerWebSocket;
    private String heartbeatPing;
    private SimpleScheduledFuture heartbeatTimer;
    private long lastHeartbeatRun;
    /**
     * When the open connection was lost, 0 while it is up - for the [Reconnect] lines, which the
     * worker wrote for its game connection until the page took over the one connection.
     */
    private long lostAt;

    @Inject
    public TeaVMWebSocketWrapper(SimpleExecutorService simpleExecutorService) {
        this.simpleExecutorService = simpleExecutorService;
    }

    /**
     * Pings the server every {@link #HEARTBEAT_INTERVAL} and reconnects when a ping goes a whole
     * interval without anything coming back. Call before {@link #start}.
     * <p>
     * A socket nobody talks on can die without either side being told. On PROD on 2026-11-29 the
     * server saw the system connection of a phone in Instagram's browser end at 08:39 (EOF, no close
     * frame) while the browser went on holding it for open - no close event, no reconnect - for 37
     * minutes, until a network drop at 09:16 made it notice. Meanwhile the game connection on the
     * same phone, busy both ways, ran fine: the player reached level 15 and saw neither the level-up
     * nor his next quest, and to everybody else he was offline. The client sends on this socket only
     * when it opens, so nothing ever found out. The pings keep it busy, too, which is what keeps a
     * mobile network's NAT from forgetting it in the first place.
     */
    public void enableHeartbeat(String pingText) {
        this.heartbeatPing = pingText;
    }

    public void start(String url, Runnable openCallback, Consumer<JsMessageEvent> messageEventCallback,
                      Runnable serverRestartCallback, Runnable connectionLostCallback) {
        this.url = url;
        this.openCallback = openCallback;
        this.messageEventCallback = messageEventCallback;
        this.serverRestartCallback = serverRestartCallback;
        this.connectionLostCallback = connectionLostCallback;
        createNewSocket();
        if (heartbeatPing != null && heartbeatTimer == null) {
            lastHeartbeatRun = System.currentTimeMillis();
            heartbeatTimer = simpleExecutorService.scheduleAtFixedRate(HEARTBEAT_INTERVAL, true, this::heartbeat,
                    SimpleExecutorService.Type.CONNECTION_HEARTBEAT);
        }
    }

    public void send(String text) {
        if (innerWebSocket != null) {
            innerWebSocket.send(text);
        }
    }

    public void close() {
        if (heartbeatTimer != null) {
            heartbeatTimer.cancel();
            heartbeatTimer = null;
        }
        if (innerWebSocket != null) {
            innerWebSocket.close();
            innerWebSocket = null;
        }
    }

    private void createNewSocket() {
        retries++;
        if (retries > MAX_RETRIES) {
            connectionLostCallback.run();
            return;
        }
        innerWebSocket = new InnerWebSocket();
        innerWebSocket.open();
    }

    private void markLost(String why) {
        if (lostAt == 0) {
            lostAt = System.currentTimeMillis();
            JsConsole.warn("[Reconnect] connection lost, " + why + ", reconnecting");
        }
    }

    private void heartbeat() {
        try {
            long now = System.currentTimeMillis();
            long gap = now - lastHeartbeatRun;
            lastHeartbeatRun = now;
            InnerWebSocket current = innerWebSocket;
            if (current == null || !current.isOpen()) {
                // Connecting or reconnecting: the establish timeout watches that.
                return;
            }
            if (gap <= HEARTBEAT_MAX_GAP && current.pingUnanswered()) {
                // console.warn reaches the server log (app.component.ts), so this can be counted.
                // The url without its query: that holds the bearer token.
                String endpoint = url.contains("?") ? url.substring(0, url.indexOf('?')) : url;
                JsConsole.warn("[Heartbeat] " + endpoint + " silent for " + (now - current.pingSentAt)
                        + " ms, reconnecting");
                current.abandon();
                markLost("heartbeat");
                createNewSocket();
                return;
            }
            current.ping(now);
        } catch (Throwable t) {
            JsConsole.warn("TeaVMWebSocketWrapper.heartbeat(): " + t.getMessage());
        }
    }

    private class InnerWebSocket {
        private JsWebSocket webSocket;
        private boolean open;
        private boolean timedOut;
        private SimpleScheduledFuture establishConnectionTimer;
        private long pingSentAt;
        private long lastReceivedAt;

        boolean isOpen() {
            return open && webSocket != null;
        }

        /** A ping went out and nothing at all has arrived since. */
        boolean pingUnanswered() {
            return pingSentAt > 0 && lastReceivedAt < pingSentAt;
        }

        void ping(long now) {
            pingSentAt = now;
            send(heartbeatPing);
        }

        /**
         * Lets go of a socket the browser still thinks is open. Its close event, should it ever
         * come, is ignored like the one of a timed-out attempt - a new socket is already on its way.
         */
        void abandon() {
            timedOut = true;
            open = false;
            try {
                if (webSocket != null) {
                    webSocket.close();
                }
            } catch (Throwable t) {
                JsConsole.warn("Error closing silent WebSocket: " + t.getMessage());
            }
            webSocket = null;
        }

        void open() {
            establishConnectionTimer = simpleExecutorService.schedule(MAX_ESTABLISH_CONNECTION_TIMEOUT, () -> {
                JsConsole.error("TeaVMWebSocketWrapper: WebSocket establish connection timeout");
                establishConnectionTimer = null;
                if (open) {
                    return;
                }
                timedOut = true;
                open = false;
                try {
                    if (webSocket != null) {
                        webSocket.close();
                    }
                } catch (Throwable t) {
                    JsConsole.warn("Error closing timed out WebSocket: " + t.getMessage());
                }
                webSocket = null;
                createNewSocket();
            }, SimpleExecutorService.Type.ESTABLISH_CONNECTION);

            webSocket = JsWebSocket.create(url);

            webSocket.setOnError(evt -> {
                if (!open) {
                    return;
                }
                JsConsole.error("TeaVMWebSocketWrapper: WebSocket OnError");
            });

            webSocket.setOnClose(evt -> {
                try {
                    JsCloseEvent closeEvent = (JsCloseEvent) evt;
                    if (timedOut || !open || webSocket == null) {
                        return;
                    }
                    open = false;
                    webSocket = null;
                    if (closeEvent.getCode() == 1001) {
                        serverRestartCallback.run();
                    } else if (closeEvent.getCode() == CLOSE_ABNORMAL) {
                        // Closed without a close frame: leaving the page, network gone, phone asleep. We
                        // reconnect right away, so this is not an error - and console.error is forwarded
                        // into the server log (app.component.ts), where it would bury the real problems.
                        // Giving up after MAX_RETRIES still reports through connectionLostCallback.
                        JsConsole.info("TeaVMWebSocketWrapper: WebSocket closed abnormally (1006), reconnecting");
                        markLost("code 1006");
                        createNewSocket();
                    } else if (closeEvent.getCode() == CLOSE_SILENT) {
                        // The server gave up on us as silent - a page back from the background, whose
                        // pings had stopped. Nothing wrong with the connection itself.
                        JsConsole.info("TeaVMWebSocketWrapper: closed by the server as silent, reconnecting");
                        markLost("code " + CLOSE_SILENT);
                        createNewSocket();
                    } else {
                        JsConsole.error("TeaVMWebSocketWrapper: WebSocket Close. Code: " + closeEvent.getCode()
                                + " Reason: " + closeEvent.getReason()
                                + " WasClean: " + closeEvent.isWasClean());
                        markLost("code " + closeEvent.getCode());
                        createNewSocket();
                    }
                } catch (Throwable t) {
                    JsConsole.warn("Error handling close event: " + t.getMessage());
                }
            });

            webSocket.setOnMessage(evt -> {
                if (timedOut) {
                    // An abandoned socket that was not dead after all: its replacement is the one now.
                    return;
                }
                lastReceivedAt = System.currentTimeMillis();
                JsMessageEvent messageEvent = (JsMessageEvent) evt;
                messageEventCallback.accept(messageEvent);
            });

            webSocket.setOnOpen(evt -> {
                if (establishConnectionTimer != null) {
                    establishConnectionTimer.cancel();
                    establishConnectionTimer = null;
                }
                if (timedOut) {
                    return;
                }
                retries = 0;
                open = true;
                if (lostAt > 0) {
                    JsConsole.warn("[Reconnect] connection back after " + (System.currentTimeMillis() - lostAt) + " ms");
                    lostAt = 0;
                }
                openCallback.run();
            });
        }

        void send(String text) {
            if (webSocket != null && open) {
                webSocket.send(text);
            }
        }

        void close() {
            try {
                if (webSocket == null) {
                    return;
                }
                if (!open) {
                    webSocket = null;
                    return;
                }
                open = false;
                webSocket.close();
                webSocket = null;
            } catch (Throwable t) {
                JsConsole.warn("TeaVMWebSocketWrapper.close(): " + t.getMessage());
            }
        }
    }
}
