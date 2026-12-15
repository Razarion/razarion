package com.btxtech.shared.gameengine.planet.model;


import com.btxtech.shared.datatypes.Circle2D;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Line;
import com.btxtech.shared.gameengine.datatypes.Path;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.datatypes.itemtype.PhysicalAreaConfig;
import com.btxtech.shared.gameengine.datatypes.packets.SyncPhysicalAreaInfo;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.SyncItemContainerServiceImpl;
import com.btxtech.shared.gameengine.planet.pathing.StuckDetector;
import com.btxtech.shared.utils.MathHelper;
import jakarta.inject.Inject;
import jakarta.inject.Provider;

import java.util.List;

/**
 * User: Razarion contributors
 * Date: 18.11.2009
 * Time: 14:39:38
 */
// See: com.btxtech.shared.gameengine.planet.pathing.Unit (before 16.09.2016, git ref: 2c78588f58aa2863f5c49a5a4d44662467c8be1e)

public class SyncPhysicalMovable extends AbstractSyncPhysical {
    private static final double CROWDED_STOP_DETECTION_DISTANCE = 0.1;
    private static final double STOP_DETECTION_DISTANCE = 0.5;
    private static final double STOP_DETECTION_OTHER_UNITS_RADIOS = 20;
    // Stuck detection (server / MASTER only): a crowded unit that moves less than this per tick is
    // counted as making no progress; after STUCK_TICK_THRESHOLD such ticks a replan is triggered.
    private static final double STUCK_PROGRESS_DISTANCE = 0.05; // meters per tick
    private static final int STUCK_TICK_THRESHOLD = 15;         // 1.5s at 100ms ticks
    private static final int MAX_REPLANS = 3;                   // give up (stop) after this many replans
    /** How long a stuck unit may drive through plants, see {@link #openPlantPassage()}: 3 s. */
    private static final int PLANT_PASSAGE_TICKS = 30;
    /**
     * Orbit break-off. On the LAST way point only, the closest distance ever reached to that point
     * is remembered; a tick that does not beat it by at least {@link #APPROACH_PROGRESS_DISTANCE}
     * counts as no approach, and after {@link #NO_APPROACH_TICK_THRESHOLD} such ticks the unit
     * gives up and stops.
     * <p>
     * Without this a unit sent to a point it cannot occupy has no termination condition at all.
     * The arrival test below asks whether this tick's movement segment cut a small circle around
     * the way point; a unit circling outside that circle never cuts it, so the test can only ever
     * answer false. {@link StuckDetector} cannot help either: it defines progress as "did I move"
     * rather than "did I get closer", and an orbiting unit moves at full speed forever - it also
     * requires crowded, which a harvester circling an empty field is not.
     * <p>
     * Deliberately scoped to the final way point. A unit walking around a building legitimately
     * increases its straight-line distance to the goal for many ticks, so the same rule applied to
     * the whole path would stop units that are doing exactly the right thing.
     */
    private static final double APPROACH_PROGRESS_DISTANCE = 0.05; // meters, per tick
    private static final int NO_APPROACH_TICK_THRESHOLD = 25;      // 2.5s at 100ms ticks
    // Angle slow-down removed: caused server/client desync when re-issuing commands during movement.
    // Units still rotate via angularVelocity in finalization().
    // private Logger logger = Logger.getLogger(SyncPhysicalMovable.class.getName());
    private final Provider<Path> instancePath;
    private final SyncItemContainerServiceImpl syncItemContainerService;
    private double acceleration; // Meter per square second
    private double maxSpeed; // Meter per second
    private double angularVelocity; // Rad per second
    private Path path;
    private DecimalPosition velocity;
    private DecimalPosition preferredVelocity;
    private DecimalPosition oldPosition;
    private boolean crowded;
    private double desiredMoveAngle;
    private final StuckDetector stuckDetector = new StuckDetector(STUCK_TICK_THRESHOLD, MAX_REPLANS);
    /**
     * Where the unit stood at its last stuck replan, purely so the diagnostic can tell two
     * situations apart that look identical in the log.
     * <p>
     * A replan that returns the path the unit is already stuck on is only worth reporting when the
     * unit actually moved in between. A* is deterministic, so replanning from an unchanged position
     * necessarily yields the identical path — that says nothing about the pathing and everything
     * about the unit not having moved. The first day of these logs was 166 such lines against 23
     * informative ones.
     * <p>
     * Not serialized and MASTER-only, like {@link #stuckDetector}: replanning never happens on a
     * client.
     */
    private DecimalPosition lastReplanPosition;
    /** Where the current stuck window started, see {@link #detectStuck()}. MASTER only, not synchronized. */
    private DecimalPosition stuckAnchor;
    /** Closest distance reached to the final way point so far, NaN while not on it. */
    private double bestApproachDistance = Double.NaN;
    /** Consecutive ticks on the final way point that failed to beat bestApproachDistance. */
    private int noApproachTicks;
    /**
     * Set when the path was abandoned because the destination could not be reached, cleared by any
     * fresh path or ordinary stop.
     * <p>
     * Without it an ability cannot tell the two reasons for "no destination" apart: the movement
     * layer gave up, or the ability itself cleared the path on arrival and then drifted a hair out
     * of range. Those need opposite answers - abandon the job, or carry on - and inferring them
     * from hasDestination() alone cancelled builds that were about to finish.
     */
    private boolean destinationUnreachable;
    /**
     * Ticks left in which ORCA lets this unit through small terrain objects (plants), see
     * {@link #openPlantPassage()}. Opened on the MASTER only, but synchronized and counted down on
     * both sides: ORCA is the one place where it acts, and ORCA runs in the worker too.
     */
    private int plantPassageTicks;

