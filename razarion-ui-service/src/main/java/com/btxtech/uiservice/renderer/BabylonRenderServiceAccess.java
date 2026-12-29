package com.btxtech.uiservice.renderer;

import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.BoxItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.ResourceItemType;
import com.btxtech.shared.gameengine.planet.terrain.TerrainTile;
import com.btxtech.uiservice.Diplomacy;
public interface BabylonRenderServiceAccess {
    BabylonTerrainTile createTerrainTile(TerrainTile terrainTile);

    BabylonBaseItem createBabylonBaseItem(int id, BaseItemType baseItemType, int baseId, Diplomacy diplomacy, String userName);

    void startSpawn(Integer particleSystemId, Integer spawnAudioId, double x, double y, double z);

    BabylonResourceItem createBabylonResourceItem(int id, ResourceItemType baseItemType);

    /** A resource is deleted, on or off the screen. Also called for every resource on a reconnect. */
    void onResourceDepleted(double x, double y, double radius);

    BabylonBoxItem createBabylonBoxItem(int id, BoxItemType boxItemType);

    void setViewFieldCenter(double x, double y);

    void runRenderer();

    void showOutOfViewMarker(MarkerConfig markerConfig, double angle);

    void showPlaceMarker(PlaceConfig placeConfig, MarkerConfig markerConfig);

    void disposeOutOfViewItem(int id);

    /**
     * Notifies the renderer that a game-engine simulation tick was applied (fires every tick,
     * ~100ms, even when nothing moved). Feeds the F8 perf overlay's authoritative tick-rate curve.
     *
     * @param clientTickMs main-thread time (ms) spent applying this tick
     */
    void onGameEngineTick(double clientTickMs);

    /**
     * Something went wrong inside the running engine, in a way the player can see but no log can
     * reach. Reported to the server, not to a console: on a phone in an in-app browser there is no
     * console, and three separate defects went undiagnosed for days behind exactly that.
     */
    void reportEngineError(String reason);

    /**
     * A point the start passed through, once per session, so its absence can be read.
     * <p>
     * The startup tasks stop at RUN_GAME, and everything between that and the player being asked
     * to place a base is unmeasured. Five sessions a day report a wholly successful start and are
     * never shown the placer: every startup task complete, no engine error, no difference from a
     * session that works. They cannot be told apart from a session whose scene chain never ran,
     * because both look like nothing at all.
     *
     * @param stage  what was reached, e.g. GAME_START or SCENE_FIRST
     * @param detail the circumstance that matters for that stage, or null
     */
    void reportStartupStage(String stage, String detail);

    /**
     * Reports terrain-tile timing to the F8 perf overlay: how long the worker took to generate the
     * tile, and how long the main thread took to build its Babylon mesh (the part that can stutter
     * while scrolling into new terrain).
     */
    void onTerrainTileBuilt(double workerMs, double clientMs);
}
