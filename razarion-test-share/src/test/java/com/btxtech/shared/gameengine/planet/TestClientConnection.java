package com.btxtech.shared.gameengine.planet;

import com.btxtech.shared.gameengine.planet.connection.AbstractServerGameConnection;
import com.btxtech.shared.system.ConnectionMarshaller;
import com.btxtech.shared.gameengine.planet.connection.GameConnectionPacket;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * The browser worker's game connection, for a {@link DaggerSlaveEmulator} in a {@link testframework.LinkedGame}.
 * <p>
 * The slave gets what the server sends as text, through the client's own message handling
 * ({@link AbstractServerGameConnection#onMessageText}): the worker's catch-up to the server tick
 * when it fell more than five ticks behind, and the queueing of tick infos ahead of the worker
 * happen as in the browser. The emulator used to call {@code BaseItemService.onTickInfo} directly
 * and so skipped both.
 * <p>
 * JSON is Jackson's, as the server writes and reads it (ClientGameConnection.MAPPER); the browser
 * reads it with the TeaVM marshaller, which this does not cover. Only the packets that move units are
 * sent this way; bases, deletions, boxes and resources still go to the slave directly - they need
 * a GameEngineWorker, which the test world does not have.
 */
public class TestClientConnection extends AbstractServerGameConnection {
    static final ObjectMapper MAPPER = new ObjectMapper();

    public TestClientConnection(DaggerSlaveEmulator slave) {
        super(slave.getPlanetService(), slave.getBoxService(), slave.getResourceService(), slave.getBaseItemService(), null);
    }

    /** What the server's ClientGameConnection makes of a payload it received. */
    public static Object readPayload(String json, GameConnectionPacket packet) throws java.io.IOException {
        return MAPPER.readValue(json, packet.getTheClass());
    }

    /** What the server puts on the wire for this packet. */
    public static String marshall(GameConnectionPacket packet, Object param) {
        try {
            return ConnectionMarshaller.marshall(packet, MAPPER.writeValueAsString(param));
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    @Override
    public void setFastForwardMillis(long fastForwardMillis) {
        super.setFastForwardMillis(fastForwardMillis);
    }

    @Override
    protected void sendToServer(String text) {
        throw new UnsupportedOperationException("Commands go through TestGameLogicListener#setSlaveCommandSink");
    }

    @Override
    protected String toJson(Object param) {
        try {
            return MAPPER.writeValueAsString(param);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    @Override
    protected Object fromJson(String jsonString, GameConnectionPacket packet) {
        try {
            return MAPPER.readValue(jsonString, packet.getTheClass());
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    @Override
    public void init(String bearerToken) {
    }

    @Override
    public void close() {
    }
}
