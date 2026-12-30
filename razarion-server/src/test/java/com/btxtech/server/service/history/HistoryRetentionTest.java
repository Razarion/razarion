package com.btxtech.server.service.history;

import com.btxtech.server.model.history.GameHistory;
import com.btxtech.server.model.history.GameHistorySource;
import com.btxtech.server.model.history.GameHistoryType;
import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Combat history is kept a week, which is plenty for bots and far too short to measure the
 * scrapping on the PvP planet over a few weeks. A player's kill of another player is kept as long
 * as the progression history.
 */
class HistoryRetentionTest {
    private static final Duration WEEK = Duration.ofDays(7);
    private static final Duration LONG = Duration.ofDays(90);

    private static GameHistory kill(GameHistorySource source, String actor, String target) {
        return new GameHistory().type(GameHistoryType.ITEM_DESTROYED).source(source).userId(actor).targetUserId(target);
    }

    @Test
    void aPlayerKillingAnotherPlayerIsKeptLong() {
        assertEquals(LONG, HistoryService.retention(kill(GameHistorySource.HUMAN, "a", "b")));
        assertEquals(LONG, HistoryService.retention(kill(GameHistorySource.HUMAN, "a", "b").type(GameHistoryType.BASE_DEFEATED)));
    }

    @Test
    void deadEndsAreKeptLong() {
        assertEquals(LONG, HistoryService.retention(new GameHistory().type(GameHistoryType.DEAD_END_HARVESTER_GIVEN).source(GameHistorySource.HUMAN).userId("a")));
        assertEquals(LONG, HistoryService.retention(new GameHistory().type(GameHistoryType.DEAD_END_NEW_BASE_OFFERED).source(GameHistorySource.HUMAN).userId("a")));
    }

    @Test
    void botKillsAndRemovalsStayAWeek() {
        assertEquals(WEEK, HistoryService.retention(kill(GameHistorySource.BOT, null, "b")));
        assertEquals(WEEK, HistoryService.retention(kill(GameHistorySource.HUMAN, "a", null)));
        assertEquals(WEEK, HistoryService.retention(kill(GameHistorySource.HUMAN, "a", "a")));
        assertEquals(WEEK, HistoryService.retention(new GameHistory().type(GameHistoryType.ITEM_CREATED).source(GameHistorySource.HUMAN).userId("a")));
    }
}
