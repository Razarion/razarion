package com.btxtech.shared.gameengine.planet;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.datatypes.packets.SyncPhysicalAreaInfo;
import com.btxtech.shared.utils.MathHelper;

import java.util.ArrayList;
import java.util.List;

/**
 * Brings the server's state of a driving unit up to the worker's tick before the worker takes it over.
 * <p>
 * The worker ticks on its own. A tick info that reaches it late - the page's main thread stood still
 * (it relays the game connection to the worker since 2026-11-29), the network bunched the packets, the
 * server tick was slow - carries a state the worker has already driven past. Taken over as it is, it
 * puts the unit back by the delay times its speed: in a group drive the units jumped 12-14 m every few
 * seconds (local test 2026-12-06, main thread blocked 1.2 s every 6 s, Vipers at 17 m/s; PROD [SyncSnap]
 * of driving units with the worker ahead of the server, 30-430 a day per 100 sessions since 20.11.2026).
 * <p>
 * The unit is driven along the server's own way points, speeding up to its top speed, the way the server
 * drove it in the meantime: straight towards the first way point, then from one to the next. It stops short of the
 * end by the braking distance - from there the server's stop is the better answer than a guess.
 * Anything that is not a drive (no velocity, no way points) is taken over as it is.
 */
public final class StaleTickInfoPredictor {
    /**
     * Beyond this the worker does not guess: 5 s of driving, the unit would leave its path sooner or later.
     */
    static final int MAX_PREDICTED_TICKS = 50;
    /**
     * The turn above which the engine brakes to turn (SyncPhysicalMovable.setupPreferredVelocity).
     */
    private static final double MAX_PREDICTED_TURN = Math.PI / 4;

    private StaleTickInfoPredictor() {
    }

    /**
     * @param serverInfo   the server's state, not changed
     * @param ticksAhead   how many ticks the worker is ahead of the tick of serverInfo
     * @param acceleration the unit's acceleration (m/s²): a unit just sent off is still speeding up
     *                     (SyncPhysicalMovable.setupPreferredVelocity), and it sets the braking distance
     * @param maxSpeed     the unit's top speed (m/s)
     * @return a new info with the predicted position, angle, velocity and the way points still ahead,
     * or serverInfo itself if there is nothing to predict
     */
    public static SyncPhysicalAreaInfo predict(SyncPhysicalAreaInfo serverInfo, long ticksAhead, double acceleration, double maxSpeed) {
        if (ticksAhead <= 0 || serverInfo == null) {
            return serverInfo;
        }
        DecimalPosition position = serverInfo.getPosition();
        DecimalPosition velocity = serverInfo.getVelocity();
        List<DecimalPosition> wayPositions = serverInfo.getWayPositions();
        if (position == null || velocity == null || velocity.equalsDeltaZero() || wayPositions == null || wayPositions.isEmpty()) {
            return serverInfo;
        }
        if (!facesItsWay(serverInfo.getAngle(), position, wayPositions)) {
            return serverInfo;
        }
        // Tick by tick as the engine does it: speed up, then move
        double speed = velocity.magnitude();
        double topSpeed = Math.max(speed, maxSpeed);
        double distance = 0;
        for (long tick = Math.min(ticksAhead, MAX_PREDICTED_TICKS); tick > 0; tick--) {
            speed = Math.min(speed + acceleration * PlanetService.TICK_FACTOR, topSpeed);
            distance += speed * PlanetService.TICK_FACTOR;
        }
        double brakingDistance = acceleration > 0 ? speed * speed / (2.0 * acceleration) : 0;
        double maxDistance = remainingLength(position, wayPositions) - brakingDistance;
        distance = Math.min(distance, maxDistance);
        if (distance <= 0) {
            return serverInfo;
        }

        DecimalPosition predicted = position;
        double heading = Double.NaN;
        int nextIndex = 0;
        while (nextIndex < wayPositions.size()) {
            DecimalPosition next = wayPositions.get(nextIndex);
            double segment = predicted.getDistance(next);
            if (segment > 0) {
                heading = next.sub(predicted).angle();
                if (segment > distance) {
                    predicted = predicted.getPointWithDistance(distance, next, false);
                    break;
                }
                distance -= segment;
            }
            predicted = next;
            nextIndex++;
        }
        if (nextIndex >= wayPositions.size()) {
            nextIndex = wayPositions.size() - 1; // only on rounding: the end is kept free by the braking distance
        }

        SyncPhysicalAreaInfo result = new SyncPhysicalAreaInfo();
        result.setPosition(predicted);
        result.setWayPositions(nextIndex > 0 ? new ArrayList<>(wayPositions.subList(nextIndex, wayPositions.size())) : wayPositions);
        // Counted down once a tick on the server as well (SyncPhysicalMovable.finalization)
        result.setPlantPassageTicks((int) Math.max(0, serverInfo.getPlantPassageTicks() - ticksAhead));
        if (Double.isNaN(heading)) {
            result.setAngle(serverInfo.getAngle());
            result.setVelocity(velocity);
            result.setDesiredMoveAngle(serverInfo.getDesiredMoveAngle());
        } else {
            result.setAngle(heading);
            result.setVelocity(DecimalPosition.createVector(heading, speed));
            result.setDesiredMoveAngle(heading);
        }
        return result;
    }

    /**
     * A unit that does not face its way turns first, braking (SyncPhysicalMovable.setupPreferredVelocity,
     * more than 45°) - it does not drive the way in the meantime. Driven along it anyway, it faced its way
     * on the worker and drove off while the server's unit still turned on the spot: it went 10 m ahead
     * and was put back every 2 s (local test 2026-12-06, a Viper turning towards its group).
     */
    private static boolean facesItsWay(double angle, DecimalPosition position, List<DecimalPosition> wayPositions) {
        for (DecimalPosition wayPosition : wayPositions) {
            if (position.getDistance(wayPosition) > 0) {
                return MathHelper.getAngle(angle, wayPosition.sub(position).angle()) <= MAX_PREDICTED_TURN;
            }
        }
        return false;
    }

    private static double remainingLength(DecimalPosition position, List<DecimalPosition> wayPositions) {
        double length = 0;
        DecimalPosition last = position;
        for (DecimalPosition wayPosition : wayPositions) {
            length += last.getDistance(wayPosition);
            last = wayPosition;
        }
        return length;
    }
}