    @Inject
    public SyncPhysicalMovable(SyncItemContainerServiceImpl syncItemContainerService, Provider<Path> instancePath) {
        super(syncItemContainerService);
        this.syncItemContainerService = syncItemContainerService;
        this.instancePath = instancePath;
    }

    public void init(SyncItem syncItem, PhysicalAreaConfig physicalAreaConfig, DecimalPosition position2d, double angle) {
        super.init(syncItem, physicalAreaConfig.getRadius(), physicalAreaConfig.isFixVerticalNorm(), physicalAreaConfig.getTerrainType(), position2d, angle);
        maxSpeed = physicalAreaConfig.getSpeed();
        angularVelocity = physicalAreaConfig.getAngularVelocity();
        acceleration = physicalAreaConfig.getAcceleration();
    }

    public void setupPreferredVelocity() {
        oldPosition = getPosition();
        crowded = false;
        if (path != null) {
            path.setupCurrentWayPoint(this);

            desiredMoveAngle = path.getCurrentWayPoint().sub(getPosition()).angle();

            // Calculate angle difference between current facing and desired direction
            double deltaAngle = MathHelper.getAngle(getAngle(), desiredMoveAngle);

            double originalSpeed = velocity != null ? velocity.magnitude() : 0;

            // Decide whether to brake. Brake on large turn OR when within braking distance
            // of the final waypoint — d_brake = v²/(2a). The latter prevents an abrupt
            // stop at full speed when the unit reaches its destination.
            boolean brake = deltaAngle > Math.PI / 4;
            if (!brake && path.isLastWayPoint()) {
                double distanceToWaypoint = getPosition().getDistance(path.getCurrentWayPoint());
                double brakingDistance = (originalSpeed * originalSpeed) / (2 * acceleration);
                if (distanceToWaypoint <= brakingDistance) {
                    brake = true;
                }
            }

            double desiredSpeed = brake
                    ? originalSpeed - acceleration * PlanetService.TICK_FACTOR
                    : originalSpeed + acceleration * PlanetService.TICK_FACTOR;
            double speed = MathHelper.clamp(desiredSpeed, 0, maxSpeed);
            // Move in current facing direction, not desired direction
            preferredVelocity = DecimalPosition.createVector(getAngle(), speed);
        } else {
            stop();
        }
    }

    public void setupForPushAway(DecimalPosition preferredVelocity) {
        oldPosition = getPosition();
        this.preferredVelocity = preferredVelocity;
        this.velocity = preferredVelocity;
    }

