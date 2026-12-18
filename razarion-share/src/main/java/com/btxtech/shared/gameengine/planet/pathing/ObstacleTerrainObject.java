package com.btxtech.shared.gameengine.planet.pathing;

import com.btxtech.shared.datatypes.Circle2D;

import java.util.Objects;

/**
 * Created by Beat
 * 20.09.2016.
 */
public class ObstacleTerrainObject extends Obstacle {
    /** See {@link #isPlant}. */
    public static final double PLANT_MAX_RADIUS = 1.0;
    private final Circle2D circle;

    public ObstacleTerrainObject(Circle2D circle) {
        this.circle = circle;
    }

    public Circle2D getCircle() {
        return circle;
    }

    /**
     * Small enough to be a plant rather than a rock a unit has to drive round: ferns, banana plants, palms
     * and pebbles on PLANET 117 are 0.25-0.85 m, the rocks from 1.25 m on. Units drive through plants
     * (TerrainAnalyzer.getDriveTerrainType); nothing is built on them.
     */
    public static boolean isPlant(double radius) {
        return radius < PLANT_MAX_RADIUS;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (o == null || getClass() != o.getClass()) {
            return false;
        }
        ObstacleTerrainObject that = (ObstacleTerrainObject) o;
        return Objects.equals(circle, that.circle);
    }

    @Override
    public int hashCode() {
        return Objects.hash(circle);
    }

    @Override
    public String toString() {
        return "ObstacleTerrainObject{" +
                "circle=" + circle +
                '}';
    }
}
