package com.btxtech.server.service.engine;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Which automatic backups go: a mistake here deletes the world. */
class PlanetBackupThinningTest {
    private static final Instant NEWEST = Instant.parse("2026-12-30T17:00:00Z");

    @Test
    void nothingToThin() {
        assertTrue(PlanetBackupService.superfluous(List.of()).isEmpty());
        assertTrue(PlanetBackupService.superfluous(List.of(Date.from(NEWEST))).isEmpty());
    }

    @Test
    void theLastDayStaysAndOnePerDayOfTheWeekBefore() {
        // Every half hour for 20 days
        List<Date> dates = new ArrayList<>();
        for (int i = 0; i < 20 * 48; i++) {
            dates.add(Date.from(NEWEST.minus(Duration.ofMinutes(30L * i))));
        }

        List<Date> kept = new ArrayList<>(dates);
        kept.removeAll(PlanetBackupService.superfluous(dates));

        // 49 within 24 h (both ends), then the last of 12-28 down to 12-22 (8 days back is 12-22 17:00)
        assertEquals(49 + 7, kept.size());
        assertTrue(kept.contains(Date.from(NEWEST)));
        assertTrue(kept.contains(Date.from(Instant.parse("2026-12-28T23:30:00Z"))));
        assertTrue(kept.contains(Date.from(Instant.parse("2026-12-22T23:30:00Z"))));
        assertFalse(kept.contains(Date.from(Instant.parse("2026-12-28T23:00:00Z"))));
        assertFalse(kept.contains(Date.from(Instant.parse("2026-12-21T23:30:00Z"))));
    }

    /** Counted from the newest backup, so however long the server was down, its last day is there. */
    @Test
    void anOldPlanetKeepsItsNewestBackups() {
        Date old = Date.from(Instant.parse("2020-01-01T00:00:00Z"));
        Date older = Date.from(Instant.parse("2019-12-31T23:30:00Z"));

        assertTrue(PlanetBackupService.superfluous(List.of(older, old)).isEmpty());
    }
}
