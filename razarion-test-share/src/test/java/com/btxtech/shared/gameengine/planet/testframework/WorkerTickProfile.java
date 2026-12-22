package com.btxtech.shared.gameengine.planet.testframework;

import java.util.Random;

/**
 * Which of its 100 ms timer slots the browser's game worker actually runs, in a {@link LinkedGame}.
 * <p>
 * The worker's tick is a timer, not a loop that catches up: a slot the browser could not serve is
 * gone, the worker's tick count falls behind the server's, and from five ticks behind the next tick
 * info makes it jump (AbstractServerGameConnection#catchUpWithServerTick).
 */
public abstract class WorkerTickProfile {

    /** Whether the worker runs the tick of this slot. Slots are counted from 0, one per 100 ms. */
    abstract boolean runs(long slot);

    /** Every slot: a desktop. */
    public static WorkerTickProfile regular() {
        return new WorkerTickProfile() {
            @Override
            boolean runs(long slot) {
                return true;
            }

            @Override
            public String toString() {
                return "regular";
            }
        };
    }

    /** Every n-th slot is lost. */
    public static WorkerTickProfile dropEvery(int n) {
        return new WorkerTickProfile() {
            @Override
            boolean runs(long slot) {
                return slot % n != n - 1;
            }

            @Override
            public String toString() {
                return "drop every " + n;
            }
        };
    }

    /**
     * A phone in a fight, as PROD measured it (25.11.2026, PlanetServiceTracker and RenderTelemetry):
     * 66-73 ticks in 10 s instead of 100, and now and then a stall of some 800 ms. Here a quarter of
     * the slots is lost at random, and one slot in a hundred starts a stall of eight - about 69
     * ticks in 10 s.
     */
    public static WorkerTickProfile phoneUnderLoad(long seed) {
        return new WorkerTickProfile() {
            private final Random random = new Random(seed);
            private long stallUntil = -1;
            private long decidedSlot = -1;
            private boolean decided;

            @Override
            boolean runs(long slot) {
                if (slot == decidedSlot) {
                    return decided;
                }
                decidedSlot = slot;
                if (slot <= stallUntil) {
                    decided = false;
                } else if (random.nextDouble() < 0.01) {
                    stallUntil = slot + 7;
                    decided = false;
                } else {
                    decided = random.nextDouble() >= 0.25;
                }
                return decided;
            }

            @Override
            public String toString() {
                return "phone under load";
            }
        };
    }
}
