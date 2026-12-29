package com.btxtech.shared.gameengine.planet.quest;

/**
 * Which bases a quest against other players ({@link com.btxtech.shared.gameengine.datatypes.config.ComparisonConfig#isPlayersOnly})
 * sends the player to. Shared by the server, which counts, and the client, which marks the targets.
 */
public class PlayerTargetRule {
    /** A younger base does not count: a quest must not hunt those who just landed or were just wiped out. */
    static long MIN_BASE_AGE_MILLIS = 30 * 60 * 1000L;

    private PlayerTargetRule() {
    }

    /**
     * @param createdMillis when the base was built, 0 for bases from before this was tracked
     */
    public static boolean isOldEnough(long createdMillis) {
        return System.currentTimeMillis() - createdMillis >= MIN_BASE_AGE_MILLIS;
    }
}
