package com.btxtech.shared.gameengine.planet.testframework;

import java.util.Random;

/**
 * One direction of the browser's WebSocket in a {@link LinkedGame}: how long a message takes.
 * In order, like a WebSocket: a message never overtakes the one before it, it waits behind it.
 */
public class NetworkProfile {
    private final long baseMillis;
    private final long jitterMillis;
    private final Random random;
    private long lastArrival;

    private NetworkProfile(long baseMillis, long jitterMillis, long seed) {
        this.baseMillis = baseMillis;
        this.jitterMillis = jitterMillis;
        this.random = new Random(seed);
    }

    /** Arrives at once - what the emulator did before. */
    public static NetworkProfile instant() {
        return new NetworkProfile(0, 0, 0);
    }

    /** A fixed delay, no jitter. */
    public static NetworkProfile fixed(long millis) {
        return new NetworkProfile(millis, 0, 0);
    }

    /**
     * A phone on mobile data: 40 ms one way plus up to 120 ms jitter. The connection's own
     * keep-alive measured 50-200 ms round trips on PROD phones (orders noticed after ~4 s since
     * 04b04751e); this is the middle of that, not the worst.
     */
    public static NetworkProfile mobile(long seed) {
        return new NetworkProfile(40, 120, seed);
    }

    long arrival(long sentAt) {
        long arrival = sentAt + baseMillis + (jitterMillis > 0 ? (long) (random.nextDouble() * jitterMillis) : 0);
        arrival = Math.max(arrival, lastArrival);
        lastArrival = arrival;
        return arrival;
    }

    @Override
    public String toString() {
        return baseMillis + "+" + jitterMillis + " ms";
    }
}
