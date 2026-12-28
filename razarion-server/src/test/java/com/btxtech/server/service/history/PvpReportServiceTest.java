package com.btxtech.server.service.history;

import com.btxtech.server.model.history.GameHistory;
import com.btxtech.server.model.history.GameHistorySource;
import com.btxtech.server.model.history.GameHistoryType;
import org.junit.jupiter.api.Test;

import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * The PvP report answers how bad the scrapping is: a newcomer landing on the PvP planet and losing
 * his base to a veteran soon after, and whether he builds again or leaves.
 */
class PvpReportServiceTest {
    private static final long MIN = 60_000;
    private static final long T0 = 1_800_000_000_000L;   // a fixed point in time

    private static GameHistory row(GameHistoryType type, long minute, String user) {
        return new GameHistory().type(type).source(GameHistorySource.HUMAN).userId(user).planetId(117)
                .serverTime(new Date(T0 + minute * MIN));
    }

    private static GameHistory kill(GameHistoryType type, long minute) {
        return row(type, minute, "veteran").targetUserId("newcomer");
    }

    @Test
    void aNewcomerWipedSoonAfterLandingWhoBuildsAgain() {
        List<GameHistory> pvp = List.of(kill(GameHistoryType.ITEM_DESTROYED, 20), kill(GameHistoryType.ITEM_DESTROYED, 21),
                kill(GameHistoryType.BASE_DEFEATED, 22));
        List<GameHistory> context = List.of(
                row(GameHistoryType.LEVEL_UP, -100, "veteran").levelNumber(19),
                row(GameHistoryType.LEVEL_UP, -5, "newcomer").levelNumber(12),
                row(GameHistoryType.BASE_CREATED, 0, "newcomer"),
                row(GameHistoryType.BASE_CREATED, 40, "newcomer"));

        PvpReportService.Report report = PvpReportService.build(new Date(T0), pvp, context, new Date(T0 + 3000 * MIN));

        assertEquals(2, report.unitsLost());
        assertEquals(1, report.basesWiped());
        PvpReportService.Wipe wipe = report.wipes().get(0);
        assertEquals(22L, wipe.minutesAfterLanding());
        assertEquals(12, wipe.victimLevel());
        assertEquals(19, wipe.killerLevel());
        assertEquals(2, wipe.unitsLostBefore());
        assertEquals("rebuilt", wipe.afterwards());
        assertEquals(1, report.days().size());
        assertEquals(1, report.days().get(0).victims());
    }

    @Test
    void afterTheWipeTheVictimLeavesOrTheDayIsNotOver() {
        GameHistory wipe = kill(GameHistoryType.BASE_DEFEATED, 0);
        List<GameHistory> nothing = List.of();
        assertEquals("left", PvpReportService.afterwards(nothing, wipe.getServerTime(), new Date(T0 + 25 * 60 * MIN)));
        assertEquals("open", PvpReportService.afterwards(nothing, wipe.getServerTime(), new Date(T0 + 60 * MIN)));
        assertEquals("played-on", PvpReportService.afterwards(List.of(row(GameHistoryType.QUEST_PASSED, 30, "newcomer")),
                wipe.getServerTime(), new Date(T0 + 60 * MIN)));
    }
}
