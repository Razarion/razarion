package com.btxtech.shared.gameengine.datatypes;

/**
 * Created by Beat
 * 25.07.2016.
 */
public enum Character {
    HUMAN(false),
    BOT(true),
    BOT_NCP(true);

    private final boolean bot;

    Character(boolean bot) {
        this.bot = bot;
    }

    public boolean isBot() {
        return bot;
    }

    public boolean isHuman() {
        return !bot;
    }

    /**
     * Bots do not fight each other, BOT_NCP stands with the humans against the bots. Two humans
     * are enemies only on a PvP planet.
     */
    public boolean isEnemy(Character other, boolean pvp) {
        if (this == HUMAN && other == HUMAN) {
            return pvp;
        }
        return !(this == Character.BOT && other == Character.BOT) && !(this != Character.BOT && other != Character.BOT);
    }
}
