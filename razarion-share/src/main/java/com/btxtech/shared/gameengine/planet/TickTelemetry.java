package com.btxtech.shared.gameengine.planet;

import java.util.function.Consumer;
import java.util.logging.Logger;

/**
 * Where the tick diagnostics ({@link PlanetServiceTracker}, {@link com.btxtech.shared.gameengine.planet.pathing.PathingServiceTracker})
 * deliver their periodic line.
 * <p>
 * They used to log it as a warning, because a warning was the only thing the console-to-server
 * forwarding carried. That made a measurement look like a problem in every warning filter, and it
 * spent the forwarding budget (20 lines per 10 s) that errors need. The worker now installs a sink
 * that hands the line to the page, which posts it to the telemetry endpoint; it is not printed on
 * the console. Without a sink - tests, the server - the line goes to the log as
 * info.
 */
public final class TickTelemetry {
    private static final Logger LOGGER = Logger.getLogger(TickTelemetry.class.getName());
    private static Consumer<String> sink;

    private TickTelemetry() {
    }

    public static void setSink(Consumer<String> sink) {
        TickTelemetry.sink = sink;
    }

    public static void report(String line) {
        Consumer<String> current = sink;
        if (current == null) {
            LOGGER.info(line);
            return;
        }
        try {
            current.accept(line);
        } catch (Throwable t) {
            // A diagnostic must never take the tick down with it.
        }
    }
}
