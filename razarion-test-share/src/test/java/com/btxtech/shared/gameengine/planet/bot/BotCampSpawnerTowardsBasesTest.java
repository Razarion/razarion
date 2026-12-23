package com.btxtech.shared.gameengine.planet.bot;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Polygon2D;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import org.junit.Assert;
import org.junit.Test;

import java.util.Arrays;
import java.util.List;

/**
 * Where a wiped camp moves on: towards the newest human bases outside its region that have no camp
 * near them. By the afternoon of 2026-12-23 the L10 Spire camps had drifted away from the side of
 * Phase 2 where the players land, 470 m from a new player's factory instead of 180.
 */
public class BotCampSpawnerTowardsBasesTest {
    // The L10 Spire band.
    private static final PlaceConfig BAND = new PlaceConfig().polygon2D(new Polygon2D(Arrays.asList(
            new DecimalPosition(160, 410), new DecimalPosition(1080, 410),
            new DecimalPosition(1080, 480), new DecimalPosition(160, 480))));

    private static BotCampSpawner.BaseSpot base(double x, double y, long created) {
        return new BotCampSpawner.BaseSpot(new DecimalPosition(x, y), created);
    }

    @Test
    public void newestBaseWithoutACampDrawsIt() {
        List<DecimalPosition> wanted = BotCampSpawner.wantedNear(
                Arrays.asList(base(119, 308, 1), base(600, 320, 3), base(300, 330, 2)),
                BAND,
                Arrays.asList(new DecimalPosition(578, 418)));
        // 600/320 has the camp at 578/418 within 150 m; the other two want one, newest first.
        Assert.assertEquals(Arrays.asList(new DecimalPosition(300, 330), new DecimalPosition(119, 308)), wanted);
    }

    @Test
    public void onlyTheNewestThree() {
        List<DecimalPosition> wanted = BotCampSpawner.wantedNear(
                Arrays.asList(base(100, 300, 1), base(300, 300, 2), base(500, 300, 3), base(700, 300, 4), base(900, 300, 5)),
                BAND, List.of());
        Assert.assertEquals(Arrays.asList(new DecimalPosition(900, 300), new DecimalPosition(700, 300), new DecimalPosition(500, 300)), wanted);
    }

    @Test
    public void basesInsideTheRegionOrFarAwayDoNotDraw() {
        List<DecimalPosition> wanted = BotCampSpawner.wantedNear(
                Arrays.asList(base(500, 450, 9), base(500, 130, 8)),
                BAND, List.of());
        // Inside the band (a noob island player inside a garrison cell), and on the noob island 280 m from it.
        Assert.assertTrue(wanted.isEmpty());
    }

    @Test
    public void nearestToAWantedBaseFirstButNotOnItsDoorstep() {
        List<DecimalPosition> wanted = List.of(new DecimalPosition(119, 308));
        DecimalPosition doorstep = new DecimalPosition(130, 350);   // 43 m
        DecimalPosition near = new DecimalPosition(180, 430);       // 136 m
        DecimalPosition far = new DecimalPosition(900, 450);
        List<DecimalPosition> ordered = BotCampSpawner.orderTowards(Arrays.asList(far, doorstep, near), wanted);
        Assert.assertEquals(Arrays.asList(near, far, doorstep), ordered);
    }
}