    /**
     * @param mayGiveUp true on the server only. A client that gave up by itself stood still while the
     *                  server drove on - its attack ended with the movement, the unit went idle, and the
     *                  server, which only syncs on events, corrected it once its own attack was over:
     *                  whole Viper groups jumped 30-113 m (PROD [SyncSnap] 11.-18.10.2026, localIdle=true,
     *                  server and worker on the same tick). The server's give-up reaches the client as a
     *                  stop like every other one.
     */
    public void stopIfDestinationReached(boolean mayGiveUp) {
        if (path == null || !path.isLastWayPoint()) {
            resetApproachTracking();
            return;
        }

        if (mayGiveUp && trackApproachAndGiveUp()) {
            return;
        }

        if (oldPosition.equalsDelta(getPosition())) {
            return;
        }
        if (crowded) {
            // Check target reached within radius and delta
            Circle2D circle = new Circle2D(path.getCurrentWayPoint(), getRadius() + CROWDED_STOP_DETECTION_DISTANCE);
            if (circle.doesLineCut(new Line(oldPosition, getPosition()))) {
                // System.out.println("stopIfDestinationReached: " + getSyncItem().getId() + " crowded");
                stop();
                return;
            }
            // Check if other standing Units are blocking target
            syncItemContainerService.iterateCellQuadBaseItem(getPosition(), STOP_DETECTION_OTHER_UNITS_RADIOS, otherSyncBaseItem -> {
                if (path == null) {
                    return; // TODO Ugly performance: can not stop iteration of syncItemContainerService.iterateCellQuadBaseItem()
                }
                if (otherSyncBaseItem.equals(getSyncItem())) {
                    return;
                }
                if (!otherSyncBaseItem.getAbstractSyncPhysical().canMove() || otherSyncBaseItem.getSyncPhysicalMovable().hasDestination()) {
                    return;
                }
                double distance = getSyncItem().getAbstractSyncPhysical().getDistance(otherSyncBaseItem);
                if (distance < 1) {
                    double otherTargetDistance = otherSyncBaseItem.getAbstractSyncPhysical().getDistance(path.getCurrentWayPoint(), 0);
                    if (otherTargetDistance < 2) {
                        stop();
                        // TODO Ugly performance: can not stop iteration of syncItemContainerService.iterateCellQuadBaseItem()
                    }
                }
            });
        }
        if (path == null) {
            return;
        }

        // Use circle check: vehicle moves in facing direction which may not pass exactly
        // through the waypoint. Stop wherever the vehicle is now — no teleport to the
        // exact waypoint (that caused the visible "jump"). With the braking distance
        // logic in setupPreferredVelocity, speed is low enough here that stopping in
        // place looks natural.
        Circle2D destinationCircle = new Circle2D(path.getCurrentWayPoint(), STOP_DETECTION_DISTANCE);
        if (destinationCircle.doesLineCut(new Line(oldPosition, getPosition()))) {
            stop();
        }
    }

    /**
     * Watches the final approach and stops the unit once it is clear it cannot arrive.
     *
     * @return true when the unit was stopped, in which case the caller must not continue - there is
     * no path left to evaluate.
     */
    private boolean trackApproachAndGiveUp() {
        // Turning on the spot is not circling: setupPreferredVelocity brakes to a stand while the
        // unit faces more than 45 degrees off, so a unit with its goal behind it does not get closer
        // until it has turned. A Hydra (1 rad/s) needs 3 s for a turn about, a Transporter 6 s - both
        // longer than the threshold, so they gave up before they set off. A new unit faces its rally
        // point, so every order behind the factory starts with such a turn.
        if (MathHelper.getAngle(getAngle(), desiredMoveAngle) > Math.PI / 4) {
            return false;
        }
        double distance = getPosition().getDistance(path.getCurrentWayPoint());
        if (Double.isNaN(bestApproachDistance) || distance < bestApproachDistance - APPROACH_PROGRESS_DISTANCE) {
            bestApproachDistance = distance;
            noApproachTicks = 0;
            return false;
        }
        // Getting closer by less than the epsilon still counts as not approaching, but the best
        // distance is kept honest so a slow crawl inwards is not mistaken for a circle.
        if (distance < bestApproachDistance) {
            bestApproachDistance = distance;
        }
        noApproachTicks++;
        if (noApproachTicks < NO_APPROACH_TICK_THRESHOLD) {
            return false;
        }
        // Cannot get there. Stopping here is the honest outcome: the unit ends up next to whatever
        // it could not reach instead of circling it until the player intervenes.
        stopUnreachable();
        return true;
    }

    /**
     * Stop because the destination could not be reached, as opposed to stopping on arrival.
     *
     * <p>This exists as its own method because the difference is invisible at the call site and was
     * missed exactly once. {@link #stop()} clears {@link #destinationUnreachable} through
     * {@link #resetApproachTracking()}, so the flag has to be raised *after* it — the approach
     * watchdog below did that with a comment, and {@code PathingService.replanStuckItems}, added
     * later, called plain {@code stop()} instead.
     *
     * <p>What that cost: the give-up became invisible to the owning ability, which saw an ordinary
     * "no destination" and re-issued the job. PROD logs showed the same Viper giving up 13 times at
     * intervals of exactly 6.0 s — 15 ticks of stuck detection plus three replans of 15 ticks each,
     * the full cycle, restarting the instant it ended. Nobody was clicking; the loop was closed.
     */
    public void stopUnreachable() {
        stop();
        destinationUnreachable = true;
    }

