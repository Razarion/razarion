package com.btxtech.shared.gameengine.planet;

/**
 * Keeps the worker's tick count just behind the server's, so a tick info arrives before the worker
 * needs it - a jitter buffer.
 * <p>
 * The tick info of tick N is the server's state after tick N. Arriving while the worker is at tick N
 * or before, it is taken over exactly (at once, or queued until tick N + 1). Arriving later, the
 * worker has driven past it, and {@link StaleTickInfoPredictor} has to bring it up to the worker's
 * tick - along the way points, without the other units. In a group that is not what the server did,
 * the units go apart until the next sync and then jump: a worker half a tick ahead of the server on a
 * mobile network (40-160 ms) saw corrections of 7-15 m in groups, one a tick behind none (LinkedGame,
 * 2026-12-22).
 * <p>
 * The margin of a tick info is its tick minus the worker's at arrival. A late one (margin below 0)
 * makes the worker skip that many of its next runs - it stands for 100 ms each and falls back behind
 * the server. A worker further behind than needed (the smallest margin of a window of at least
 * {@link #MIN_WINDOW_SAMPLES} tick infos at least {@link #EXTRA_TICK_MARGIN}) runs one tick twice, so the delay does not grow when the network gets
 * faster. Costs the player the margin - 0-100 ms more before an order shows - on a slow network.
 * <p>
 * A server that sends nothing (no change on the planet) gives no margin, and the worker keeps its
 * pace. A worker far behind (the tab stood still) is not paced here: the connection jumps it to
 * the server's tick.
 */
public class SlaveTickPacer {
    /**
     * Runs a late tick info makes the worker skip at most: more would freeze the picture; one far
     * late is a stall of the page, not a too early worker, and the next late one skips again.
     */
    static final int MAX_HOLD = 3;
    /** Worker runs in which the margins are collected before the worker may speed up. */
    static final int WINDOW_RUNS = 20;
    /**
     * Margins the window needs before the worker may speed up. A unit driving straight is synced every
     * 2 s: a window of 2 s holds one, which says nothing about the jitter, and one early info
     * took a tick the next late one had to give back (LinkedGame 2026-12-22).
     */
    static final int MIN_WINDOW_SAMPLES = 5;
    /** A window that collected too few margins in this many runs starts again. */
    static final int MAX_WINDOW_RUNS = 300;
    /** A worker whose tick infos all came at least this many ticks ahead runs one extra tick. */
    static final long EXTRA_TICK_MARGIN = 2;
    private int holdRuns;
    private long windowMinMargin = Long.MAX_VALUE;
    private int windowRuns;
    private int windowSamples;

    /**
     * @param serverTick the tick of a tick info that just arrived
     * @param workerTick the worker's tick count at its arrival
     */
    public void onTickInfo(long serverTick, long workerTick) {
        long margin = serverTick - workerTick;
        if (margin < 0) {
            holdRuns = (int) Math.min(Math.max(holdRuns, -margin), MAX_HOLD);
        }
        windowMinMargin = Math.min(windowMinMargin, margin);
        windowSamples++;
    }

    /**
     * @return how many ticks the worker runs now, 0 to 2
     */
    public int ticksForThisRun() {
        if (holdRuns > 0) {
            holdRuns--;
            restartWindow();
            return 0;
        }
        windowRuns++;
        if (windowRuns < WINDOW_RUNS || windowSamples < MIN_WINDOW_SAMPLES) {
            if (windowRuns >= MAX_WINDOW_RUNS) {
                restartWindow();
            }
            return 1;
        }
        boolean extra = windowMinMargin >= EXTRA_TICK_MARGIN;
        restartWindow();
        return extra ? 2 : 1;
    }

    /**
     * After the server's picture of the world: its tick count is the server's of a moment ago, and
     * where the worker's timer stands in the tick is chance. Starting two ticks behind, the first tick
     * infos of a drive are on time (with one, a drive of 25 units right after the start still jumped
     * 3 m once on a mobile network, LinkedGame); on a fast network the windows take the ticks back.
     */
    public void startBehind() {
        reset();
        holdRuns = 2;
    }

    /** After a jump of the tick count (start, catch-up): what was measured before says nothing now. */
    public void reset() {
        holdRuns = 0;
        restartWindow();
    }

    private void restartWindow() {
        windowRuns = 0;
        windowMinMargin = Long.MAX_VALUE;
        windowSamples = 0;
    }
}
