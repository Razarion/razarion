package com.btxtech.uiservice.itemplacer;

import org.junit.Test;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

/**
 * Where the build placer opens: the preferred area first, then away from other bases, then nearest
 * to the centre. The factory of quest 395 opened in the middle of another player's base on the
 * Phase 2 beach (phone playtest, 2026-12-11), and 41 m from one when no spot of the search circle
 * was clear (PROD playtest, 2026-12-23).
 */
public class BaseItemPlacerOpenRankingTest {
    /** The full distance: every spot that clear counts as clear (findOpenPosition caps at it). */
    private static final double CLEAR = 42.5;

    @Test
    public void awayFromOtherBasesBeatsNearer() {
        assertTrue(BaseItemPlacer.better(true, CLEAR, 20, true, 10, 2));
        assertFalse(BaseItemPlacer.better(true, 10, 2, true, CLEAR, 20));
    }

    @Test
    public void withNothingClearTheFurthestFromOtherBasesWins() {
        assertTrue(BaseItemPlacer.better(true, 30, 40, true, 5, 1));
        assertFalse(BaseItemPlacer.better(true, 5, 1, true, 30, 40));
    }

    @Test
    public void preferredAreaStillComesFirst() {
        assertTrue(BaseItemPlacer.better(true, 10, 20, false, CLEAR, 2));
        assertFalse(BaseItemPlacer.better(false, CLEAR, 2, true, 10, 20));
    }

    @Test
    public void nearestAmongEquals() {
        assertTrue(BaseItemPlacer.better(true, CLEAR, 3, true, CLEAR, 5));
        assertFalse(BaseItemPlacer.better(true, CLEAR, 5, true, CLEAR, 3));
        // Less than a metre apart in clearance: the nearer spot.
        assertTrue(BaseItemPlacer.better(true, 20.2, 3, true, 20.9, 5));
    }

    @Test
    public void noOtherBaseAtAllIsClear() {
        // foreignItemGap answers Double.MAX_VALUE without other bases; capped, it ties with clear.
        double none = Math.min(Double.MAX_VALUE, CLEAR);
        assertTrue(BaseItemPlacer.better(true, none, 3, true, CLEAR, 5));
        assertTrue(BaseItemPlacer.better(true, none, 3, false, -Double.MAX_VALUE, Double.MAX_VALUE));
    }
}