    /** True when the last path was abandoned as unreachable rather than completed. */
    public boolean isDestinationUnreachable() {
        return destinationUnreachable;
    }

    private void resetApproachTracking() {
        bestApproachDistance = Double.NaN;
        noApproachTicks = 0;
        destinationUnreachable = false;
    }

    @Override
    public boolean hasDestination() {
        return path != null;
    }

    public Path getPath() {
        return path;
    }

    public void setPath(SimplePath path) {
        this.path = instancePath.get();
        this.path.init(path);
        stuckDetector.onFreshCommand();
        stuckAnchor = null;
        resetApproachTracking();
    }

    /** Replace the path mid-movement after a stuck replan (MASTER only). Unlike {@link #setPath} this
     * consumes one replan from the budget rather than refilling it. */
    public void setReplanPath(SimplePath path) {
        this.path = instancePath.get();
        this.path.init(path);
        lastReplanPosition = getPosition();
        stuckDetector.onReplan();
        stuckAnchor = null;
        // A replan is a new route to the same goal - the old approach history says nothing about
        // whether this one can arrive.
        resetApproachTracking();
    }

    /**
     * Server-side stuck detection. Call once per tick after movement has been applied.
     *
     * Progress is the net way since the anchor, not this tick's step: a unit got
     * {@link #STUCK_TICK_THRESHOLD} x {@link #STUCK_PROGRESS_DISTANCE} away from where the anchor was set.
     * A unit driving on at that pace still counts as moving; one that shakes on the spot does not.
     * <p>
     * Local test 2026-12-15 (L11, 9 Vipers to an Uplink camp): one Viper of the group stood between three
     * plants 0.25-0.4 m apart from its edge, its next way point behind two of them. ORCA pushed it to
     * and fro by 0.1-0.2 m a tick, every tick counted as progress, and it stood there - crowded, at
     * 1 m/s - for minutes without a single replan, so the plant passage never opened either.
     *
     * @return true when a replan is due (crowded + no progress for STUCK_TICK_THRESHOLD ticks).
     */
    public boolean detectStuck() {
        DecimalPosition position = getPosition();
        boolean madeProgress;
        if (stuckAnchor == null || stuckAnchor.getDistance(position) >= STUCK_PROGRESS_DISTANCE * STUCK_TICK_THRESHOLD) {
            stuckAnchor = position;
            madeProgress = true;
        } else {
            madeProgress = false;
        }
        return stuckDetector.onTick(path != null, crowded, madeProgress);
    }

    /**
     * Lets the unit drive through small terrain objects for {@link #PLANT_PASSAGE_TICKS}: called by the
     * stuck replan when plants are next to it.
     * <p>
     * PROD 2026-11-15: six Vipers stood in a cluster of ferns and banana plants (0.4-0.55 m), several of
     * them a few centimetres inside a plant. A* frees the nodes around a stuck start, so the way out ran
     * between two plants 1.3 m apart, which a Viper (2 m wide) does not fit through; ORCA kept them off
     * the plants, and every replan gave the same way. They did not move a metre for minutes. Plants are
     * decoration a unit may brush through; trees and rocks are not touched by this.
     */
    public void openPlantPassage() {
        plantPassageTicks = PLANT_PASSAGE_TICKS;
    }

    /** Whether ORCA leaves out the small terrain objects for this unit in the current tick. */
    public boolean isPlantPassageOpen() {
        return plantPassageTicks > 0;
    }

    public boolean isReplanBudgetExhausted() {
        return stuckDetector.replanBudgetExhausted();
    }

    /** Whether the unit has moved since its last stuck replan. See {@link #lastReplanPosition}. */
    public boolean movedSinceLastReplan() {
        return lastReplanPosition == null || !lastReplanPosition.equalsDelta(getPosition());
    }

    /** How many replans this movement has already consumed — on the give-up line, so a reader can
     * see whether the unit burned its budget or gave up on the first try. */
    public int getReplanCount() {
        return stuckDetector.getReplanCount();
    }

    /** The final destination of the current path (its last way position), or null if not moving. */
    public DecimalPosition getFinalDestination() {
        if (path == null) {
            return null;
        }
        List<DecimalPosition> wayPositions = path.getWayPositions();
        if (wayPositions == null || wayPositions.isEmpty()) {
            return null;
        }
        return wayPositions.get(wayPositions.size() - 1);
    }

    @Override
    public boolean canMove() {
        return true;
    }

    @Override
    public void stop() {
        velocity = null;
        path = null;
        preferredVelocity = null;
        stuckDetector.onFreshCommand();
        stuckAnchor = null;
        resetApproachTracking();
    }

