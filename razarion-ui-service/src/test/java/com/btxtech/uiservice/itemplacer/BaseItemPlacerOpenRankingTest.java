package com.btxtech.uiservice.itemplacer;

import org.junit.Test;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

/**
 * Where the build placer opens: the preferred area first, then away from other bases, then nearest
 * to the centre. The factory of quest 395 opened in the middle of another player's base on the
 * Phase 2 beach (phone playtest, 2026-12-11).
 */
public class BaseItemPlacerOpenRankingTest {

    @Test
    public void awayFromOtherBasesBeatsNearer() {
        assertTrue(BaseItemPlacer.better(true, true, 20, true, false, 2));
        assertFalse(BaseItemPlacer.better(true, false, 2, true, true, 20));
    }

    @Test
    public void preferredAreaStillComesFirst() {
        assertTrue(BaseItemPlacer.better(true, false, 20, false, true, 2));
        assertFalse(BaseItemPlacer.better(false, true, 2, true, false, 20));
    }

    @Test
    public void nearestAmongEquals() {
        assertTrue(BaseItemPlacer.better(true, true, 3, true, true, 5));
        assertFalse(BaseItemPlacer.better(true, true, 5, true, true, 3));
    }
}
