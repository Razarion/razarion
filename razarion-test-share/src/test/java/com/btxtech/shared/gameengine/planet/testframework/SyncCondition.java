package com.btxtech.shared.gameengine.planet.testframework;

import java.util.List;

/**
 * The browsers a sync scenario is played in, see {@link LinkedGame}.
 *
 * @param name for the report line
 */
public record SyncCondition(String name, NetworkProfile network, WorkerTickProfile worker) {
    public static final long SEED = 4711;

    /**
     * <ul>
     * <li>desktop: every worker tick, 0 ms network</li>
     * <li>mobile network: every worker tick, 40 ms + up to 120 ms jitter each way</li>
     * <li>phone under load: a quarter of the worker ticks lost, now and then 800 ms, mobile network</li>
     * </ul>
     */
    public static List<SyncCondition> all() {
        return List.of(
                new SyncCondition("desktop", NetworkProfile.instant(), WorkerTickProfile.regular()),
                new SyncCondition("mobile network", NetworkProfile.mobile(SEED), WorkerTickProfile.regular()),
                new SyncCondition("phone under load", NetworkProfile.mobile(SEED), WorkerTickProfile.phoneUnderLoad(SEED)));
    }

    public LinkedGame apply(LinkedGame game) {
        return game.network(network, network).worker(worker);
    }
}
