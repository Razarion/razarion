package com.btxtech.shared.gameengine;

/**
 * Created by Beat
 * 04.01.2017.
 */
public class GameEngineControlPackage {
    public enum Command {
        // System
        LOADED,
        INITIALIZE,
        INITIALIZE_WARM,
        INITIALIZED,
        INITIALISING_FAILED,
        START,
        /** Opens the game connection of a SLAVE while the rest of the start is still running - see GameEngineWorker#preconnect. */
        PRECONNECT,
        STOP_REQUEST,
        STOP_RESPONSE,
        TICK_UPDATE_REQUEST,
        TICK_UPDATE_RESPONSE,
        TICK_UPDATE_RESPONSE_FAIL,
        CONNECTION_LOST,
        INITIAL_SLAVE_SYNCHRONIZED,
        INITIAL_SLAVE_SYNCHRONIZED_NO_BASE, // Marshaller can not handle null value
        // Commands
        COMMAND_ATTACK,
        COMMAND_FINALIZE_BUILD,
        COMMAND_BUILD,
        COMMAND_FABRICATE,
        COMMAND_CANCEL_FACTORY_QUEUE,
        COMMAND_HARVEST,
        COMMAND_MOVE,
        COMMAND_MOVE_ACK,
        COMMAND_PICK_BOX,
        COMMAND_LOAD_CONTAINER,
        COMMAND_UNLOAD_CONTAINER,
        // Resources
        CREATE_RESOURCES,
        RESOURCE_CREATED,
        RESOURCE_DELETED,
        // Energy
        ENERGY_CHANGED,
        // The own factories that stand still for lack of Razarion: their ids, comma separated ("" for none)
        FACTORY_WAITING_FOR_RAZARION,
        // Base
        CREATE_HUMAN_BASE_WITH_BASE_ITEM,
        BASE_CREATED,
        BASE_DELETED,
        BASE_UPDATED,
        USE_INVENTORY_ITEM,
        UPDATE_LEVEL,
        // Base items
        SYNC_ITEM_START_SPAWNED,
        @Deprecated
        SYNC_ITEM_IDLE,
        // Boxes
        CREATE_BOXES,
        BOX_CREATED,
        BOX_DELETED,
        BOX_PICKED,
        // Quest
        ACTIVATE_QUEST,
        QUEST_PASSED,
        QUEST_PROGRESS,
        // Projectile
        PROJECTILE_FIRED,
        PROJECTILE_DETONATION,
        // Terrain
        TERRAIN_TILE_REQUEST,
        TERRAIN_TILE_RESPONSE,
        // Editor terrain-type overlay: on-demand per-tile passability ordinals
        TERRAIN_TYPE_ORDINALS_REQUEST,
        TERRAIN_TYPE_ORDINALS_RESPONSE,
        // Cockpit
        SELL_ITEMS,
        SURRENDER_BASE,
        // Diagnostics: the worker has its own console, which no one ever sees. Warnings and errors
        // are forwarded to the client, which does have a console that reaches the server log.
        WORKER_LOG
    }

    private final Command command;
    private final Object[] data;

    public GameEngineControlPackage(Command command, Object... data) {
        this.command = command;
        this.data = data;
    }

    public Command getCommand() {
        return command;
    }

    public Object getSingleData() {
        return data[0];
    }

    public Object getData(int index) {
        return data[index];
    }
}
