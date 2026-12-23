package com.btxtech.shared.gameengine.planet.testframework;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.planet.PlanetService;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * What the player sees of a unit in a {@link LinkedGame}: its position in the worker, tick after
 * worker tick.
 * <p>
 * A unit can drive {@code maxSpeed x TICK_FACTOR} in one worker tick. What it covers beyond that
 * between two worker ticks did not come from driving: a server correction set it there - the
 * [SyncSnap] of PROD, but counted from 0.05 m on and for every unit, not only from 3 m on and at
 * most once in five seconds. A unit the server drives while it stands in the worker is the other
 * half of the stop-and-go ("stands").
 */
public class SyncReport {
    /** Below this a correction is rounding, not something to see. */
    static final double MIN_JUMP = 0.05;
    /** Tick infos up to this many ticks late still explain a server step the worker shows. */
    private static final int RECENT_MASTER_STEPS = 10;
    private final Map<Integer, Track> tracks = new HashMap<>();
    private final List<Double> jumps = new ArrayList<>();
    private final List<Double> gaps = new ArrayList<>();
    private int workerTicks;
    private int slots;
    private int standingWhileServerDrives;
    private int catchUps;
    private int worstJumpId = -1;
    private long worstJumpAt = -1;
    private long now;

    void setNow(long now) {
        this.now = now;
    }

    private final List<Double> serverJumps = new ArrayList<>();
    /** Way shown at once because the worker skipped ticks, see onSlaveTick. */
    private final List<Double> catchUpSteps = new ArrayList<>();

    private static class Track {
        DecimalPosition last;
        DecimalPosition lastMaster;
        double masterSpeed;
        /** The server's last steps, newest first: a worker step may show any of them, as tick infos are late. */
        final java.util.ArrayDeque<Double> masterSteps = new java.util.ArrayDeque<>();

        double recentMasterStep() {
            return masterSteps.stream().mapToDouble(Double::doubleValue).max().orElse(0);
        }
    }

    void onSlot(boolean ran) {
        slots++;
        if (ran) {
            workerTicks++;
        }
    }

    void onCatchUp() {
        catchUps++;
    }

    /** The unit is in a transporter on the server: where it leaves it is no step from where it boarded. */
    void onMasterContained(int id) {
        Track track = tracks.get(id);
        if (track != null) {
            track.lastMaster = null;
            // masterSteps stay: the worker may still show the last steps before boarding
        }
    }

    /** As {@link #onMasterContained}, in the worker. */
    void onSlaveContained(int id) {
        Track track = tracks.get(id);
        if (track != null) {
            track.last = null;
        }
    }

    /**
     * After each server tick.
     *
     * @param slavePosition the worker's, if the worker is at the same tick count, else null
     */
    void onMasterTick(int id, DecimalPosition masterPosition, double maxSpeed, double masterSpeed, DecimalPosition slavePosition) {
        Track track = tracks.computeIfAbsent(id, k -> new Track());
        if (track.lastMaster != null) {
            double masterStep = track.lastMaster.getDistance(masterPosition);
            double canDrive = canDrive(maxSpeed);
            if (masterStep - canDrive >= MIN_JUMP) {
                serverJumps.add(masterStep - canDrive);
            }
            track.masterSteps.addFirst(masterStep);
            while (track.masterSteps.size() > RECENT_MASTER_STEPS) {
                track.masterSteps.removeLast();
            }
        }
        track.lastMaster = masterPosition;
        track.masterSpeed = masterSpeed;
        if (slavePosition != null) {
            gaps.add(masterPosition.getDistance(slavePosition));
        }
    }

    /**
     * After each worker tick.
     *
     * @param ticksAdvanced how far the worker's tick count went since the last call: more than one
     *                      when it caught up with the server
     */
    void onSlaveTick(int id, DecimalPosition slavePosition, double maxSpeed, long ticksAdvanced) {
        Track track = tracks.computeIfAbsent(id, k -> new Track());
        if (track.last != null) {
            double step = track.last.getDistance(slavePosition);
            // What the server did itself (pushed out of a building, ORCA) is not a correction of the worker
            double allowed = Math.max(canDrive(maxSpeed), track.recentMasterStep());
            // A worker that skipped ticks shows their way at once: visible, but not a wrong position
            double allowedWithSkips = allowed * Math.max(1, ticksAdvanced);
            if (step - allowedWithSkips >= MIN_JUMP) {
                jumps.add(step - allowedWithSkips);
                if (step - allowedWithSkips >= maxJump()) {
                    worstJumpId = id;
                    worstJumpAt = now;
                }
            } else if (step - allowed >= MIN_JUMP) {
                catchUpSteps.add(step - allowed);
            }
            if (track.masterSpeed > 1.0 && step < 0.01) {
                standingWhileServerDrives++;
            }
        }
        track.last = slavePosition;
    }

    private static double canDrive(double maxSpeed) {
        return maxSpeed * PlanetService.TICK_FACTOR * 1.1 + 0.01;
    }
    public int countJumpsOver(double meters) {
        return (int) jumps.stream().filter(jump -> jump > meters).count();
    }

    public double maxJump() {
        return jumps.stream().mapToDouble(Double::doubleValue).max().orElse(0);
    }

    public double sumJumps() {
        return jumps.stream().mapToDouble(Double::doubleValue).sum();
    }

    /** Steps beyond maxSpeed of the server's own unit: the worker shows them too, but they are not a sync error. */
    public double maxServerJump() {
        return serverJumps.stream().mapToDouble(Double::doubleValue).max().orElse(0);
    }

    public double maxGap() {
        return gaps.stream().mapToDouble(Double::doubleValue).max().orElse(0);
    }

    public double gapPercentile(double p) {
        if (gaps.isEmpty()) {
            return 0;
        }
        List<Double> sorted = new ArrayList<>(gaps);
        sorted.sort(Double::compare);
        return sorted.get(Math.min(sorted.size() - 1, (int) Math.floor(p * sorted.size())));
    }

    public int getStandingWhileServerDrives() {
        return standingWhileServerDrives;
    }

    public int getWorkerTicks() {
        return workerTicks;
    }

    public int getCatchUps() {
        return catchUps;
    }

    @Override
    public String toString() {
        return String.format("worker ticks %d of %d slots, catch-ups %d (steps >1 m %d, max %.1f m) | corrections >0.5 m %d, >1 m %d, >3 m %d, max %.2f m, sum %.1f m | server itself >0.5 m %d max %.2f | gap p50 %.2f p95 %.2f max %.2f m | stands while server drives %d | worst unit %d at %d ms",
                workerTicks, slots, catchUps, (int) catchUpSteps.stream().filter(s -> s > 1).count(), catchUpSteps.stream().mapToDouble(Double::doubleValue).max().orElse(0), countJumpsOver(0.5), countJumpsOver(1), countJumpsOver(3), maxJump(), sumJumps(),
                (int) serverJumps.stream().filter(j -> j > 0.5).count(), maxServerJump(),
                gapPercentile(0.5), gapPercentile(0.95), maxGap(), standingWhileServerDrives, worstJumpId, worstJumpAt);
    }
}
