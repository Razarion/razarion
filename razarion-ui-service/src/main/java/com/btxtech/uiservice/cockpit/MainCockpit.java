package com.btxtech.uiservice.cockpit;

import com.btxtech.uiservice.control.GameUiControl;
public interface MainCockpit {
    void show();

    void hide();

    void displayResources(int resources);

    void displayXps(int xp, int xp2LevelUp);

    void displayLevel(int levelNumber);

    void displayItemCount(int itemCount, int usedHouseSpace, int houseSpace);

    void displayEnergy(int consuming, int generating);

    /**
     * Own factories that have something to build and stand still because the base has no Razarion
     * for it, and the sites a builder stands at for the same reason - the player sees a building stop
     * and must know why, and which one. Their ids, comma separated; empty once all build again.
     */
    default void displayFactoryWaitingForRazarion(String factoryIds) {
    }

    /**
     * The own radars while the base has not enough power for them: they stand there and the map loses
     * the others, an icon over each says why. Their ids, comma separated; empty with power.
     */
    default void displayRadarsWithoutPower(String radarIds) {
    }

    void showRadar(GameUiControl.RadarState radarState);

    void blinkAvailableUnlock(boolean show);

    /**
     * A level was reached that allows something the one before it did not - a unit type that was
     * not buildable, or more of one than before. Says nothing about which: the tech tree shows the
     * whole matrix and marks the player's column, so pointing at it is the whole message.
     */
    void techTreeHasNews();

    /**
     * The master refused to build this item type where the player placed it (the spot is not free for
     * it). The builder never moves, so the player has to be told and the quest tip must not go on
     * saying "On the way".
     */
    void buildRejected(int itemTypeId);

    /**
     * The player had no Harvester and no Razarion for one: the server gave him this unit.
     */
    void unitGiven(int itemTypeId);

    /**
     * Neither a Builder nor a Factory is left, the base can never be built up again: offer a new one.
     * False takes the offer back.
     */
    void offerNewBase(boolean offer);

    void clean();
}
