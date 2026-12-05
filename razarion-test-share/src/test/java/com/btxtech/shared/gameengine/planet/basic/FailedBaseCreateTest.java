package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.gameengine.datatypes.BackupPlanetInfo;
import org.junit.Assert;
import org.junit.Test;

import java.util.ConcurrentModificationException;

/**
 * A base whose creation fails after its start unit was spawned leaves neither base nor unit. On PROD
 * (2026-12-03 17:01 UTC) the announcement of the spawn threw a ConcurrentModificationException out of
 * the server's send to the clients; the base was dropped, its start unit stayed on the planet without
 * one, and from then on every planet backup - the one on shutdown too - failed with "No base for
 * BaseId".
 */
public class FailedBaseCreateTest extends BaseBasicTest {

    @Test
    public void failedCreateLeavesNoUnitBehind() {
        setup();
        UserContext userContext = createLevel1UserContext();
        int itemsBefore = getPlanetService().backup().getSyncBaseItemInfos().size();
        getTestGameLogicListener().setThrowOnSpawnSyncItemStart(new ConcurrentModificationException());

        try {
            createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
            Assert.fail("ConcurrentModificationException expected");
        } catch (ConcurrentModificationException e) {
            // expected
        }
        tickPlanetServiceBaseServiceActive();

        Assert.assertTrue(getBaseItemService().getPlayerBaseInfos().stream()
                .noneMatch(info -> userContext.getUserId().equals(info.getUserId())));
        BackupPlanetInfo backup = getPlanetService().backup();
        Assert.assertEquals(itemsBefore, backup.getSyncBaseItemInfos().size());

        // The player can start again
        createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext);
        tickPlanetServiceBaseServiceActive();
        Assert.assertEquals(itemsBefore + 1, getPlanetService().backup().getSyncBaseItemInfos().size());
    }
}
