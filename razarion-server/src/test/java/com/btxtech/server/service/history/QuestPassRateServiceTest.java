package com.btxtech.server.service.history;

import com.btxtech.server.model.history.GameHistory;
import com.btxtech.server.model.history.GameHistoryType;
import com.btxtech.server.model.history.QuestPassRate;
import org.junit.jupiter.api.Test;

import java.util.Date;
import java.util.List;

import static com.btxtech.server.model.history.GameHistoryType.QUEST_ACTIVATED;
import static com.btxtech.server.model.history.GameHistoryType.QUEST_PASSED;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class QuestPassRateServiceTest {
    private static final long MIN = 60_000;
    private static final long T0 = 1_800_000_000_000L;

    private static GameHistory row(GameHistoryType type, long minute, String user, Integer quest) {
        return new GameHistory().type(type).userId(user).questId(quest).serverTime(new Date(T0 + minute * MIN));
    }

    private static List<QuestPassRate> build(GameHistory... rows) {
        return QuestPassRateService.build(List.of(rows), new Date(T0 + 1000 * MIN));
    }

    @Test
    void countsEachPlayerOnce() {
        List<QuestPassRate> rates = build(
                // Given twice, e.g. after a switch: counted from the first time. The rows are in no order
                row(QUEST_PASSED, 20, "a", 1), row(QUEST_ACTIVATED, 10, "a", 1), row(QUEST_ACTIVATED, 0, "a", 1),
                row(QUEST_ACTIVATED, 0, "b", 1), row(QUEST_PASSED, 4, "b", 1),
                row(QUEST_ACTIVATED, 0, "c", 1), row(QUEST_PASSED, 6, "c", 1),
                row(QUEST_ACTIVATED, 0, "d", 1), row(QUEST_PASSED, 3, "d", 2));
        assertEquals(1, rates.size());
        assertEquals(1, rates.get(0).getQuestId());
        assertEquals(4, rates.get(0).getStarted());
        assertEquals(3, rates.get(0).getPassed());
        assertEquals(6 * 60, rates.get(0).getMedianSeconds());
    }

    @Test
    void leavesOutWhatTheWindowCuts() {
        List<QuestPassRate> rates = build(
                // Got it before the window
                row(QUEST_PASSED, 5, "a", 1),
                // May still be on it; the quick one must not lift the rate either
                row(QUEST_ACTIVATED, 980, "b", 2), row(QUEST_ACTIVATED, 980, "c", 2), row(QUEST_PASSED, 981, "c", 2),
                row(QUEST_ACTIVATED, 0, "a", 3),
                row(QUEST_ACTIVATED, 0, "a", null));
        assertEquals(1, rates.size());
        assertEquals(3, rates.get(0).getQuestId());
        assertEquals(0, rates.get(0).getPassed());
        assertNull(rates.get(0).getMedianSeconds());
    }
}