    public boolean isMoving() {
        return (velocity != null && !velocity.equalsDeltaZero()) || (preferredVelocity != null && !preferredVelocity.equalsDeltaZero());
    }

    public DecimalPosition getVelocity() {
        return velocity;
    }

    public void setVelocity(DecimalPosition velocity) {
        this.velocity = velocity;
    }

    public DecimalPosition getPreferredVelocity() {
        return preferredVelocity;
    }

    /** For the [SyncSnap] measurement (BaseItemService.logSyncSnap). */
    public boolean isCrowded() {
        return crowded;
    }

    public DecimalPosition getDesiredPosition() {
        DecimalPosition desiredPosition = getPosition();
        if (velocity != null) {
            desiredPosition = desiredPosition.add(velocity.multiply(PlanetService.TICK_FACTOR));
        }
        return desiredPosition;
    }

    public void implementPosition() {
        if (velocity != null) {
            setPosition2d(getDesiredPosition(), true);
        }
    }

    public void synchronize(SyncPhysicalAreaInfo syncPhysicalAreaInfo) {
        super.synchronize(syncPhysicalAreaInfo);
        velocity = syncPhysicalAreaInfo.getVelocity();
        desiredMoveAngle = syncPhysicalAreaInfo.getDesiredMoveAngle();
        plantPassageTicks = syncPhysicalAreaInfo.getPlantPassageTicks();
        if (syncPhysicalAreaInfo.getWayPositions() != null) {
            Path path = instancePath.get();
            path.synchronize(syncPhysicalAreaInfo);
            this.path = path;
            // A path from the server is a new approach, as setPath() is on the server. Without this
            // the slave kept the closest distance it had reached to the PREVIOUS goal: a unit sent
            // somewhere else while still under way "made no progress" against that, gave up after
            // NO_APPROACH_TICK_THRESHOLD and stood still metres short, while the server drove on -
            // until the server's stop arrived and the unit jumped (local test, 2026-10-11: 3.7-5 m on
            // every corner of a triangle, TELEPORTING 32 m in a longer drive). The server stays the
            // judge of a real give-up: its stop reaches the slave like every other one.
            resetApproachTracking();
        } else {
            this.path = null;
        }
    }

    public SyncPhysicalAreaInfo getSyncPhysicalAreaInfo() {
        SyncPhysicalAreaInfo syncPhysicalAreaInfo = super.getSyncPhysicalAreaInfo();
        syncPhysicalAreaInfo.setVelocity(velocity);
        syncPhysicalAreaInfo.setDesiredMoveAngle(desiredMoveAngle);
        syncPhysicalAreaInfo.setPlantPassageTicks(plantPassageTicks);
        if (path != null) {
            path.fillSyncPhysicalAreaInfo(syncPhysicalAreaInfo);
        }
        return syncPhysicalAreaInfo;
    }

    public DecimalPosition getOldPosition() {
        return oldPosition;
    }

    public void setCrowded() {
        crowded = true;
    }

    public double getMaxSpeed() {
        return maxSpeed;
    }

    public double getAcceleration() {
        return acceleration;
    }

    public void finalization() {
        // Counted down here, in the part of the tick master and worker both run (it used to be in the
        // MASTER-only detectStuck, and the worker never knew about the passage)
        if (plantPassageTicks > 0) {
            plantPassageTicks--;
        }
        // Fix angle - rotate towards desired move direction
        if (path != null) {
            double deltaAngle = MathHelper.negateAngle(desiredMoveAngle - getAngle());
            if (Math.abs(deltaAngle) > angularVelocity * PlanetService.TICK_FACTOR) {
                setAngle(MathHelper.negateAngle(getAngle() + Math.signum(deltaAngle) * angularVelocity * PlanetService.TICK_FACTOR));  // TODO Math.signum() return 0 if deltaAngle = 0
            } else {
                setAngle(desiredMoveAngle);
            }
        }
    }

    public boolean turnTo(double destinationAngle) {
        double stepDeltaAngle = angularVelocity * PlanetService.TICK_FACTOR;

        double angleDistance = MathHelper.getAngle(getAngle(), destinationAngle);
        if (stepDeltaAngle > angleDistance) {
            setAngle(destinationAngle);
            return false;
        } else {
            if (MathHelper.isCounterClock(getAngle(), destinationAngle)) {
                setAngle(getAngle() + stepDeltaAngle);
            } else {
                setAngle(getAngle() - stepDeltaAngle);
            }
            return true;
        }
    }
}
