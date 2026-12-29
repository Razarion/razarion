package com.btxtech.worker;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.I18nString;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.datatypes.Uint16ArrayEmu;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.datatypes.Vertex;
import com.btxtech.shared.dto.GroundConfig;
import com.btxtech.shared.dto.InitialSlaveSyncItemInfo;
import com.btxtech.shared.dto.TerrainObjectConfig;
import com.btxtech.shared.dto.UseInventoryItem;
import com.btxtech.shared.gameengine.GameEngineControlPackage;
import com.btxtech.shared.gameengine.datatypes.BoxContent;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.InventoryArtifact;
import com.btxtech.shared.gameengine.datatypes.InventoryArtifactCount;
import com.btxtech.shared.gameengine.datatypes.InventoryItem;
import com.btxtech.shared.gameengine.datatypes.Rareness;
import com.btxtech.shared.gameengine.datatypes.command.BaseCommand;
import com.btxtech.shared.gameengine.datatypes.command.PathToDestinationCommand;
import com.btxtech.shared.gameengine.datatypes.command.AttackCommand;
import com.btxtech.shared.gameengine.datatypes.command.BuilderCommand;
import com.btxtech.shared.gameengine.datatypes.command.BuilderFinalizeCommand;
import com.btxtech.shared.gameengine.datatypes.command.FactoryCancelQueueCommand;
import com.btxtech.shared.gameengine.datatypes.command.FactoryCommand;
import com.btxtech.shared.gameengine.datatypes.command.HarvestCommand;
import com.btxtech.shared.gameengine.datatypes.command.LoadContainerCommand;
import com.btxtech.shared.gameengine.datatypes.command.MoveCommand;
import com.btxtech.shared.gameengine.datatypes.command.PickupBoxCommand;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.datatypes.command.UnloadContainerCommand;
import com.btxtech.shared.gameengine.datatypes.config.LevelConfig;
import com.btxtech.shared.gameengine.datatypes.config.LevelUnlockConfig;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import com.btxtech.shared.gameengine.datatypes.config.StaticGameConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.BoxItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.BoxItemTypePossibility;
import com.btxtech.shared.gameengine.datatypes.itemtype.BuilderType;
import com.btxtech.shared.gameengine.datatypes.itemtype.ConsumerType;
import com.btxtech.shared.gameengine.datatypes.itemtype.DemolitionStepEffect;
import com.btxtech.shared.gameengine.datatypes.itemtype.FactoryType;
import com.btxtech.shared.gameengine.datatypes.itemtype.GeneratorType;
import com.btxtech.shared.gameengine.datatypes.itemtype.HarvesterType;
import com.btxtech.shared.gameengine.datatypes.itemtype.HouseType;
import com.btxtech.shared.gameengine.datatypes.itemtype.ItemContainerType;
import com.btxtech.shared.gameengine.datatypes.itemtype.PhysicalAreaConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.ResourceItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.SpecialType;
import com.btxtech.shared.gameengine.datatypes.itemtype.AudioItemConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.WeaponKind;
import com.btxtech.shared.gameengine.datatypes.itemtype.WeaponType;
import com.btxtech.shared.gameengine.datatypes.packets.PlayerBaseInfo;
import com.btxtech.shared.gameengine.datatypes.packets.ProjectileFiredInfo;
import com.btxtech.shared.gameengine.datatypes.packets.QuestProgressInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBaseItemInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBoxItemInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncItemDeletedInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncItemSpawnStart;
import com.btxtech.shared.gameengine.datatypes.packets.SyncPhysicalAreaInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncResourceItemInfo;
import com.btxtech.shared.gameengine.datatypes.packets.TickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.IntIntMap;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeDecimalPosition;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeSimpleSyncBaseItemTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeSyncBaseItemTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.PlayerBaseDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.SyncBoxItemSimpleDto;
import com.btxtech.shared.gameengine.datatypes.workerdto.SyncResourceItemSimpleDto;
import com.btxtech.shared.gameengine.planet.terrain.BabylonDecal;
import com.btxtech.shared.gameengine.planet.terrain.BotGround;
import com.btxtech.shared.gameengine.planet.terrain.BotGroundSlopeBox;
import com.btxtech.shared.gameengine.planet.terrain.TerrainObjectModel;
import com.btxtech.shared.gameengine.planet.terrain.TerrainTile;
import com.btxtech.shared.gameengine.planet.terrain.TerrainTileObjectList;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.worker.jso.JsArray;
import com.btxtech.worker.jso.JsConsole;
import com.btxtech.worker.jso.JsJson;
import com.btxtech.worker.jso.JsObject;
import com.btxtech.worker.jso.JsUtils;
import com.btxtech.worker.jso.dto.JsNativeDecimalPosition;
import com.btxtech.worker.jso.dto.JsNativeSimpleSyncBaseItemTickInfo;
import com.btxtech.worker.jso.dto.JsNativeSyncBaseItemTickInfo;
import com.btxtech.worker.jso.dto.JsNativeTickInfo;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSObject;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;

/**
 * TeaVM implementation of WorkerMarshaller
 * Uses native JavaScript JSON.stringify/parse for serialization
 */
public final class TeaVMWorkerMarshaller {
    private static final int COMMAND_OFFSET = 0;
    private static final int DATA_OFFSET_0 = 1;
    private static final int DATA_OFFSET_1 = 2;
    private static final int DATA_OFFSET_2 = 3;
    private static final int DATA_OFFSET_3 = 4;
    private static final int DATA_OFFSET_4 = 5;
    private static final int DATA_OFFSET_5 = 6;

    private static final GameEngineControlPackage.Command[] COMMAND_LOOKUP = GameEngineControlPackage.Command.values();

    private TeaVMWorkerMarshaller() {
    }

    public static JsArray<Object> marshall(GameEngineControlPackage controlPackage) {
        JsArray<Object> array = JsArray.create();
        setArrayInt(array, COMMAND_OFFSET, controlPackage.getCommand().ordinal());

        switch (controlPackage.getCommand()) {
            // No data
            case LOADED:
            case STOP_REQUEST:
            case STOP_RESPONSE:
            case QUEST_PASSED:
            case TICK_UPDATE_REQUEST:
            case INITIALIZED:
            case TICK_UPDATE_RESPONSE_FAIL:
            case CONNECTION_LOST:
            case COMMAND_MOVE_ACK:
            case SURRENDER_BASE:
                break;
            case INITIAL_SLAVE_SYNCHRONIZED_NO_BASE:
                break;

            // Single JSON data
            case CREATE_RESOURCES:
            case RESOURCE_CREATED:
            case RESOURCE_DELETED:
            case CREATE_BOXES:
            case BOX_CREATED:
            case BOX_DELETED:
            case FACTORY_WAITING_FOR_RAZARION:
            case BOX_PICKED:
            case ACTIVATE_QUEST:
            case UPDATE_LEVEL:
            case INITIALISING_FAILED:
            case TERRAIN_TILE_REQUEST:
            case QUEST_PROGRESS:
            case SELL_ITEMS:
            case USE_INVENTORY_ITEM:
            case INITIAL_SLAVE_SYNCHRONIZED:
                setArrayString(array, DATA_OFFSET_0, toJson(controlPackage.getData(0)));
                break;
            case BASE_CREATED:
            case BASE_DELETED:
            case BASE_UPDATED:
                setArrayString(array, DATA_OFFSET_0, toJson(controlPackage.getData(0)));
                break;

            // Double JSON data
            case COMMAND_ATTACK:
            case COMMAND_FINALIZE_BUILD:
            case COMMAND_FABRICATE:
            case COMMAND_CANCEL_FACTORY_QUEUE:
            case COMMAND_HARVEST:
            case COMMAND_MOVE:
            case COMMAND_PICK_BOX:
            case COMMAND_LOAD_CONTAINER:
            case COMMAND_UNLOAD_CONTAINER:
            case PROJECTILE_DETONATION:
            case ENERGY_CHANGED:
                setArrayString(array, DATA_OFFSET_0, toJson(controlPackage.getData(0)));
                setArrayString(array, DATA_OFFSET_1, toJson(controlPackage.getData(1)));
                break;

            // Triple JSON data
            case PROJECTILE_FIRED:
                setArrayString(array, DATA_OFFSET_0, toJson(controlPackage.getData(0)));
                setArrayString(array, DATA_OFFSET_1, toJson(controlPackage.getData(1)));
                setArrayString(array, DATA_OFFSET_2, toJson(controlPackage.getData(2)));
                break;

            // Quadruple JSON data: builderId, position, toBeBuildTypeId, rallyPoint (rallyPoint nullable)
            case COMMAND_BUILD:
                setArrayString(array, DATA_OFFSET_0, toJson(controlPackage.getData(0)));
                setArrayString(array, DATA_OFFSET_1, toJson(controlPackage.getData(1)));
                setArrayString(array, DATA_OFFSET_2, toJson(controlPackage.getData(2)));
                setArrayString(array, DATA_OFFSET_3, toJson(controlPackage.getData(3)));
                break;

            case INITIALIZE_WARM:
                setArrayString(array, DATA_OFFSET_0, toJson(controlPackage.getData(0)));
                setArrayString(array, DATA_OFFSET_1, toJson(controlPackage.getData(1)));
                setArrayString(array, DATA_OFFSET_2, toJson(controlPackage.getData(2)));
                setArrayString(array, DATA_OFFSET_3, toJson(controlPackage.getData(3)));
                break;

            case CREATE_HUMAN_BASE_WITH_BASE_ITEM:
                setArrayString(array, DATA_OFFSET_0, toJson(controlPackage.getData(0)));
                setArrayString(array, DATA_OFFSET_1, toJson(controlPackage.getData(1)));
                setArrayString(array, DATA_OFFSET_2, toJson(controlPackage.getData(2)));
                setArrayString(array, DATA_OFFSET_3, toJson(controlPackage.getData(3)));
                setArrayString(array, DATA_OFFSET_4, toJson(controlPackage.getData(4)));
                break;

            // Multiple JSON data
            case INITIALIZE:
                setArrayString(array, DATA_OFFSET_0, toJson(controlPackage.getData(0)));
                setArrayString(array, DATA_OFFSET_1, toJson(controlPackage.getData(1)));
                setArrayString(array, DATA_OFFSET_2, toJson(controlPackage.getData(2)));
                setArrayString(array, DATA_OFFSET_3, toJson(controlPackage.getData(3)));
                setArrayString(array, DATA_OFFSET_4, toJson(controlPackage.getData(4)));
                setArrayString(array, DATA_OFFSET_5, toJson(controlPackage.getData(5)));
                break;

            // Native marshal terrain buffers
            case TERRAIN_TILE_RESPONSE:
                array.set(DATA_OFFSET_0, marshallTerrainTile((TerrainTile) controlPackage.getData(0)));
                setArrayString(array, DATA_OFFSET_1, toJson(controlPackage.getData(1))); // worker generation time (ms)
                break;

            // Editor terrain-type overlay: Index (JSON) + per-node ordinals (Uint8Array)
            case TERRAIN_TYPE_ORDINALS_RESPONSE:
                setArrayString(array, DATA_OFFSET_0, toJson(controlPackage.getData(0)));
                array.set(DATA_OFFSET_1, marshallTerrainTypeOrdinals((int[]) controlPackage.getData(1)));
                break;

            // NativeTickInfo - encode as flat TypedArrays for performance
            case TICK_UPDATE_RESPONSE:
                marshallTickInfoTypedArrays(array, (NativeTickInfo) controlPackage.getData(0));
                break;

            // NativeSyncBaseItemTickInfo - encode as TypedArrays with N=1
            case SYNC_ITEM_START_SPAWNED:
            case SYNC_ITEM_IDLE:
                marshallSingleItemTypedArrays(array, (NativeSyncBaseItemTickInfo) controlPackage.getData(0));
                break;

            case START:
                setArrayString(array, DATA_OFFSET_0, (String) controlPackage.getData(0));
                break;

            // Raw string, deliberately not routed through toJson(): this path carries the report of
            // a failure and must not depend on the machinery that may have caused it.
            case WORKER_LOG:
                setArrayString(array, DATA_OFFSET_0, (String) controlPackage.getData(0));
                break;

            default:
                throw new IllegalArgumentException("Unsupported command: " + controlPackage.getCommand());
        }
        return array;
    }

    public static GameEngineControlPackage deMarshall(JSObject javaScriptObject) {
        JsArray<Object> array = (JsArray<Object>) javaScriptObject;
        int commandOrdinal = getArrayInt(array, COMMAND_OFFSET);
        GameEngineControlPackage.Command command = COMMAND_LOOKUP[commandOrdinal];

        List<Object> data = new ArrayList<>();
        switch (command) {
            // No data
            case LOADED:
            case STOP_REQUEST:
            case STOP_RESPONSE:
            case QUEST_PASSED:
            case TICK_UPDATE_REQUEST:
            case INITIALIZED:
            case TICK_UPDATE_RESPONSE_FAIL:
            case CONNECTION_LOST:
            case INITIAL_SLAVE_SYNCHRONIZED_NO_BASE:
            case COMMAND_MOVE_ACK:
            case SURRENDER_BASE:
                break;

            case INITIALIZE:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), StaticGameConfig.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), PlanetConfig.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_2), UserContext.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_3), GameEngineMode.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_4), String.class));
                // Where the player will be looking, or null. Decides which corner of the height
                // map has to be there before the game may start.
                data.add(fromJson(getArrayString(array, DATA_OFFSET_5), DecimalPosition.class));
                break;

            case INITIALIZE_WARM:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), PlanetConfig.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), UserContext.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_2), GameEngineMode.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_3), String.class));
                break;

            case INITIALISING_FAILED:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), String.class));
                break;

            case CREATE_RESOURCES:
            case CREATE_BOXES:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), List.class));
                break;

            case CREATE_HUMAN_BASE_WITH_BASE_ITEM:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), Integer.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), IntIntMap.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_2), String.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_3), String.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_4), DecimalPosition.class));
                break;

            case TICK_UPDATE_RESPONSE:
            case SYNC_ITEM_START_SPAWNED:
            case SYNC_ITEM_IDLE:
                data.add(array.get(DATA_OFFSET_0));
                break;

            case COMMAND_ATTACK:
            case COMMAND_FINALIZE_BUILD:
            case COMMAND_PICK_BOX:
            case COMMAND_LOAD_CONTAINER:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), IdsDto.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), Integer.class));
                break;

            case COMMAND_BUILD:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), Integer.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), DecimalPosition.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_2), Integer.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_3), DecimalPosition.class));
                break;

            case COMMAND_FABRICATE:
            case COMMAND_CANCEL_FACTORY_QUEUE:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), Integer.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), Integer.class));
                break;

            case COMMAND_HARVEST:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), IdsDto.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), Integer.class));
                break;

            case COMMAND_MOVE:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), IdsDto.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), DecimalPosition.class));
                break;

            case COMMAND_UNLOAD_CONTAINER:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), Integer.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), DecimalPosition.class));
                break;

            case RESOURCE_CREATED:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), SyncResourceItemSimpleDto.class));
                break;

            case RESOURCE_DELETED:
            case BOX_DELETED:
            case BASE_DELETED:
            case ACTIVATE_QUEST:
            case UPDATE_LEVEL:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), Integer.class));
                break;

            case ENERGY_CHANGED:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), Integer.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), Integer.class));
                break;

            case BASE_CREATED:
            case BASE_UPDATED:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), PlayerBaseDto.class));
                break;

            case USE_INVENTORY_ITEM:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), UseInventoryItem.class));
                break;

            case BOX_CREATED:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), SyncBoxItemSimpleDto.class));
                break;

            case BOX_PICKED:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), BoxContent.class));
                break;

            case PROJECTILE_FIRED:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), Integer.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), Integer.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_2), DecimalPosition.class));
                break;

            case PROJECTILE_DETONATION:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), Integer.class));
                data.add(fromJson(getArrayString(array, DATA_OFFSET_1), DecimalPosition.class));
                break;

            case TERRAIN_TILE_REQUEST:
            case TERRAIN_TYPE_ORDINALS_REQUEST:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), Index.class));
                break;

            case TERRAIN_TILE_RESPONSE:
                data.add(demarshallTerrainTile(array.get(DATA_OFFSET_0)));
                break;

            case QUEST_PROGRESS:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), QuestProgressInfo.class));
                break;

            case SELL_ITEMS:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), IdsDto.class));
                break;

            case INITIAL_SLAVE_SYNCHRONIZED:
                data.add(fromJson(getArrayString(array, DATA_OFFSET_0), DecimalPosition.class));
                break;

            case START:
            case PRECONNECT:
                data.add(getArrayString(array, DATA_OFFSET_0));
                break;

            default:
                throw new IllegalArgumentException("Unsupported command: " + command);
        }

        return new GameEngineControlPackage(command, data.toArray());
    }

    public static String toJson(Object object) {
        if (object == null) {
            return "null";
        }
        try {
            // For JSObjects, use native JSON.stringify
            if (object instanceof JSObject) {
                return JsJson.stringify((JSObject) object);
            }

            // Handle primitive types
            if (object instanceof String) {
                return "\"" + escapeJson((String) object) + "\"";
            }
            if (object instanceof Number) {
                return object.toString();
            }
            if (object instanceof Boolean) {
                return object.toString();
            }
            if (object instanceof Enum) {
                return "\"" + ((Enum<?>) object).name() + "\"";
            }

            // For complex Java objects, convert to JsObject manually
            JsObject jsObj = javaToJsObject(object);
            if (jsObj != null) {
                return JsJson.stringify(jsObj);
            }

            JsConsole.warn("TeaVMWorkerMarshaller.toJson(): Unsupported type: " + object.getClass().getName());
            return "null";
        } catch (Throwable t) {
            JsConsole.error("TeaVMWorkerMarshaller.toJson() error for: " + object.getClass().getName() + " - " + t.getMessage());
            return "null";
        }
    }

    @SuppressWarnings("unchecked")
    public static <T> T fromJson(String json, Class<T> type) {
        if ("null".equals(json) || json == null || json.isEmpty()) {
            return null;
        }
        try {
            if (type == String.class) {
                // Remove surrounding quotes
                if (json.startsWith("\"") && json.endsWith("\"")) {
                    return (T) json.substring(1, json.length() - 1);
                }
                return (T) json;
            }
            if (type == Integer.class) {
                return (T) Integer.valueOf(json);
            }
            if (type == Double.class) {
                return (T) Double.valueOf(json);
            }
            if (type == Boolean.class) {
                return (T) Boolean.valueOf(json);
            }
            if (type == GameEngineMode.class) {
                String enumString = json.replace("\"", "");
                return (T) GameEngineMode.valueOf(enumString);
            }
            if (type == TerrainType.class) {
                String enumString = json.replace("\"", "");
                return (T) TerrainType.valueOf(enumString);
            }

            // For complex types, parse JSON and convert manually
            JSObject jsObj = JsJson.parse(json);
            return jsObjectToJava(jsObj, type);
        } catch (Throwable t) {
            JsConsole.error("TeaVMWorkerMarshaller.fromJson() error for type: " + type.getName() + " json: " + truncateForLog(json) + " - " + t.getMessage());
            return null;
        }
    }

    private static String truncateForLog(String s) {
        if (s == null) return "null";
        if (s.length() <= 100) return s;
        return s.substring(0, 100) + "...";
    }

    // Helper methods for array manipulation
    @JSBody(params = {"array", "index", "value"}, script = "array[index] = value;")
    private static native void setArrayString(JsArray<Object> array, int index, String value);

    @JSBody(params = {"array", "index", "value"}, script = "array[index] = value;")
    private static native void setArrayInt(JsArray<Object> array, int index, int value);

    @JSBody(params = {"array", "index"}, script = "return array[index];")
    private static native String getArrayString(JsArray<Object> array, int index);

    @JSBody(params = {"array", "index"}, script = "return array[index] | 0;")
    private static native int getArrayInt(JsArray<Object> array, int index);

    private static String escapeJson(String str) {
        return str.replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\n", "\\n")
                .replace("\r", "\\r")
                .replace("\t", "\\t");
    }

    // Safe creation of DecimalPosition with NaN/Infinite validation
    // Uses fallback value (0, 0) for invalid values to keep the system functional
    private static DecimalPosition safeDecimalPosition(JsObject posObj) {
        if (posObj == null || JsUtils.isNullOrUndefined((JSObject) posObj)) {
            return null;
        }
        // Use JavaScript-side safe getter to handle undefined/NaN at the JS level
        double x = safeGetDouble(posObj, "x");
        double y = safeGetDouble(posObj, "y");
        // Additional Java-side validation using x != x idiom (always true for NaN)
        // This catches any NaN that might slip through
        if (isInvalidDouble(x)) {
            x = 0;
        }
        if (isInvalidDouble(y)) {
            y = 0;
        }
        return new DecimalPosition(x, y);
    }

    // Check if double is invalid (NaN or Infinite) using multiple methods for robustness
    private static boolean isInvalidDouble(double value) {
        // x != x is true only for NaN (more reliable than Double.isNaN in some JS runtimes)
        return value != value || Double.isNaN(value) || Double.isInfinite(value);
    }

    // JavaScript-side safe getter that returns 0 for undefined/null/NaN
    @JSBody(params = {"obj", "key"}, script =
            "var val = obj[key];" +
                    "if (val === undefined || val === null || Number.isNaN(val)) return 0;" +
                    "return val;")
    private static native double safeGetDouble(JsObject obj, String key);

    @JSBody(params = {"obj"}, script = "console.log('[DEBUG] Object keys:', Object.keys(obj), 'Object:', JSON.stringify(obj).substring(0, 200));")
    private static native void debugLogObjectKeys(JSObject obj);

    // Push a primitive int to a JS array (avoids TeaVM boxing to object)
    @JSBody(params = {"array", "value"}, script = "array.push(value);")
    private static native void pushInt(JsArray<Object> array, int value);

    // Safe creation of Vertex with NaN/Infinite validation
    // Uses fallback value (0) for invalid values to keep the system functional
    private static Vertex safeVertex(JsObject posObj) {
        if (posObj == null || JsUtils.isNullOrUndefined((JSObject) posObj)) {
            return null;
        }
        // Use JavaScript-side safe getter to handle undefined/NaN at the JS level
        double x = safeGetDouble(posObj, "x");
        double y = safeGetDouble(posObj, "y");
        double z = safeGetDouble(posObj, "z");
        // Additional Java-side validation
        if (isInvalidDouble(x)) {
            x = 0;
        }
        if (isInvalidDouble(y)) {
            y = 0;
        }
        if (isInvalidDouble(z)) {
            z = 0;
        }
        return new Vertex(x, y, z);
    }

    // TerrainTile marshalling
    private static JSObject marshallTerrainTile(TerrainTile terrainTile) {
        JsArray<Object> array = JsArray.create();

        // Index
        JsArray<Object> indexArray = JsArray.create();
        indexArray.push(terrainTile.getIndex().getX());
        indexArray.push(terrainTile.getIndex().getY());
        array.push(indexArray);

        // Ground config ID
        array.push(terrainTile.getGroundConfigId());

        // Babylon decals
        array.push(marshallBabylonDecals(terrainTile.getBabylonDecals()));

        // Ground height map
        array.push((JSObject) terrainTile.getGroundHeightMap());

        // Terrain tile object lists
        array.push(marshallTerrainTileObjectList(terrainTile.getTerrainTileObjectLists()));

        // Bot grounds
        array.push(marshallBotGrounds(terrainTile.getBotGrounds()));

        // Ground relief (null when not computed) - last, so the indices above stay as they were
        array.push((JSObject) terrainTile.getGroundRelief());

        // [7] Blocked-node mask of the terrain objects (Uint8Array or null) - after the relief, so the indices above stay
        array.push(marshallBytes(terrainTile.getBlockedNodeMask()));

        return array;
    }

    private static JSObject marshallBytes(byte[] bytes) {
        if (bytes == null) {
            return null;
        }
        JSObject typedArray = createUint8Array(bytes.length);
        for (int i = 0; i < bytes.length; i++) {
            setUint8(typedArray, i, bytes[i] & 0xFF);
        }
        return typedArray;
    }

    private static JSObject marshallTerrainTypeOrdinals(int[] terrainTypeOrdinals) {
        if (terrainTypeOrdinals == null) {
            return null;
        }
        JSObject typedArray = createUint8Array(terrainTypeOrdinals.length);
        for (int i = 0; i < terrainTypeOrdinals.length; i++) {
            setUint8(typedArray, i, terrainTypeOrdinals[i]);
        }
        return typedArray;
    }

    private static JSObject marshallBabylonDecals(BabylonDecal[] babylonDecals) {
        JsArray<Object> result = JsArray.create();
        if (babylonDecals != null) {
            for (BabylonDecal decal : babylonDecals) {
                JsObject obj = JsObject.create();
                obj.set("babylonMaterialId", decal.babylonMaterialId);
                obj.set("xPos", decal.xPos);
                obj.set("yPos", decal.yPos);
                obj.set("xSize", decal.xSize);
                obj.set("ySize", decal.ySize);
                result.push(obj);
            }
        }
        return result;
    }

    private static JSObject marshallBotGrounds(BotGround[] botGrounds) {
        JsArray<Object> result = JsArray.create();
        if (botGrounds != null) {
            for (BotGround botGround : botGrounds) {
                if (botGround == null) {
                    continue;
                }
                // Marshal positions and skip bot grounds with no valid positions
                JSObject positionsArray = marshallDecimalPositions(botGround.positions);
                JsArray<Object> posArr = (JsArray<Object>) positionsArray;
                if (posArr.getLength() == 0) {
                    continue;
                }
                JsObject obj = JsObject.create();
                obj.set("height", botGround.height);
                obj.set("positions", positionsArray);
                obj.set("botGroundSlopeBoxes", marshallBotGroundSlopeBoxes(botGround.botGroundSlopeBoxes));
                result.push(obj);
            }
        }
        return result;
    }

    private static JSObject marshallDecimalPositions(DecimalPosition[] positions) {
        JsArray<Object> result = JsArray.create();
        if (positions != null) {
            for (DecimalPosition pos : positions) {
                // Skip null positions and those with invalid values
                if (pos == null) {
                    continue;
                }
                double x = pos.getX();
                double y = pos.getY();
                if (Double.isNaN(x) || Double.isNaN(y) || Double.isInfinite(x) || Double.isInfinite(y)) {
                    continue;
                }
                JsObject obj = JsObject.create();
                obj.set("x", x);
                obj.set("y", y);
                result.push(obj);
            }
        }
        return result;
    }

    private static JSObject marshallBotGroundSlopeBoxes(BotGroundSlopeBox[] boxes) {
        JsArray<Object> result = JsArray.create();
        if (boxes != null) {
            for (BotGroundSlopeBox box : boxes) {
                JsObject obj = JsObject.create();
                obj.set("xPos", box.xPos);
                obj.set("yPos", box.yPos);
                obj.set("height", box.height);
                obj.set("yRot", box.yRot);
                obj.set("zRot", box.zRot);
                result.push(obj);
            }
        }
        return result;
    }

    private static JSObject marshallTerrainTileObjectList(TerrainTileObjectList[] lists) {
        JsArray<Object> result = JsArray.create();
        if (lists != null) {
            for (TerrainTileObjectList list : lists) {
                TerrainObjectModel[] models = list.getTerrainObjectModels();
                // Skip lists with no models to avoid null issues on client side
                if (models == null || models.length == 0) {
                    continue;
                }
                JsObject obj = JsObject.create();
                obj.set("terrainObjectConfigId", list.getTerrainObjectConfigId());
                obj.set("terrainObjectModels", marshallTerrainObjectModels(models));
                result.push(obj);
            }
        }
        return result;
    }

    private static JSObject marshallTerrainObjectModels(TerrainObjectModel[] models) {
        JsArray<Object> result = JsArray.create();
        if (models != null) {
            for (TerrainObjectModel model : models) {
                if (model == null) {
                    continue;
                }
                // Position is required - skip model if position is null or invalid
                JSObject positionArray = vertexToArray(model.position);
                if (positionArray == null) {
                    continue;
                }
                JsObject obj = JsObject.create();
                obj.set("terrainObjectId", model.terrainObjectId);
                obj.set("position", positionArray);
                obj.set("scale", vertexToArray(model.scale));
                obj.set("rotation", vertexToArray(model.rotation));
                result.push(obj);
            }
        }
        return result;
    }

    private static JSObject vertexToArray(Vertex vertex) {
        if (vertex == null) {
            return null;
        }
        double x = vertex.getX();
        double y = vertex.getY();
        double z = vertex.getZ();
        // Return null if any value is NaN or infinite
        if (Double.isNaN(x) || Double.isNaN(y) || Double.isNaN(z) ||
                Double.isInfinite(x) || Double.isInfinite(y) || Double.isInfinite(z)) {
            return null;
        }
        JsArray<Object> array = JsArray.create();
        array.push(x);
        array.push(y);
        array.push(z);
        return array;
    }

    // TerrainTile demarshalling
    private static TerrainTile demarshallTerrainTile(Object data) {
        JsArray<Object> array = (JsArray<Object>) data;
        TerrainTile terrainTile = new TerrainTile();

        // Index
        JsArray<Object> indexArray = (JsArray<Object>) array.get(0);
        int indexX = JsUtils.asInt((JSObject) indexArray.get(0));
        int indexY = JsUtils.asInt((JSObject) indexArray.get(1));
        terrainTile.setIndex(new Index(indexX, indexY));

        // Ground config ID
        terrainTile.setGroundConfigId(JsUtils.asInt((JSObject) array.get(1)));

        // Babylon decals
        terrainTile.setBabylonDecals(demarshallBabylonDecals(array.get(2)));

        // Ground height map - pass through as is (cast via @JSBody)
        terrainTile.setGroundHeightMap(toUint16ArrayEmu(array.get(3)));

        // Terrain tile object lists
        terrainTile.setTerrainTileObjectLists(demarshallTerrainTileObjectLists(array.get(4)));

        // Bot grounds
        terrainTile.setBotGrounds(demarshallBotGrounds(array.get(5)));

        // Ground relief
        if (array.getLength() > 6 && array.get(6) != null) {
            terrainTile.setGroundRelief(toUint16ArrayEmu(array.get(6)));
        }

        return terrainTile;
    }

    private static BabylonDecal[] demarshallBabylonDecals(Object data) {
        if (JsUtils.isNullOrUndefined((JSObject) data)) {
            return null;
        }
        JsArray<Object> array = (JsArray<Object>) data;
        int length = array.getLength();
        if (length == 0) {
            return null;
        }
        BabylonDecal[] result = new BabylonDecal[length];
        for (int i = 0; i < length; i++) {
            JsObject obj = (JsObject) array.get(i);
            BabylonDecal decal = new BabylonDecal();
            decal.babylonMaterialId = obj.getInt("babylonMaterialId");
            decal.xPos = obj.getDouble("xPos");
            decal.yPos = obj.getDouble("yPos");
            decal.xSize = obj.getDouble("xSize");
            decal.ySize = obj.getDouble("ySize");
            result[i] = decal;
        }
        return result;
    }

    private static BotGround[] demarshallBotGrounds(Object data) {
        if (JsUtils.isNullOrUndefined((JSObject) data)) {
            return null;
        }
        JsArray<Object> array = (JsArray<Object>) data;
        int length = array.getLength();
        if (length == 0) {
            return null;
        }
        BotGround[] result = new BotGround[length];
        for (int i = 0; i < length; i++) {
            JsObject obj = (JsObject) array.get(i);
            BotGround botGround = new BotGround();
            botGround.height = obj.getDouble("height");
            botGround.positions = demarshallDecimalPositions(obj.get("positions"));
            botGround.botGroundSlopeBoxes = demarshallBotGroundSlopeBoxes(obj.get("botGroundSlopeBoxes"));
            result[i] = botGround;
        }
        return result;
    }

    private static DecimalPosition[] demarshallDecimalPositions(JSObject data) {
        if (JsUtils.isNullOrUndefined(data)) {
            return null;
        }
        JsArray<Object> array = (JsArray<Object>) data;
        int length = array.getLength();
        if (length == 0) {
            return null;
        }
        java.util.List<DecimalPosition> validPositions = new java.util.ArrayList<>();
        for (int i = 0; i < length; i++) {
            JsObject obj = (JsObject) array.get(i);
            if (obj == null || JsUtils.isNullOrUndefined((JSObject) obj)) {
                continue;
            }
            // Use JavaScript-side safe getter to handle undefined/NaN at the JS level
            double x = safeGetDouble(obj, "x");
            double y = safeGetDouble(obj, "y");
            // Skip invalid values (using robust NaN check)
            if (isInvalidDouble(x) || isInvalidDouble(y)) {
                continue;
            }
            validPositions.add(new DecimalPosition(x, y));
        }
        if (validPositions.isEmpty()) {
            return null;
        }
        return validPositions.toArray(new DecimalPosition[0]);
    }

    private static BotGroundSlopeBox[] demarshallBotGroundSlopeBoxes(JSObject data) {
        if (JsUtils.isNullOrUndefined(data)) {
            return null;
        }
        JsArray<Object> array = (JsArray<Object>) data;
        int length = array.getLength();
        if (length == 0) {
            return null;
        }
        BotGroundSlopeBox[] result = new BotGroundSlopeBox[length];
        for (int i = 0; i < length; i++) {
            JsObject obj = (JsObject) array.get(i);
            BotGroundSlopeBox box = new BotGroundSlopeBox();
            box.xPos = obj.getDouble("xPos");
            box.yPos = obj.getDouble("yPos");
            box.height = obj.getDouble("height");
            box.yRot = obj.getDouble("yRot");
            box.zRot = obj.getDouble("zRot");
            result[i] = box;
        }
        return result;
    }

    private static TerrainTileObjectList[] demarshallTerrainTileObjectLists(Object data) {
        if (JsUtils.isNullOrUndefined((JSObject) data)) {
            return null;
        }
        JsArray<Object> array = (JsArray<Object>) data;
        int length = array.getLength();
        if (length == 0) {
            return null;
        }
        TerrainTileObjectList[] result = new TerrainTileObjectList[length];
        for (int i = 0; i < length; i++) {
            JsObject obj = (JsObject) array.get(i);
            TerrainTileObjectList list = new TerrainTileObjectList();
            list.setTerrainObjectConfigId(obj.getInt("terrainObjectConfigId"));
            list.setTerrainObjectModels(demarshallTerrainObjectModels(obj.get("terrainObjectModels")));
            result[i] = list;
        }
        return result;
    }

    private static TerrainObjectModel[] demarshallTerrainObjectModels(JSObject data) {
        if (JsUtils.isNullOrUndefined(data)) {
            return null;
        }
        JsArray<Object> array = (JsArray<Object>) data;
        int length = array.getLength();
        if (length == 0) {
            return null;
        }
        TerrainObjectModel[] result = new TerrainObjectModel[length];
        for (int i = 0; i < length; i++) {
            JsObject obj = (JsObject) array.get(i);
            TerrainObjectModel model = new TerrainObjectModel();
            model.terrainObjectId = obj.getInt("terrainObjectId");
            model.position = arrayToVertex(obj.get("position"));
            model.scale = arrayToVertex(obj.get("scale"));
            model.rotation = arrayToVertex(obj.get("rotation"));
            result[i] = model;
        }
        return result;
    }

    private static Vertex arrayToVertex(JSObject data) {
        if (JsUtils.isNullOrUndefined(data)) {
            return null;
        }
        JsArray<Object> array = (JsArray<Object>) data;
        double x = JsUtils.asDouble((JSObject) array.get(0));
        double y = JsUtils.asDouble((JSObject) array.get(1));
        double z = JsUtils.asDouble((JSObject) array.get(2));
        // Return null if any value is invalid
        if (Double.isNaN(x) || Double.isNaN(y) || Double.isNaN(z) ||
                Double.isInfinite(x) || Double.isInfinite(y) || Double.isInfinite(z)) {
            return null;
        }
        return new Vertex(x, y, z);
    }

    // Conversion helpers for Java objects to/from JsObject
    // These are simplified implementations - in production, use proper reflection or code generation

    private static JsObject objectToJsObject(Object obj) {
        // Simplified implementation - handle common types
        // In a full implementation, this would use reflection or generated mappers
        JsObject result = JsObject.create();

        if (obj instanceof DecimalPosition) {
            DecimalPosition pos = (DecimalPosition) obj;
            result.set("x", pos.getX());
            result.set("y", pos.getY());
        } else if (obj instanceof Index) {
            Index idx = (Index) obj;
            result.set("x", idx.getX());
            result.set("y", idx.getY());
        } else if (obj instanceof Vertex) {
            Vertex v = (Vertex) obj;
            result.set("x", v.getX());
            result.set("y", v.getY());
            result.set("z", v.getZ());
        }
        // Add more type mappings as needed

        return result;
    }

    @SuppressWarnings("unchecked")
    private static <T> T jsObjectToJava(JSObject jsObj, Class<T> type) {
        if (JsUtils.isNullOrUndefined(jsObj)) {
            return null;
        }

        JsObject obj = (JsObject) jsObj;

        // Simple types - use safeDecimalPosition/safeVertex for validation with fallback
        if (type == DecimalPosition.class) {
            return (T) safeDecimalPosition(obj);
        }
        if (type == Index.class) {
            return (T) new Index(obj.getInt("x"), obj.getInt("y"));
        }
        if (type == Vertex.class) {
            return (T) safeVertex(obj);
        }

        // Worker DTOs
        if (type == IdsDto.class) {
            return (T) convertIdsDto(obj);
        }
        if (type == IntIntMap.class) {
            return (T) convertIntIntMap(obj);
        }
        if (type == PlayerBaseDto.class) {
            return (T) convertPlayerBaseDto(obj);
        }
        if (type == SyncResourceItemSimpleDto.class) {
            return (T) convertSyncResourceItemSimpleDto(obj);
        }
        if (type == SyncBoxItemSimpleDto.class) {
            return (T) convertSyncBoxItemSimpleDto(obj);
        }
        if (type == BoxContent.class) {
            return (T) convertBoxContent(obj);
        }
        if (type == QuestProgressInfo.class) {
            return (T) convertQuestProgressInfo(obj);
        }
        if (type == UseInventoryItem.class) {
            return (T) convertUseInventoryItem(obj);
        }

        // Packet types for server communication
        if (type == TickInfo.class) {
            return (T) convertTickInfo(obj);
        }
        if (type == InitialSlaveSyncItemInfo.class) {
            return (T) convertInitialSlaveSyncItemInfo(obj);
        }
        if (type == SyncBaseItemInfo.class) {
            return (T) convertSyncBaseItemInfo(obj);
        }
        if (type == PlayerBaseInfo.class) {
            return (T) convertPlayerBaseInfo(obj);
        }
        if (type == SyncResourceItemInfo.class) {
            return (T) convertSyncResourceItemInfo(obj);
        }
        if (type == SyncBoxItemInfo.class) {
            return (T) convertSyncBoxItemInfo(obj);
        }
        if (type == SyncPhysicalAreaInfo.class) {
            return (T) convertSyncPhysicalAreaInfo(obj);
        }
        if (type == SyncItemDeletedInfo.class) {
            return (T) convertSyncItemDeletedInfo(obj);
        }
        if (type == SyncItemSpawnStart.class) {
            return (T) convertSyncItemSpawnStart(obj);
        }
        if (type == ProjectileFiredInfo.class) {
            return (T) convertProjectileFiredInfo(obj);
        }

        // Command types (forwarded from server to other clients)
        if (type == MoveCommand.class) {
            return (T) convertMoveCommand(obj);
        }
        if (type == AttackCommand.class) {
            return (T) convertAttackCommand(obj);
        }
        if (type == BuilderCommand.class) {
            return (T) convertBuilderCommand(obj);
        }
        if (type == BuilderFinalizeCommand.class) {
            return (T) convertBuilderFinalizeCommand(obj);
        }
        if (type == HarvestCommand.class) {
            return (T) convertHarvestCommand(obj);
        }
        if (type == FactoryCommand.class) {
            return (T) convertFactoryCommand(obj);
        }
        if (type == FactoryCancelQueueCommand.class) {
            return (T) convertFactoryCancelQueueCommand(obj);
        }
        if (type == LoadContainerCommand.class) {
            return (T) convertLoadContainerCommand(obj);
        }
        if (type == UnloadContainerCommand.class) {
            return (T) convertUnloadContainerCommand(obj);
        }
        if (type == PickupBoxCommand.class) {
            return (T) convertPickupBoxCommand(obj);
        }

        // Complex config types
        if (type == StaticGameConfig.class) {
            return (T) convertStaticGameConfig(obj);
        }
        if (type == PlanetConfig.class) {
            return (T) convertPlanetConfig(obj);
        }
        if (type == UserContext.class) {
            return (T) convertUserContext(obj);
        }

        // List type - requires special handling based on context
        if (type == List.class) {
            return (T) convertGenericList(obj);
        }

        JsConsole.warn("jsObjectToJava: Unsupported type: " + type.getName());
        return null;
    }

    // ============ Simple DTO converters ============

    private static IdsDto convertIdsDto(JsObject obj) {
        IdsDto dto = new IdsDto();
        JSObject idsArray = obj.get("ids");
        if (!JsUtils.isNullOrUndefined(idsArray)) {
            dto.setIds(convertIntegerList(idsArray));
        }
        return dto;
    }

    private static IntIntMap convertIntIntMap(JsObject obj) {
        IntIntMap dto = new IntIntMap();
        JSObject mapObj = obj.get("map");
        if (!JsUtils.isNullOrUndefined(mapObj)) {
            dto.setMap(convertIntIntMapObject(mapObj));
        }
        return dto;
    }

    private static PlayerBaseDto convertPlayerBaseDto(JsObject obj) {
        PlayerBaseDto dto = new PlayerBaseDto();
        dto.setBaseId(obj.getInt("baseId"));
        dto.setName(obj.getString("name"));
        String characterStr = obj.getString("character");
        if (characterStr != null && !characterStr.isEmpty()) {
            dto.setCharacter(com.btxtech.shared.gameengine.datatypes.Character.valueOf(characterStr));
        }
        dto.setUserId(obj.getString("userId"));
        dto.setBotId(obj.getNullableInt("botId"));
        // Read as a double because that is what a JS number is; epoch millis are far below 2^53,
        // so the value is exact.
        dto.setCreatedMillis((long) obj.getDouble("createdMillis"));
        return dto;
    }

    private static SyncResourceItemSimpleDto convertSyncResourceItemSimpleDto(JsObject obj) {
        SyncResourceItemSimpleDto dto = new SyncResourceItemSimpleDto();
        dto.setId(obj.getInt("id"));
        dto.setItemTypeId(obj.getInt("itemTypeId"));
        JSObject posObj = obj.get("position");
        if (!JsUtils.isNullOrUndefined(posObj)) {
            dto.setPosition(safeVertex((JsObject) posObj));
        }
        return dto;
    }

    private static SyncBoxItemSimpleDto convertSyncBoxItemSimpleDto(JsObject obj) {
        SyncBoxItemSimpleDto dto = new SyncBoxItemSimpleDto();
        dto.setId(obj.getInt("id"));
        dto.setItemTypeId(obj.getInt("itemTypeId"));
        JSObject posObj = obj.get("position");
        if (!JsUtils.isNullOrUndefined(posObj)) {
            dto.setPosition(safeVertex((JsObject) posObj));
        }
        return dto;
    }

    private static BoxContent convertBoxContent(JsObject obj) {
        BoxContent dto = new BoxContent();
        dto.setCrystals(obj.getInt("crystals"));
        JSObject itemsArr = obj.get("inventoryItems");
        if (!JsUtils.isNullOrUndefined(itemsArr)) {
            dto.setInventoryItems(convertInventoryItemList(itemsArr));
        }
        return dto;
    }

    private static QuestProgressInfo convertQuestProgressInfo(JsObject obj) {
        QuestProgressInfo dto = new QuestProgressInfo();
        dto.setCount(obj.getNullableInt("count"));
        dto.setSecondsRemaining(obj.getNullableInt("secondsRemaining"));
        dto.setBotBasesInformation(obj.getString("botBasesInformation"));
        JSObject typeCountObj = obj.get("typeCount");
        if (!JsUtils.isNullOrUndefined(typeCountObj)) {
            dto.setTypeCount(convertIntIntMapObject(typeCountObj));
        }
        return dto;
    }

    private static UseInventoryItem convertUseInventoryItem(JsObject obj) {
        UseInventoryItem dto = new UseInventoryItem();
        dto.setInventoryId(obj.getInt("inventoryId"));
        JSObject posArr = obj.get("positions");
        if (!JsUtils.isNullOrUndefined(posArr)) {
            dto.setPositions(convertDecimalPositionList(posArr));
        }
        return dto;
    }

    private static List<DecimalPosition> convertDecimalPositionList(JSObject arr) {
        List<DecimalPosition> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            JsObject posObj = (JsObject) jsArr.get(i);
            DecimalPosition pos = safeDecimalPosition(posObj);
            if (pos != null) {
                result.add(pos);
            }
        }
        return result;
    }

    // ============ Packet converters for server communication ============

    private static TickInfo convertTickInfo(JsObject obj) {
        TickInfo tickInfo = new TickInfo();
        tickInfo.setTickCount(obj.getDouble("tickCount"));
        JSObject syncBaseItemInfosArr = obj.get("syncBaseItemInfos");
        if (!JsUtils.isNullOrUndefined(syncBaseItemInfosArr)) {
            tickInfo.setSyncBaseItemInfos(convertSyncBaseItemInfoList(syncBaseItemInfosArr));
        }
        return tickInfo;
    }

    private static InitialSlaveSyncItemInfo convertInitialSlaveSyncItemInfo(JsObject obj) {
        InitialSlaveSyncItemInfo info = new InitialSlaveSyncItemInfo();
        info.setTickCount(obj.getDouble("tickCount"));
        info.setActualBaseId(obj.getNullableInt("actualBaseId"));

        JSObject syncBaseItemInfosArr = obj.get("syncBaseItemInfos");
        if (!JsUtils.isNullOrUndefined(syncBaseItemInfosArr)) {
            info.setSyncBaseItemInfos(convertSyncBaseItemInfoList(syncBaseItemInfosArr));
        }

        JSObject playerBaseInfosArr = obj.get("playerBaseInfos");
        if (!JsUtils.isNullOrUndefined(playerBaseInfosArr)) {
            info.setPlayerBaseInfos(convertPlayerBaseInfoList(playerBaseInfosArr));
        }

        JSObject syncResourceItemInfosArr = obj.get("syncResourceItemInfos");
        if (!JsUtils.isNullOrUndefined(syncResourceItemInfosArr)) {
            info.setSyncResourceItemInfos(convertSyncResourceItemInfoList(syncResourceItemInfosArr));
        }

        JSObject syncBoxItemInfosArr = obj.get("syncBoxItemInfos");
        if (!JsUtils.isNullOrUndefined(syncBoxItemInfosArr)) {
            info.setSyncBoxItemInfos(convertSyncBoxItemInfoList(syncBoxItemInfosArr));
        }

        return info;
    }

    private static List<SyncBaseItemInfo> convertSyncBaseItemInfoList(JSObject arr) {
        List<SyncBaseItemInfo> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            try {
                result.add(convertSyncBaseItemInfo((JsObject) jsArr.get(i)));
            } catch (Throwable t) {
                JsConsole.warn("convertSyncBaseItemInfoList: Failed to convert item at index " + i + ": " + t.getMessage());
            }
        }
        return result;
    }

    private static SyncBaseItemInfo convertSyncBaseItemInfo(JsObject obj) {
        SyncBaseItemInfo info = new SyncBaseItemInfo();
        info.setId(obj.getInt("id"));
        info.setItemTypeId(obj.getInt("itemTypeId"));
        info.setBaseId(obj.getInt("baseId"));
        info.setHealth(obj.getDouble("health"));
        info.setBuildup(obj.getDouble("buildup"));
        info.setReloadProgress(obj.getDouble("reloadProgress"));
        info.setSpawnProgress(obj.getDouble("spawnProgress"));

        JSObject syncPhysicalAreaInfoObj = obj.get("syncPhysicalAreaInfo");
        if (!JsUtils.isNullOrUndefined(syncPhysicalAreaInfoObj)) {
            info.setSyncPhysicalAreaInfo(convertSyncPhysicalAreaInfo((JsObject) syncPhysicalAreaInfoObj));
        }
        JSObject toBeBuildPositionObj = obj.get("toBeBuildPosition");
        if (!JsUtils.isNullOrUndefined(toBeBuildPositionObj)) {
            info.setToBeBuildPosition(safeDecimalPosition((JsObject) toBeBuildPositionObj));
        }
        info.setToBeBuiltTypeId(obj.getNullableInt("toBeBuiltTypeId"));
        info.setCurrentBuildup(obj.getNullableInt("currentBuildup"));
        info.setBuilderBuilding(obj.getNullableBoolean("builderBuilding"));
        info.setBuilderWaitingForRazarion(obj.getNullableBoolean("builderWaitingForRazarion"));
        info.setFactoryBuildupProgress(obj.getNullableDouble("factoryBuildupProgress"));
        info.setFactoryWaitingForRazarion(obj.getNullableBoolean("factoryWaitingForRazarion"));
        info.setTarget(obj.getNullableInt("target"));
        info.setFollowTarget(obj.getNullableBoolean("followTarget"));

        JSObject spawnPointObj = obj.get("spawnPoint");
        if (!JsUtils.isNullOrUndefined(spawnPointObj)) {
            info.setSpawnPoint(safeDecimalPosition((JsObject) spawnPointObj));
        }
        JSObject rallyPointObj = obj.get("rallyPoint");
        if (!JsUtils.isNullOrUndefined(rallyPointObj)) {
            info.setRallyPoint(safeDecimalPosition((JsObject) rallyPointObj));
        }
        JSObject containedItemsArr = obj.get("containedItems");
        if (!JsUtils.isNullOrUndefined(containedItemsArr)) {
            info.setContainedItems(convertIntegerList(containedItemsArr));
        }
        JSObject factoryBuildQueueArr = obj.get("factoryBuildQueue");
        if (!JsUtils.isNullOrUndefined(factoryBuildQueueArr)) {
            info.setFactoryBuildQueue(convertIntegerList(factoryBuildQueueArr));
        }
        info.setTargetContainer(obj.getNullableInt("targetContainer"));
        info.setContainedIn(obj.getNullableInt("containedIn"));

        JSObject unloadPosObj = obj.get("unloadPos");
        if (!JsUtils.isNullOrUndefined(unloadPosObj)) {
            info.setUnloadPos(safeDecimalPosition((JsObject) unloadPosObj));
        }
        info.setSyncBoxItemId(obj.getNullableInt("syncBoxItemId"));
        info.setTurretAngle(obj.getNullableDouble("turretAngle"));

        return info;
    }

    private static SyncPhysicalAreaInfo convertSyncPhysicalAreaInfo(JsObject obj) {
        SyncPhysicalAreaInfo info = new SyncPhysicalAreaInfo();
        JSObject positionObj = obj.get("position");
        if (!JsUtils.isNullOrUndefined(positionObj)) {
            info.setPosition(safeDecimalPosition((JsObject) positionObj));
        }
        info.setAngle(obj.getDouble("angle"));
        JSObject velocityObj = obj.get("velocity");
        if (!JsUtils.isNullOrUndefined(velocityObj)) {
            info.setVelocity(safeDecimalPosition((JsObject) velocityObj));
        }
        JSObject wayPositionsArr = obj.get("wayPositions");
        if (!JsUtils.isNullOrUndefined(wayPositionsArr)) {
            info.setWayPositions(convertDecimalPositionList(wayPositionsArr));
        }
        // Without it the worker re-derives the way point by distance and misses a retreat of the server
        info.setCurrentWayPointIndex(obj.getNullableInt("currentWayPointIndex"));
        // Was dropped here: the worker set every synced unit's desired move angle to 0
        Double desiredMoveAngle = obj.getNullableDouble("desiredMoveAngle");
        if (desiredMoveAngle != null) {
            info.setDesiredMoveAngle(desiredMoveAngle);
        }
        return info;
    }

    private static List<PlayerBaseInfo> convertPlayerBaseInfoList(JSObject arr) {
        List<PlayerBaseInfo> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            try {
                result.add(convertPlayerBaseInfo((JsObject) jsArr.get(i)));
            } catch (Throwable t) {
                JsConsole.warn("convertPlayerBaseInfoList: Failed to convert item at index " + i + ": " + t.getMessage());
            }
        }
        return result;
    }

    private static PlayerBaseInfo convertPlayerBaseInfo(JsObject obj) {
        PlayerBaseInfo info = new PlayerBaseInfo();
        info.setBaseId(obj.getInt("baseId"));
        info.setName(obj.getString("name"));
        String characterStr = obj.getString("character");
        if (characterStr != null && !characterStr.isEmpty()) {
            info.setCharacter(com.btxtech.shared.gameengine.datatypes.Character.valueOf(characterStr));
        }
        info.setResources(obj.getDouble("resources"));
        info.setUserId(obj.getString("userId"));
        info.setBotId(obj.getNullableInt("botId"));
        info.setCreatedMillis((long) obj.getDouble("createdMillis"));
        return info;
    }

    private static List<SyncResourceItemInfo> convertSyncResourceItemInfoList(JSObject arr) {
        List<SyncResourceItemInfo> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            try {
                result.add(convertSyncResourceItemInfo((JsObject) jsArr.get(i)));
            } catch (Throwable t) {
                JsConsole.warn("convertSyncResourceItemInfoList: Failed to convert item at index " + i + ": " + t.getMessage());
            }
        }
        return result;
    }

    private static SyncResourceItemInfo convertSyncResourceItemInfo(JsObject obj) {
        SyncResourceItemInfo info = new SyncResourceItemInfo();
        info.setId(obj.getInt("id"));
        info.setResourceItemTypeId(obj.getInt("resourceItemTypeId"));
        info.setAmount(obj.getDouble("amount"));
        JSObject syncPhysicalAreaInfoObj = obj.get("syncPhysicalAreaInfo");
        if (!JsUtils.isNullOrUndefined(syncPhysicalAreaInfoObj)) {
            info.setSyncPhysicalAreaInfo(convertSyncPhysicalAreaInfo((JsObject) syncPhysicalAreaInfoObj));
        }
        return info;
    }

    private static List<SyncBoxItemInfo> convertSyncBoxItemInfoList(JSObject arr) {
        List<SyncBoxItemInfo> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            try {
                result.add(convertSyncBoxItemInfo((JsObject) jsArr.get(i)));
            } catch (Throwable t) {
                JsConsole.warn("convertSyncBoxItemInfoList: Failed to convert item at index " + i + ": " + t.getMessage());
            }
        }
        return result;
    }

    private static SyncBoxItemInfo convertSyncBoxItemInfo(JsObject obj) {
        SyncBoxItemInfo info = new SyncBoxItemInfo();
        info.setId(obj.getInt("id"));
        info.setBoxItemTypeId(obj.getInt("boxItemTypeId"));
        JSObject syncPhysicalAreaInfoObj = obj.get("syncPhysicalAreaInfo");
        if (!JsUtils.isNullOrUndefined(syncPhysicalAreaInfoObj)) {
            info.setSyncPhysicalAreaInfo(convertSyncPhysicalAreaInfo((JsObject) syncPhysicalAreaInfoObj));
        }
        return info;
    }

    private static SyncItemDeletedInfo convertSyncItemDeletedInfo(JsObject obj) {
        SyncItemDeletedInfo info = new SyncItemDeletedInfo();
        info.setId(obj.getInt("id"));
        info.setExplode(obj.getBoolean("explode"));
        return info;
    }

    private static SyncItemSpawnStart convertSyncItemSpawnStart(JsObject obj) {
        SyncItemSpawnStart info = new SyncItemSpawnStart();
        info.setBaseItemTypeId(obj.getInt("baseItemTypeId"));
        JSObject positionObj = obj.get("position");
        if (!JsUtils.isNullOrUndefined(positionObj)) {
            info.setPosition(safeDecimalPosition((JsObject) positionObj));
        }
        return info;
    }

    private static ProjectileFiredInfo convertProjectileFiredInfo(JsObject obj) {
        ProjectileFiredInfo info = new ProjectileFiredInfo();
        info.setActorSyncBaseItemId(obj.getInt("actorSyncBaseItemId"));
        info.setTargetSyncBaseItemId(obj.getInt("targetSyncBaseItemId"));
        JSObject positionObj = obj.get("targetPosition");
        if (!JsUtils.isNullOrUndefined(positionObj)) {
            info.setTargetPosition(safeDecimalPosition((JsObject) positionObj));
        }
        return info;
    }

    // ============ Command converters (forwarded from server) ============

    private static void populateBaseCommand(BaseCommand cmd, JsObject obj) {
        cmd.setId(obj.getInt("id"));
        JSObject timeStampObj = obj.get("timeStamp");
        if (!JsUtils.isNullOrUndefined(timeStampObj)) {
            cmd.setTimeStamp(new Date((long) obj.getDouble("timeStamp")));
        }
    }

    private static SimplePath convertSimplePath(JsObject obj) {
        SimplePath path = new SimplePath();
        JSObject wayPositionsArr = obj.get("wayPositions");
        if (!JsUtils.isNullOrUndefined(wayPositionsArr)) {
            path.setWayPositions(convertDecimalPositionList(wayPositionsArr));
        }
        // setDestinationReachable AFTER setWayPositions (which forces it to true)
        path.setDestinationReachable(obj.getBoolean("destinationReachable"));
        JSObject altDestObj = obj.get("alternativeDestination");
        if (!JsUtils.isNullOrUndefined(altDestObj)) {
            path.setAlternativeDestination(safeDecimalPosition((JsObject) altDestObj));
        }
        return path;
    }

    private static void populateSimplePath(PathToDestinationCommand cmd, JsObject obj) {
        JSObject simplePathObj = obj.get("simplePath");
        if (!JsUtils.isNullOrUndefined(simplePathObj)) {
            cmd.setSimplePath(convertSimplePath((JsObject) simplePathObj));
        }
    }

    private static MoveCommand convertMoveCommand(JsObject obj) {
        MoveCommand cmd = new MoveCommand();
        populateBaseCommand(cmd, obj);
        populateSimplePath(cmd, obj);
        return cmd;
    }

    private static AttackCommand convertAttackCommand(JsObject obj) {
        AttackCommand cmd = new AttackCommand();
        populateBaseCommand(cmd, obj);
        populateSimplePath(cmd, obj);
        cmd.setTarget(obj.getInt("target"));
        cmd.setFollowTarget(obj.getBoolean("followTarget"));
        return cmd;
    }

    private static BuilderCommand convertBuilderCommand(JsObject obj) {
        BuilderCommand cmd = new BuilderCommand();
        populateBaseCommand(cmd, obj);
        populateSimplePath(cmd, obj);
        cmd.setToBeBuiltId(obj.getInt("toBeBuiltId"));
        JSObject posObj = obj.get("positionToBeBuilt");
        if (!JsUtils.isNullOrUndefined(posObj)) {
            cmd.setPositionToBeBuilt(safeDecimalPosition((JsObject) posObj));
        }
        JSObject rallyObj = obj.get("rallyPoint");
        if (!JsUtils.isNullOrUndefined(rallyObj)) {
            cmd.setRallyPoint(safeDecimalPosition((JsObject) rallyObj));
        }
        return cmd;
    }

    private static BuilderFinalizeCommand convertBuilderFinalizeCommand(JsObject obj) {
        BuilderFinalizeCommand cmd = new BuilderFinalizeCommand();
        populateBaseCommand(cmd, obj);
        populateSimplePath(cmd, obj);
        cmd.setBuildingId(obj.getInt("buildingId"));
        return cmd;
    }

    private static HarvestCommand convertHarvestCommand(JsObject obj) {
        HarvestCommand cmd = new HarvestCommand();
        populateBaseCommand(cmd, obj);
        populateSimplePath(cmd, obj);
        cmd.setTarget(obj.getInt("target"));
        return cmd;
    }

    private static FactoryCommand convertFactoryCommand(JsObject obj) {
        FactoryCommand cmd = new FactoryCommand();
        populateBaseCommand(cmd, obj);
        cmd.setToBeBuiltId(obj.getInt("toBeBuiltId"));
        return cmd;
    }

    private static FactoryCancelQueueCommand convertFactoryCancelQueueCommand(JsObject obj) {
        FactoryCancelQueueCommand cmd = new FactoryCancelQueueCommand();
        populateBaseCommand(cmd, obj);
        cmd.setQueueIndex(obj.getInt("queueIndex"));
        return cmd;
    }

    private static LoadContainerCommand convertLoadContainerCommand(JsObject obj) {
        LoadContainerCommand cmd = new LoadContainerCommand();
        populateBaseCommand(cmd, obj);
        populateSimplePath(cmd, obj);
        cmd.setItemContainer(obj.getInt("itemContainer"));
        return cmd;
    }

    private static UnloadContainerCommand convertUnloadContainerCommand(JsObject obj) {
        UnloadContainerCommand cmd = new UnloadContainerCommand();
        populateBaseCommand(cmd, obj);
        JSObject unloadPosObj = obj.get("unloadPos");
        if (!JsUtils.isNullOrUndefined(unloadPosObj)) {
            cmd.setUnloadPos(safeDecimalPosition((JsObject) unloadPosObj));
        }
        return cmd;
    }

    private static PickupBoxCommand convertPickupBoxCommand(JsObject obj) {
        PickupBoxCommand cmd = new PickupBoxCommand();
        populateBaseCommand(cmd, obj);
        populateSimplePath(cmd, obj);
        cmd.setSynBoxItemId(obj.getInt("synBoxItemId"));
        return cmd;
    }

    // ============ Complex config converters (simplified) ============

    private static StaticGameConfig convertStaticGameConfig(JsObject obj) {
        StaticGameConfig config = new StaticGameConfig();
        // For TeaVM worker, we pass the config through to InitializeService
        // which only needs specific fields. Convert what's needed.
        JSObject groundConfigsArr = obj.get("groundConfigs");
        if (!JsUtils.isNullOrUndefined(groundConfigsArr)) {
            config.setGroundConfigs(convertGroundConfigList(groundConfigsArr));
        }
        JSObject terrainObjConfigsArr = obj.get("terrainObjectConfigs");
        if (!JsUtils.isNullOrUndefined(terrainObjConfigsArr)) {
            config.setTerrainObjectConfigs(convertTerrainObjectConfigList(terrainObjConfigsArr));
        }
        JSObject baseItemTypesArr = obj.get("baseItemTypes");
        if (!JsUtils.isNullOrUndefined(baseItemTypesArr)) {
            config.setBaseItemTypes(convertBaseItemTypeList(baseItemTypesArr));
        }
        JSObject resourceItemTypesArr = obj.get("resourceItemTypes");
        if (!JsUtils.isNullOrUndefined(resourceItemTypesArr)) {
            config.setResourceItemTypes(convertResourceItemTypeList(resourceItemTypesArr));
        }
        JSObject boxItemTypesArr = obj.get("boxItemTypes");
        if (!JsUtils.isNullOrUndefined(boxItemTypesArr)) {
            config.setBoxItemTypes(convertBoxItemTypeList(boxItemTypesArr));
        }
        JSObject levelConfigsArr = obj.get("levelConfigs");
        if (!JsUtils.isNullOrUndefined(levelConfigsArr)) {
            config.setLevelConfigs(convertLevelConfigList(levelConfigsArr));
        }
        JSObject inventoryItemsArr = obj.get("inventoryItems");
        if (!JsUtils.isNullOrUndefined(inventoryItemsArr)) {
            config.setInventoryItems(convertInventoryItemList(inventoryItemsArr));
        }
        JSObject inventoryArtifactsArr = obj.get("inventoryArtifacts");
        if (!JsUtils.isNullOrUndefined(inventoryArtifactsArr)) {
            config.setInventoryArtifacts(convertInventoryArtifactList(inventoryArtifactsArr));
        }
        return config;
    }

    private static PlanetConfig convertPlanetConfig(JsObject obj) {
        PlanetConfig config = new PlanetConfig();
        config.setId(obj.getInt("id"));
        config.setInternalName(obj.getString("internalName"));
        JSObject sizeObj = obj.get("size");
        if (!JsUtils.isNullOrUndefined(sizeObj)) {
            config.setSize(safeDecimalPosition((JsObject) sizeObj));
        }
        JSObject itemTypeLimObj = obj.get("itemTypeLimitation");
        if (!JsUtils.isNullOrUndefined(itemTypeLimObj)) {
            config.setItemTypeLimitation(convertIntIntMapObject(itemTypeLimObj));
        }
        config.setHouseSpace(obj.getInt("houseSpace"));
        config.setStartRazarion(obj.getInt("startRazarion"));
        config.setMaxRazarion(obj.getInt("maxRazarion"));
        JSObject pvpObj = obj.get("pvp");
        config.setPvp(!JsUtils.isNullOrUndefined(pvpObj) && obj.getBoolean("pvp"));
        config.setStartBaseItemTypeId(obj.getNullableInt("startBaseItemTypeId"));
        config.setGroundConfigId(obj.getNullableInt("groundConfigId"));
        return config;
    }

    private static UserContext convertUserContext(JsObject obj) {
        UserContext ctx = new UserContext();
        ctx.setUserId(obj.getString("userId"));
        String regStateStr = obj.getString("registerState");
        if (regStateStr != null && !regStateStr.isEmpty()) {
            ctx.setRegisterState(UserContext.RegisterState.valueOf(regStateStr));
        }
        JSObject nameObj = obj.get("name");
        if (!JsUtils.isNullOrUndefined(nameObj)) {
            ctx.setName(obj.getString("name"));
        }
        ctx.setLevelId(obj.getNullableInt("levelId"));
        JSObject unlockedObj = obj.get("unlockedItemLimit");
        if (!JsUtils.isNullOrUndefined(unlockedObj)) {
            ctx.setUnlockedItemLimit(convertIntIntMapObject(unlockedObj));
        }
        ctx.setXp(obj.getInt("xp"));
        return ctx;
    }

    // ============ List converters ============

    private static List<Integer> convertIntegerList(JSObject arr) {
        List<Integer> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(JsUtils.asInt((JSObject) jsArr.get(i)));
        }
        return result;
    }

    private static java.util.Map<Integer, Integer> convertIntIntMapObject(JSObject mapObj) {
        java.util.Map<Integer, Integer> result = new java.util.HashMap<>();
        JsArray<String> keys = JsUtils.getObjectKeys(mapObj);
        int len = keys.getLength();
        for (int i = 0; i < len; i++) {
            String key = JsUtils.getArrayString(keys, i);
            int value = JsUtils.getObjectInt(mapObj, key);
            result.put(Integer.parseInt(key), value);
        }
        return result;
    }

    @SuppressWarnings("unchecked")
    private static List<Object> convertGenericList(JSObject arr) {
        List<Object> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(jsArr.get(i));
        }
        return result;
    }

    // ============ Config list converters ============

    private static List<GroundConfig> convertGroundConfigList(JSObject arr) {
        List<GroundConfig> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertGroundConfig((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static GroundConfig convertGroundConfig(JsObject obj) {
        GroundConfig config = new GroundConfig();
        config.setId(obj.getInt("id"));
        config.setInternalName(obj.getString("internalName"));
        config.setGroundBabylonMaterialId(obj.getNullableInt("groundBabylonMaterialId"));
        config.setWaterBabylonMaterialId(obj.getNullableInt("waterBabylonMaterialId"));
        config.setUnderWaterBabylonMaterialId(obj.getNullableInt("underWaterBabylonMaterialId"));
        config.setAsphaltBabylonMaterialId(obj.getNullableInt("asphaltBabylonMaterialId"));
        return config;
    }

    private static List<TerrainObjectConfig> convertTerrainObjectConfigList(JSObject arr) {
        List<TerrainObjectConfig> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertTerrainObjectConfig((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static TerrainObjectConfig convertTerrainObjectConfig(JsObject obj) {
        TerrainObjectConfig config = new TerrainObjectConfig();
        config.setId(obj.getInt("id"));
        config.setInternalName(obj.getString("internalName"));
        config.setRadius(obj.getDouble("radius"));
        config.setModel3DId(obj.getNullableInt("model3DId"));
        return config;
    }

    private static List<BaseItemType> convertBaseItemTypeList(JSObject arr) {
        List<BaseItemType> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertBaseItemType((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static BaseItemType convertBaseItemType(JsObject obj) {
        BaseItemType type = new BaseItemType();
        // ItemType fields
        type.setId(obj.getInt("id"));
        type.setInternalName(obj.getString("internalName"));
        type.setName(obj.getString("name"));
        type.setDescription(obj.getString("description"));
        type.setModel3DId(obj.getNullableInt("model3DId"));
        type.setThumbnail(obj.getNullableInt("thumbnail"));
        // BaseItemType specific fields
        type.setHealth(obj.getInt("health"));
        type.setPrice(obj.getInt("price"));
        type.setBuildup(obj.getInt("buildup"));
        type.setXpOnKilling(obj.getInt("xpOnKilling"));
        type.setConsumingHouseSpace(obj.getInt("consumingHouseSpace"));
        type.setDropBoxItemTypeId(obj.getNullableInt("dropBoxItemTypeId"));
        type.setDropBoxPossibility(obj.getDouble("dropBoxPossibility"));
        type.setBoxPickupRange(obj.getDouble("boxPickupRange"));
        type.setGroundDecalRadius(obj.getDouble("groundDecalRadius"));
        type.setUnlockCrystals(obj.getNullableInt("unlockCrystals"));
        type.setSpawnDurationMillis(obj.getInt("spawnDurationMillis"));
        type.setSpawnParticleSystemId(obj.getNullableInt("spawnParticleSystemId"));
        type.setSpawnAudioId(obj.getNullableInt("spawnAudioId"));
        type.setBuildArmAudioId(obj.getNullableInt("buildArmAudioId"));
        type.setDriveAudioId(obj.getNullableInt("driveAudioId"));
        type.setHarvestAudioId(obj.getNullableInt("harvestAudioId"));
        type.setBuildAudioId(obj.getNullableInt("buildAudioId"));
        type.setExplosionAudioItemConfigId(obj.getNullableInt("explosionAudioItemConfigId"));
        type.setExplosionParticleId(obj.getNullableInt("explosionParticleId"));

        // PhysicalAreaConfig
        JSObject physObj = obj.get("physicalAreaConfig");
        if (!JsUtils.isNullOrUndefined(physObj)) {
            type.setPhysicalAreaConfig(convertPhysicalAreaConfig((JsObject) physObj));
        }
        // WeaponType
        JSObject weaponObj = obj.get("weaponType");
        if (!JsUtils.isNullOrUndefined(weaponObj)) {
            type.setWeaponType(convertWeaponType((JsObject) weaponObj));
        }
        // FactoryType
        JSObject factoryObj = obj.get("factoryType");
        if (!JsUtils.isNullOrUndefined(factoryObj)) {
            type.setFactoryType(convertFactoryType((JsObject) factoryObj));
        }
        // HarvesterType
        JSObject harvesterObj = obj.get("harvesterType");
        if (!JsUtils.isNullOrUndefined(harvesterObj)) {
            type.setHarvesterType(convertHarvesterType((JsObject) harvesterObj));
        }
        // BuilderType
        JSObject builderObj = obj.get("builderType");
        if (!JsUtils.isNullOrUndefined(builderObj)) {
            type.setBuilderType(convertBuilderType((JsObject) builderObj));
        }
        // GeneratorType
        JSObject generatorObj = obj.get("generatorType");
        if (!JsUtils.isNullOrUndefined(generatorObj)) {
            type.setGeneratorType(convertGeneratorType((JsObject) generatorObj));
        }
        // ConsumerType
        JSObject consumerObj = obj.get("consumerType");
        if (!JsUtils.isNullOrUndefined(consumerObj)) {
            type.setConsumerType(convertConsumerType((JsObject) consumerObj));
        }
        // ItemContainerType
        JSObject containerObj = obj.get("itemContainerType");
        if (!JsUtils.isNullOrUndefined(containerObj)) {
            type.setItemContainerType(convertItemContainerType((JsObject) containerObj));
        }
        // HouseType
        JSObject houseObj = obj.get("houseType");
        if (!JsUtils.isNullOrUndefined(houseObj)) {
            type.setHouseType(convertHouseType((JsObject) houseObj));
        }
        // SpecialType
        JSObject specialObj = obj.get("specialType");
        if (!JsUtils.isNullOrUndefined(specialObj)) {
            type.setSpecialType(convertSpecialType((JsObject) specialObj));
        }
        // DemolitionStepEffects
        JSObject demolitionArr = obj.get("demolitionStepEffects");
        if (!JsUtils.isNullOrUndefined(demolitionArr)) {
            type.setDemolitionStepEffects(convertDemolitionStepEffectList(demolitionArr));
        }
        return type;
    }

    private static PhysicalAreaConfig convertPhysicalAreaConfig(JsObject obj) {
        PhysicalAreaConfig config = new PhysicalAreaConfig();
        config.setRadius(obj.getDouble("radius"));
        config.setFixVerticalNorm(obj.getBoolean("fixVerticalNorm"));
        config.setTerrainType(convertTerrainTypeEnum(obj.getString("terrainType")));
        config.setAngularVelocity(obj.getNullableDouble("angularVelocity"));
        config.setSpeed(obj.getNullableDouble("speed"));
        config.setAcceleration(obj.getNullableDouble("acceleration"));

        return config;
    }

    private static TerrainType convertTerrainTypeEnum(String value) {
        if (value == null || value.isEmpty()) {
            return null;
        }
        return TerrainType.valueOf(value);
    }

    private static AudioItemConfig convertAudioItemConfig(JsObject obj) {
        AudioItemConfig config = new AudioItemConfig();
        config.setAudioId(obj.getNullableInt("audioId"));
        config.setPitchCentsMin(obj.getInt("pitchCentsMin"));
        config.setPitchCentsMax(obj.getInt("pitchCentsMax"));
        config.setVolumeMin(obj.getDouble("volumeMin"));
        config.setVolumeMax(obj.getDouble("volumeMax"));
        return config;
    }

    private static WeaponType convertWeaponType(JsObject obj) {
        WeaponType type = new WeaponType();
        type.setRange(obj.getDouble("range"));
        type.setDamage(obj.getInt("damage"));
        type.setDetonationRadius(obj.getDouble("detonationRadius"));
        type.setReloadTime(obj.getDouble("reloadTime"));
        JSObject disallowedArr = obj.get("disallowedItemTypes");
        if (!JsUtils.isNullOrUndefined(disallowedArr)) {
            type.setDisallowedItemTypes(convertIntegerList(disallowedArr));
        }
        JSObject projectileSpeedObj = obj.get("projectileSpeed");
        if (!JsUtils.isNullOrUndefined(projectileSpeedObj)) {
            type.setProjectileSpeed(JsUtils.asDouble(projectileSpeedObj));
        }
        type.setImpactParticleSystemId(obj.getNullableInt("impactParticleSystemId"));
        JSObject turretAngleObj = obj.get("turretAngleVelocity");
        if (!JsUtils.isNullOrUndefined(turretAngleObj)) {
            type.setTurretAngleVelocity(JsUtils.asDouble(turretAngleObj));
        }
        JSObject muzzleFlashAudioConfigObj = obj.get("muzzleFlashAudioConfig");
        if (!JsUtils.isNullOrUndefined(muzzleFlashAudioConfigObj)) {
            type.setMuzzleFlashAudioConfig(convertAudioItemConfig((JsObject) muzzleFlashAudioConfigObj));
        }
        JSObject impactAudioConfigObj = obj.get("impactAudioConfig");
        if (!JsUtils.isNullOrUndefined(impactAudioConfigObj)) {
            type.setImpactAudioConfig(convertAudioItemConfig((JsObject) impactAudioConfigObj));
        }
        type.setTrailParticleSystemConfigId(obj.getNullableInt("trailParticleSystemConfigId"));
        String weaponKindStr = obj.getString("weaponKind");
        if (weaponKindStr != null) {
            type.setWeaponKind(WeaponKind.valueOf(weaponKindStr));
        }
        type.setLightningDurationMs(obj.getNullableInt("lightningDurationMs"));
        return type;
    }

    private static FactoryType convertFactoryType(JsObject obj) {
        FactoryType type = new FactoryType();
        type.setProgress(obj.getDouble("progress"));
        type.setAnimationIntroSeconds(obj.getDouble("animationIntroSeconds"));
        type.setAnimationOutroSeconds(obj.getDouble("animationOutroSeconds"));
        type.setRallyOffsetX(obj.getDouble("rallyOffsetX"));
        type.setRallyOffsetY(obj.getDouble("rallyOffsetY"));
        JSObject ableToBuildArr = obj.get("ableToBuildIds");
        if (!JsUtils.isNullOrUndefined(ableToBuildArr)) {
            type.setAbleToBuildIds(convertIntegerList(ableToBuildArr));
        }
        return type;
    }

    private static HarvesterType convertHarvesterType(JsObject obj) {
        HarvesterType type = new HarvesterType();
        type.setRange(obj.getInt("range"));
        type.setProgress(obj.getDouble("progress"));
        return type;
    }

    private static BuilderType convertBuilderType(JsObject obj) {
        BuilderType type = new BuilderType();
        type.setRange(obj.getDouble("range"));
        type.setRangeOtherTerrain(obj.getDouble("rangeOtherTerrain"));
        type.setProgress(obj.getDouble("progress"));
        type.setBuildAnimationWarmupSeconds(obj.getDouble("buildAnimationWarmupSeconds"));
        type.setBuildAnimationCooldownSeconds(obj.getDouble("buildAnimationCooldownSeconds"));
        JSObject ableToBuildArr = obj.get("ableToBuildIds");
        if (!JsUtils.isNullOrUndefined(ableToBuildArr)) {
            type.setAbleToBuildIds(convertIntegerList(ableToBuildArr));
        }
        return type;
    }

    private static GeneratorType convertGeneratorType(JsObject obj) {
        GeneratorType type = new GeneratorType();
        type.setWattage(obj.getInt("wattage"));
        return type;
    }

    private static ConsumerType convertConsumerType(JsObject obj) {
        ConsumerType type = new ConsumerType();
        type.setWattage(obj.getInt("wattage"));
        return type;
    }

    private static ItemContainerType convertItemContainerType(JsObject obj) {
        ItemContainerType type = new ItemContainerType();
        type.setRange(obj.getDouble("range"));
        type.setMaxCount(obj.getInt("maxCount"));
        JSObject ableToContainArr = obj.get("ableToContain");
        if (!JsUtils.isNullOrUndefined(ableToContainArr)) {
            type.setAbleToContain(convertIntegerList(ableToContainArr));
        }
        return type;
    }

    private static HouseType convertHouseType(JsObject obj) {
        HouseType type = new HouseType();
        type.setSpace(obj.getInt("space"));
        return type;
    }

    private static SpecialType convertSpecialType(JsObject obj) {
        SpecialType type = new SpecialType();
        type.setMiniTerrain(JsUtils.asBoolean(obj.get("miniTerrain")));
        return type;
    }

    private static List<DemolitionStepEffect> convertDemolitionStepEffectList(JSObject arr) {
        List<DemolitionStepEffect> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertDemolitionStepEffect((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static DemolitionStepEffect convertDemolitionStepEffect(JsObject obj) {
        // DemolitionStepEffect has no fields
        return new DemolitionStepEffect();
    }

    private static List<ResourceItemType> convertResourceItemTypeList(JSObject arr) {
        List<ResourceItemType> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertResourceItemType((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static ResourceItemType convertResourceItemType(JsObject obj) {
        ResourceItemType type = new ResourceItemType();
        type.setId(obj.getInt("id"));
        type.setInternalName(obj.getString("internalName"));
        type.setName(obj.getString("name"));
        type.setDescription(obj.getString("description"));
        type.setModel3DId(obj.getNullableInt("model3DId"));
        type.setThumbnail(obj.getNullableInt("thumbnail"));
        type.setRadius(obj.getDouble("radius"));
        type.setAmount(obj.getInt("amount"));
        // terrainType + fixVerticalNorm were missing: a null terrainType made the worker treat a
        // LAND harvester vs a LAND resource as "different terrain", collapsing the harvest approach
        // path to unreachable → move-to-centre → orbit. The resource never got harvested.
        type.setTerrainType(convertTerrainTypeEnum(obj.getString("terrainType")));
        type.setFixVerticalNorm(obj.getBoolean("fixVerticalNorm"));
        return type;
    }

    private static List<BoxItemType> convertBoxItemTypeList(JSObject arr) {
        List<BoxItemType> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertBoxItemType((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static BoxItemType convertBoxItemType(JsObject obj) {
        BoxItemType type = new BoxItemType();
        type.setId(obj.getInt("id"));
        type.setInternalName(obj.getString("internalName"));
        type.setName(obj.getString("name"));
        type.setDescription(obj.getString("description"));
        type.setModel3DId(obj.getNullableInt("model3DId"));
        type.setThumbnail(obj.getNullableInt("thumbnail"));
        type.setRadius(obj.getDouble("radius"));
        type.setTtl(obj.getNullableInt("ttl"));
        // Same gap as convertResourceItemType: a null terrainType made the worker treat a LAND
        // picker vs a LAND box as "different terrain", collapsing the pickup approach path to
        // unreachable -> move-to-centre -> orbit. The box never got picked up.
        type.setTerrainType(convertTerrainTypeEnum(obj.getString("terrainType")));
        type.setFixVerticalNorm(obj.getBoolean("fixVerticalNorm"));
        JSObject possibilitiesArr = obj.get("boxItemTypePossibilities");
        if (!JsUtils.isNullOrUndefined(possibilitiesArr)) {
            type.setBoxItemTypePossibilities(convertBoxItemTypePossibilityList(possibilitiesArr));
        }
        return type;
    }

    private static List<BoxItemTypePossibility> convertBoxItemTypePossibilityList(JSObject arr) {
        List<BoxItemTypePossibility> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertBoxItemTypePossibility((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static BoxItemTypePossibility convertBoxItemTypePossibility(JsObject obj) {
        BoxItemTypePossibility poss = new BoxItemTypePossibility();
        poss.setPossibility(obj.getDouble("possibility"));
        poss.setInventoryItemId(obj.getNullableInt("inventoryItemId"));
        poss.setCrystals(obj.getNullableInt("crystals"));
        return poss;
    }

    private static List<LevelConfig> convertLevelConfigList(JSObject arr) {
        List<LevelConfig> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertLevelConfig((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static LevelConfig convertLevelConfig(JsObject obj) {
        LevelConfig config = new LevelConfig();
        config.setId(obj.getInt("id"));
        config.setInternalName(obj.getString("internalName"));
        config.setNumber(obj.getInt("number"));
        config.setXp2LevelUp(obj.getInt("xp2LevelUp"));
        JSObject unlockConfigsArr = obj.get("levelUnlockConfigs");
        if (!JsUtils.isNullOrUndefined(unlockConfigsArr)) {
            config.setLevelUnlockConfigs(convertLevelUnlockConfigList(unlockConfigsArr));
        }
        return config;
    }

    private static List<LevelUnlockConfig> convertLevelUnlockConfigList(JSObject arr) {
        List<LevelUnlockConfig> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertLevelUnlockConfig((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static LevelUnlockConfig convertLevelUnlockConfig(JsObject obj) {
        LevelUnlockConfig config = new LevelUnlockConfig();
        config.setId(obj.getNullableInt("id"));
        config.setInternalName(obj.getString("internalName"));
        config.setThumbnail(obj.getNullableInt("thumbnail"));
        JSObject i18nNameObj = obj.get("i18nName");
        if (!JsUtils.isNullOrUndefined(i18nNameObj)) {
            config.setI18nName(convertI18nString((JsObject) i18nNameObj));
        }
        JSObject i18nDescObj = obj.get("i18nDescription");
        if (!JsUtils.isNullOrUndefined(i18nDescObj)) {
            config.setI18nDescription(convertI18nString((JsObject) i18nDescObj));
        }
        config.setBaseItemType(obj.getNullableInt("baseItemType"));
        config.setBaseItemTypeCount(obj.getInt("baseItemTypeCount"));
        config.setCrystalCost(obj.getInt("crystalCost"));
        return config;
    }

    private static I18nString convertI18nString(JsObject obj) {
        I18nString str = new I18nString();
        str.setString(obj.getString("string"));
        return str;
    }

    private static List<InventoryItem> convertInventoryItemList(JSObject arr) {
        List<InventoryItem> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertInventoryItem((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static InventoryItem convertInventoryItem(JsObject obj) {
        InventoryItem item = new InventoryItem();
        item.setId(obj.getInt("id"));
        item.setInternalName(obj.getString("internalName"));
        item.setRazarion(obj.getNullableInt("razarion"));
        item.setCrystalCost(obj.getNullableInt("crystalCost"));
        item.setBaseItemTypeId(obj.getNullableInt("baseItemTypeId"));
        item.setBaseItemTypeCount(obj.getInt("baseItemTypeCount"));
        item.setBaseItemTypeFreeRange(obj.getDouble("baseItemTypeFreeRange"));
        item.setImageId(obj.getNullableInt("imageId"));
        JSObject i18nNameObj = obj.get("i18nName");
        if (!JsUtils.isNullOrUndefined(i18nNameObj)) {
            item.setI18nName(convertI18nString((JsObject) i18nNameObj));
        }
        JSObject artifactCostsArr = obj.get("inventoryArtifactCosts");
        if (!JsUtils.isNullOrUndefined(artifactCostsArr)) {
            item.setInventoryArtifactCosts(convertInventoryArtifactCountList(artifactCostsArr));
        }
        return item;
    }

    private static List<InventoryArtifact> convertInventoryArtifactList(JSObject arr) {
        List<InventoryArtifact> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertInventoryArtifact((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static InventoryArtifact convertInventoryArtifact(JsObject obj) {
        InventoryArtifact artifact = new InventoryArtifact();
        artifact.setId(obj.getInt("id"));
        artifact.setInternalName(obj.getString("internalName"));
        artifact.setImageId(obj.getNullableInt("imageId"));
        artifact.setCrystalCost(obj.getNullableInt("crystalCost"));
        String rarenessStr = obj.getString("rareness");
        if (rarenessStr != null) {
            artifact.setRareness(Rareness.valueOf(rarenessStr));
        }
        JSObject i18nNameObj = obj.get("i18nName");
        if (!JsUtils.isNullOrUndefined(i18nNameObj)) {
            artifact.setI18nName(convertI18nString((JsObject) i18nNameObj));
        }
        return artifact;
    }

    private static List<InventoryArtifactCount> convertInventoryArtifactCountList(JSObject arr) {
        List<InventoryArtifactCount> result = new ArrayList<>();
        JsArray<Object> jsArr = (JsArray<Object>) arr;
        int len = jsArr.getLength();
        for (int i = 0; i < len; i++) {
            result.add(convertInventoryArtifactCount((JsObject) jsArr.get(i)));
        }
        return result;
    }

    private static InventoryArtifactCount convertInventoryArtifactCount(JsObject obj) {
        InventoryArtifactCount count = new InventoryArtifactCount();
        count.setInventoryArtifactId(obj.getNullableInt("inventoryArtifactId"));
        count.setCount(obj.getInt("count"));
        return count;
    }

    // ============ Java to JsObject converter ============

    private static JsObject javaToJsObject(Object obj) {
        if (obj == null) {
            return null;
        }
        JsObject result = JsObject.create();

        if (obj instanceof DecimalPosition) {
            DecimalPosition pos = (DecimalPosition) obj;
            result.set("x", pos.getX());
            result.set("y", pos.getY());
        } else if (obj instanceof Index) {
            Index idx = (Index) obj;
            result.set("x", idx.getX());
            result.set("y", idx.getY());
        } else if (obj instanceof Vertex) {
            Vertex v = (Vertex) obj;
            result.set("x", v.getX());
            result.set("y", v.getY());
            result.set("z", v.getZ());
        } else if (obj instanceof IdsDto) {
            IdsDto ids = (IdsDto) obj;
            if (ids.getIds() != null) {
                JsArray<Object> arr = JsArray.create();
                for (Integer id : ids.getIds()) {
                    pushInt(arr, id.intValue());
                }
                result.set("ids", arr);
            }
        } else if (obj instanceof PlayerBaseDto) {
            PlayerBaseDto dto = (PlayerBaseDto) obj;
            result.set("baseId", dto.getBaseId());
            result.set("name", dto.getName());
            if (dto.getCharacter() != null) {
                result.set("character", dto.getCharacter().name());
            }
            result.set("userId", dto.getUserId());
            result.setNullableInt("botId", dto.getBotId());
            result.set("createdMillis", (double) dto.getCreatedMillis());
        } else if (obj instanceof SyncResourceItemSimpleDto) {
            SyncResourceItemSimpleDto dto = (SyncResourceItemSimpleDto) obj;
            result.set("id", dto.getId());
            result.set("itemTypeId", dto.getItemTypeId());
            if (dto.getPosition() != null) {
                result.set("position", javaToJsObject(dto.getPosition()));
            }
        } else if (obj instanceof SyncBoxItemSimpleDto) {
            SyncBoxItemSimpleDto dto = (SyncBoxItemSimpleDto) obj;
            result.set("id", dto.getId());
            result.set("itemTypeId", dto.getItemTypeId());
            if (dto.getPosition() != null) {
                result.set("position", javaToJsObject(dto.getPosition()));
            }
        } else if (obj instanceof BoxContent) {
            BoxContent dto = (BoxContent) obj;
            result.set("crystals", dto.getCrystals());
            // inventoryItems is a List - serialize as array
            if (dto.getInventoryItems() != null && !dto.getInventoryItems().isEmpty()) {
                JsArray<Object> arr = JsArray.create();
                for (InventoryItem item : dto.getInventoryItems()) {
                    arr.push(javaToJsObject(item));
                }
                result.set("inventoryItems", arr);
            }
        } else if (obj instanceof QuestProgressInfo) {
            QuestProgressInfo dto = (QuestProgressInfo) obj;
            result.setNullableInt("count", dto.getCount());
            result.setNullableInt("secondsRemaining", dto.getSecondsRemaining());
            result.set("botBasesInformation", dto.getBotBasesInformation());
            // typeCount is a Map - serialize as object
            if (dto.getTypeCount() != null) {
                JsObject mapObj = JsObject.create();
                for (java.util.Map.Entry<Integer, Integer> entry : dto.getTypeCount().entrySet()) {
                    mapObj.set(String.valueOf(entry.getKey()), entry.getValue().intValue());
                }
                result.set("typeCount", mapObj);
            }
        } else if (obj instanceof InventoryItem) {
            InventoryItem item = (InventoryItem) obj;
            result.set("id", item.getId());
            result.set("internalName", item.getInternalName());
            result.setNullableInt("razarion", item.getRazarion());
            result.setNullableInt("crystalCost", item.getCrystalCost());
            result.setNullableInt("baseItemTypeId", item.getBaseItemTypeId());
            result.set("baseItemTypeCount", item.getBaseItemTypeCount());
            result.set("baseItemTypeFreeRange", item.getBaseItemTypeFreeRange());
            result.setNullableInt("imageId", item.getImageId());
        } else if (obj instanceof UseInventoryItem) {
            UseInventoryItem useInventoryItem = (UseInventoryItem) obj;
            result.set("inventoryId", useInventoryItem.getInventoryId());
            if (useInventoryItem.getPositions() != null) {
                JsArray<Object> arr = JsArray.create();
                for (DecimalPosition pos : useInventoryItem.getPositions()) {
                    arr.push(javaToJsObject(pos));
                }
                result.set("positions", arr);
            }
        } else if (obj instanceof SimplePath) {
            SimplePath path = (SimplePath) obj;
            result.set("destinationReachable", path.isDestinationReachable());
            if (path.getWayPositions() != null) {
                JsArray<Object> arr = JsArray.create();
                for (DecimalPosition pos : path.getWayPositions()) {
                    arr.push(javaToJsObject(pos));
                }
                result.set("wayPositions", arr);
            }
            if (path.getAlternativeDestination() != null) {
                result.set("alternativeDestination", javaToJsObject(path.getAlternativeDestination()));
            }
        } else if (obj instanceof MoveCommand) {
            MoveCommand cmd = (MoveCommand) obj;
            result.set("id", cmd.getId());
            if (cmd.getTimeStamp() != null) {
                result.set("timeStamp", (double) cmd.getTimeStamp().getTime());
            }
            if (cmd.getSimplePath() != null) {
                result.set("simplePath", javaToJsObject(cmd.getSimplePath()));
            }
        } else if (obj instanceof AttackCommand) {
            AttackCommand cmd = (AttackCommand) obj;
            result.set("id", cmd.getId());
            if (cmd.getTimeStamp() != null) {
                result.set("timeStamp", (double) cmd.getTimeStamp().getTime());
            }
            if (cmd.getSimplePath() != null) {
                result.set("simplePath", javaToJsObject(cmd.getSimplePath()));
            }
            result.set("target", cmd.getTarget());
            result.set("followTarget", cmd.isFollowTarget());
        } else if (obj instanceof BuilderCommand) {
            BuilderCommand cmd = (BuilderCommand) obj;
            result.set("id", cmd.getId());
            if (cmd.getTimeStamp() != null) {
                result.set("timeStamp", (double) cmd.getTimeStamp().getTime());
            }
            if (cmd.getSimplePath() != null) {
                result.set("simplePath", javaToJsObject(cmd.getSimplePath()));
            }
            result.set("toBeBuiltId", cmd.getToBeBuiltId());
            if (cmd.getPositionToBeBuilt() != null) {
                result.set("positionToBeBuilt", javaToJsObject(cmd.getPositionToBeBuilt()));
            }
            if (cmd.getRallyPoint() != null) {
                result.set("rallyPoint", javaToJsObject(cmd.getRallyPoint()));
            }
        } else if (obj instanceof HarvestCommand) {
            HarvestCommand cmd = (HarvestCommand) obj;
            result.set("id", cmd.getId());
            if (cmd.getTimeStamp() != null) {
                result.set("timeStamp", (double) cmd.getTimeStamp().getTime());
            }
            if (cmd.getSimplePath() != null) {
                result.set("simplePath", javaToJsObject(cmd.getSimplePath()));
            }
            result.set("target", cmd.getTarget());
        } else if (obj instanceof FactoryCommand) {
            FactoryCommand cmd = (FactoryCommand) obj;
            result.set("id", cmd.getId());
            if (cmd.getTimeStamp() != null) {
                result.set("timeStamp", (double) cmd.getTimeStamp().getTime());
            }
            result.set("toBeBuiltId", cmd.getToBeBuiltId());
        } else if (obj instanceof FactoryCancelQueueCommand) {
            FactoryCancelQueueCommand cmd = (FactoryCancelQueueCommand) obj;
            result.set("id", cmd.getId());
            if (cmd.getTimeStamp() != null) {
                result.set("timeStamp", (double) cmd.getTimeStamp().getTime());
            }
            result.set("queueIndex", cmd.getQueueIndex());
        } else if (obj instanceof BuilderFinalizeCommand) {
            BuilderFinalizeCommand cmd = (BuilderFinalizeCommand) obj;
            result.set("id", cmd.getId());
            if (cmd.getTimeStamp() != null) {
                result.set("timeStamp", (double) cmd.getTimeStamp().getTime());
            }
            if (cmd.getSimplePath() != null) {
                result.set("simplePath", javaToJsObject(cmd.getSimplePath()));
            }
            result.set("buildingId", cmd.getBuildingId());
        } else if (obj instanceof PickupBoxCommand) {
            PickupBoxCommand cmd = (PickupBoxCommand) obj;
            result.set("id", cmd.getId());
            if (cmd.getTimeStamp() != null) {
                result.set("timeStamp", (double) cmd.getTimeStamp().getTime());
            }
            if (cmd.getSimplePath() != null) {
                result.set("simplePath", javaToJsObject(cmd.getSimplePath()));
            }
            result.set("synBoxItemId", cmd.getSynBoxItemId());
        } else if (obj instanceof LoadContainerCommand) {
            LoadContainerCommand cmd = (LoadContainerCommand) obj;
            result.set("id", cmd.getId());
            if (cmd.getTimeStamp() != null) {
                result.set("timeStamp", (double) cmd.getTimeStamp().getTime());
            }
            if (cmd.getSimplePath() != null) {
                result.set("simplePath", javaToJsObject(cmd.getSimplePath()));
            }
            if (cmd.getItemContainer() != null) {
                result.set("itemContainer", cmd.getItemContainer().intValue());
            }
        } else if (obj instanceof UnloadContainerCommand) {
            UnloadContainerCommand cmd = (UnloadContainerCommand) obj;
            result.set("id", cmd.getId());
            if (cmd.getTimeStamp() != null) {
                result.set("timeStamp", (double) cmd.getTimeStamp().getTime());
            }
            if (cmd.getUnloadPos() != null) {
                result.set("unloadPos", javaToJsObject(cmd.getUnloadPos()));
            }
        } else {
            JsConsole.warn("javaToJsObject: Unsupported type: " + obj.getClass().getName());
            return null;
        }

        return result;
    }

    // Type cast helper - casts JavaScript object to Uint16ArrayEmu via double-cast
    @SuppressWarnings("unchecked")
    private static Uint16ArrayEmu toUint16ArrayEmu(Object obj) {
        return (Uint16ArrayEmu) obj;
    }

    // ============ TypedArray tick encoding constants ============
    private static final int DOUBLES_PER_ITEM = 16;
    private static final int INTS_PER_ITEM = 4;
    private static final int KILLED_DOUBLES_PER_ITEM = 2;
    private static final int KILLED_INTS_PER_ITEM = 2;

    // Wire-format slot indices (after command ordinal at [0])
    private static final int TICK_ITEM_COUNT = 1;
    private static final int TICK_RESOURCES = 2;
    private static final int TICK_HOUSE_SPACE = 3;
    private static final int TICK_DOUBLES = 4;
    private static final int TICK_INTS = 5;
    private static final int TICK_FLAGS = 6;
    private static final int TICK_CONTAINING_IDS = 7;
    private static final int TICK_KILLED_COUNT = 8;
    private static final int TICK_KILLED_DOUBLES = 9;
    private static final int TICK_KILLED_INTS = 10;
    private static final int TICK_KILLED_FLAGS = 11;
    private static final int TICK_REMOVE_IDS = 12;
    private static final int TICK_FACTORY_QUEUE_IDS = 13;

    /**
     * Encode NativeTickInfo as flat TypedArrays instead of individual JS objects.
     * This reduces WASM-GC boundary crossings from ~19N to ~3N for N items.
     */
    private static void marshallTickInfoTypedArrays(JsArray<Object> array, NativeTickInfo tickInfo) {
        if (tickInfo == null) {
            setArrayInt(array, TICK_ITEM_COUNT, 0);
            setArrayInt(array, TICK_RESOURCES, 0);
            setArrayInt(array, TICK_HOUSE_SPACE, 0);
            return;
        }

        NativeSyncBaseItemTickInfo[] items = tickInfo.updatedNativeSyncBaseItemTickInfos;
        int itemCount = items != null ? items.length : 0;

        // Header scalars
        setArrayInt(array, TICK_ITEM_COUNT, itemCount);
        setArrayInt(array, TICK_RESOURCES, tickInfo.resources);
        setArrayInt(array, TICK_HOUSE_SPACE, tickInfo.houseSpace);

        // Encode updated items into TypedArrays
        if (itemCount > 0) {
            JSObject tickDoubles = createFloat64Array(itemCount * DOUBLES_PER_ITEM);
            JSObject tickInts = createInt32Array(itemCount * INTS_PER_ITEM);
            JSObject tickFlags = createUint8Array(itemCount);

            // First pass: count containingItemTypeIds total size
            int containingTotalSize = 0;
            for (int i = 0; i < itemCount; i++) {
                NativeSyncBaseItemTickInfo item = items[i];
                if (item.containingItemTypeIds != null && item.containingItemTypeIds.length > 0) {
                    containingTotalSize += 1 + item.containingItemTypeIds.length; // count + ids
                }
            }
            JSObject containingIds = createInt32Array(containingTotalSize);

            // First pass: count factoryBuildQueue total size (prefix-length encoded, like containing)
            int factoryQueueTotalSize = 0;
            for (int i = 0; i < itemCount; i++) {
                NativeSyncBaseItemTickInfo item = items[i];
                if (item.factoryBuildQueue != null && item.factoryBuildQueue.length > 0) {
                    factoryQueueTotalSize += 1 + item.factoryBuildQueue.length; // count + ids
                }
            }
            JSObject factoryQueueIds = createInt32Array(factoryQueueTotalSize);

            int containingOffset = 0;
            int factoryQueueOffset = 0;
            for (int i = 0; i < itemCount; i++) {
                NativeSyncBaseItemTickInfo item = items[i];
                int dOff = i * DOUBLES_PER_ITEM;
                int iOff = i * INTS_PER_ITEM;

                // Float64Array: 14 doubles per item
                setFloat64(tickDoubles, dOff + 0, item.x);
                setFloat64(tickDoubles, dOff + 1, item.y);
                setFloat64(tickDoubles, dOff + 2, item.z);
                setFloat64(tickDoubles, dOff + 3, item.angle);
                setFloat64(tickDoubles, dOff + 4, item.turretAngle);
                setFloat64(tickDoubles, dOff + 5, item.spawning);
                setFloat64(tickDoubles, dOff + 6, item.buildup);
                setFloat64(tickDoubles, dOff + 7, item.health);
                setFloat64(tickDoubles, dOff + 8, item.constructing);
                setFloat64(tickDoubles, dOff + 9, item.maxContainingRadius);
                // Optional positions: use NaN for absent
                if (item.harvestingResourcePosition != null) {
                    setFloat64(tickDoubles, dOff + 10, item.harvestingResourcePosition.x);
                    setFloat64(tickDoubles, dOff + 11, item.harvestingResourcePosition.y);
                } else {
                    setFloat64(tickDoubles, dOff + 10, Double.NaN);
                    setFloat64(tickDoubles, dOff + 11, Double.NaN);
                }
                if (item.buildingPosition != null) {
                    setFloat64(tickDoubles, dOff + 12, item.buildingPosition.x);
                    setFloat64(tickDoubles, dOff + 13, item.buildingPosition.y);
                } else {
                    setFloat64(tickDoubles, dOff + 12, Double.NaN);
                    setFloat64(tickDoubles, dOff + 13, Double.NaN);
                }
                if (item.factoryRallyPoint != null) {
                    setFloat64(tickDoubles, dOff + 14, item.factoryRallyPoint.x);
                    setFloat64(tickDoubles, dOff + 15, item.factoryRallyPoint.y);
                } else {
                    setFloat64(tickDoubles, dOff + 14, Double.NaN);
                    setFloat64(tickDoubles, dOff + 15, Double.NaN);
                }

                // Int32Array: 4 ints per item
                setInt32(tickInts, iOff + 0, item.id);
                setInt32(tickInts, iOff + 1, item.itemTypeId);
                setInt32(tickInts, iOff + 2, item.baseId);
                setInt32(tickInts, iOff + 3, item.constructingBaseItemTypeId);

                // Uint8Array: 1 byte flags per item
                int flags = 0;
                if (item.contained) flags |= 1;
                if (item.idle) flags |= 2;
                if (item.containingItemTypeIds != null && item.containingItemTypeIds.length > 0) flags |= 4;
                if (item.factoryBuildQueue != null && item.factoryBuildQueue.length > 0) flags |= 8;
                setUint8(tickFlags, i, flags);

                // ContainingIds: prefix-length encoding
                if (item.containingItemTypeIds != null && item.containingItemTypeIds.length > 0) {
                    setInt32(containingIds, containingOffset++, item.containingItemTypeIds.length);
                    for (int cid : item.containingItemTypeIds) {
                        setInt32(containingIds, containingOffset++, cid);
                    }
                }

                // FactoryBuildQueue: prefix-length encoding
                if (item.factoryBuildQueue != null && item.factoryBuildQueue.length > 0) {
                    setInt32(factoryQueueIds, factoryQueueOffset++, item.factoryBuildQueue.length);
                    for (int qid : item.factoryBuildQueue) {
                        setInt32(factoryQueueIds, factoryQueueOffset++, qid);
                    }
                }
            }

            array.set(TICK_DOUBLES, tickDoubles);
            array.set(TICK_INTS, tickInts);
            array.set(TICK_FLAGS, tickFlags);
            array.set(TICK_CONTAINING_IDS, containingIds);
            array.set(TICK_FACTORY_QUEUE_IDS, factoryQueueIds);
        }

        // Encode killed items
        NativeSimpleSyncBaseItemTickInfo[] killed = tickInfo.killedSyncBaseItems;
        int killedCount = killed != null ? killed.length : 0;
        setArrayInt(array, TICK_KILLED_COUNT, killedCount);

        if (killedCount > 0) {
            JSObject killedDoubles = createFloat64Array(killedCount * KILLED_DOUBLES_PER_ITEM);
            JSObject killedInts = createInt32Array(killedCount * KILLED_INTS_PER_ITEM);
            JSObject killedFlags = createUint8Array(killedCount);

            for (int i = 0; i < killedCount; i++) {
                NativeSimpleSyncBaseItemTickInfo k = killed[i];
                setFloat64(killedDoubles, i * 2, k.x);
                setFloat64(killedDoubles, i * 2 + 1, k.y);
                setInt32(killedInts, i * 2, k.id);
                setInt32(killedInts, i * 2 + 1, k.itemTypeId);
                setUint8(killedFlags, i, k.contained ? 1 : 0);
            }

            array.set(TICK_KILLED_DOUBLES, killedDoubles);
            array.set(TICK_KILLED_INTS, killedInts);
            array.set(TICK_KILLED_FLAGS, killedFlags);
        }

        // Encode remove IDs as Int32Array
        int[] removeIds = tickInfo.removeSyncBaseItemIds;
        if (removeIds != null && removeIds.length > 0) {
            JSObject removeArr = createInt32Array(removeIds.length);
            for (int i = 0; i < removeIds.length; i++) {
                setInt32(removeArr, i, removeIds[i]);
            }
            array.set(TICK_REMOVE_IDS, removeArr);
        }
    }

    /**
     * Encode a single NativeSyncBaseItemTickInfo (for SYNC_ITEM_START_SPAWNED/SYNC_ITEM_IDLE)
     * using the same TypedArray format with N=1.
     */
    private static void marshallSingleItemTypedArrays(JsArray<Object> array, NativeSyncBaseItemTickInfo item) {
        if (item == null) {
            setArrayInt(array, TICK_ITEM_COUNT, 0);
            return;
        }
        setArrayInt(array, TICK_ITEM_COUNT, 1);

        JSObject tickDoubles = createFloat64Array(DOUBLES_PER_ITEM);
        JSObject tickInts = createInt32Array(INTS_PER_ITEM);
        JSObject tickFlags = createUint8Array(1);

        setFloat64(tickDoubles, 0, item.x);
        setFloat64(tickDoubles, 1, item.y);
        setFloat64(tickDoubles, 2, item.z);
        setFloat64(tickDoubles, 3, item.angle);
        setFloat64(tickDoubles, 4, item.turretAngle);
        setFloat64(tickDoubles, 5, item.spawning);
        setFloat64(tickDoubles, 6, item.buildup);
        setFloat64(tickDoubles, 7, item.health);
        setFloat64(tickDoubles, 8, item.constructing);
        setFloat64(tickDoubles, 9, item.maxContainingRadius);
        if (item.harvestingResourcePosition != null) {
            setFloat64(tickDoubles, 10, item.harvestingResourcePosition.x);
            setFloat64(tickDoubles, 11, item.harvestingResourcePosition.y);
        } else {
            setFloat64(tickDoubles, 10, Double.NaN);
            setFloat64(tickDoubles, 11, Double.NaN);
        }
        if (item.buildingPosition != null) {
            setFloat64(tickDoubles, 12, item.buildingPosition.x);
            setFloat64(tickDoubles, 13, item.buildingPosition.y);
        } else {
            setFloat64(tickDoubles, 12, Double.NaN);
            setFloat64(tickDoubles, 13, Double.NaN);
        }
        if (item.factoryRallyPoint != null) {
            setFloat64(tickDoubles, 14, item.factoryRallyPoint.x);
            setFloat64(tickDoubles, 15, item.factoryRallyPoint.y);
        } else {
            setFloat64(tickDoubles, 14, Double.NaN);
            setFloat64(tickDoubles, 15, Double.NaN);
        }

        setInt32(tickInts, 0, item.id);
        setInt32(tickInts, 1, item.itemTypeId);
        setInt32(tickInts, 2, item.baseId);
        setInt32(tickInts, 3, item.constructingBaseItemTypeId);

        int flags = 0;
        if (item.contained) flags |= 1;
        if (item.idle) flags |= 2;
        if (item.containingItemTypeIds != null && item.containingItemTypeIds.length > 0) flags |= 4;
        if (item.factoryBuildQueue != null && item.factoryBuildQueue.length > 0) flags |= 8;
        setUint8(tickFlags, 0, flags);

        array.set(TICK_DOUBLES, tickDoubles);
        array.set(TICK_INTS, tickInts);
        array.set(TICK_FLAGS, tickFlags);

        // ContainingIds
        if (item.containingItemTypeIds != null && item.containingItemTypeIds.length > 0) {
            int totalSize = 1 + item.containingItemTypeIds.length;
            JSObject containingIds = createInt32Array(totalSize);
            setInt32(containingIds, 0, item.containingItemTypeIds.length);
            for (int i = 0; i < item.containingItemTypeIds.length; i++) {
                setInt32(containingIds, i + 1, item.containingItemTypeIds[i]);
            }
            array.set(TICK_CONTAINING_IDS, containingIds);
        }

        // FactoryBuildQueue
        if (item.factoryBuildQueue != null && item.factoryBuildQueue.length > 0) {
            int totalSize = 1 + item.factoryBuildQueue.length;
            JSObject factoryQueueIds = createInt32Array(totalSize);
            setInt32(factoryQueueIds, 0, item.factoryBuildQueue.length);
            for (int i = 0; i < item.factoryBuildQueue.length; i++) {
                setInt32(factoryQueueIds, i + 1, item.factoryBuildQueue[i]);
            }
            array.set(TICK_FACTORY_QUEUE_IDS, factoryQueueIds);
        }
    }

    // ============ TypedArray creation and access helpers ============

    @JSBody(params = {"size"}, script = "return new Float64Array(size);")
    private static native JSObject createFloat64Array(int size);

    @JSBody(params = {"size"}, script = "return new Int32Array(size);")
    private static native JSObject createInt32Array(int size);

    @JSBody(params = {"size"}, script = "return new Uint8Array(size);")
    private static native JSObject createUint8Array(int size);

    @JSBody(params = {"arr", "index", "value"}, script = "arr[index] = value;")
    private static native void setFloat64(JSObject arr, int index, double value);

    @JSBody(params = {"arr", "index", "value"}, script = "arr[index] = value;")
    private static native void setInt32(JSObject arr, int index, int value);

    @JSBody(params = {"arr", "index", "value"}, script = "arr[index] = value;")
    private static native void setUint8(JSObject arr, int index, int value);

    // ============ Legacy NativeTickInfo conversion (no longer used for tick encoding) ============

    private static JsNativeTickInfo convertNativeTickInfoToJs(NativeTickInfo nativeTickInfo) {
        if (nativeTickInfo == null) {
            return null;
        }

        JsNativeTickInfo jsTickInfo = JsNativeTickInfo.create();
        jsTickInfo.setResources(nativeTickInfo.resources);
        jsTickInfo.setHouseSpace(nativeTickInfo.houseSpace);

        // Convert updatedNativeSyncBaseItemTickInfos
        if (nativeTickInfo.updatedNativeSyncBaseItemTickInfos != null) {
            JsNativeSyncBaseItemTickInfo[] jsUpdated = new JsNativeSyncBaseItemTickInfo[nativeTickInfo.updatedNativeSyncBaseItemTickInfos.length];
            for (int i = 0; i < nativeTickInfo.updatedNativeSyncBaseItemTickInfos.length; i++) {
                jsUpdated[i] = convertNativeSyncBaseItemTickInfoToJs(nativeTickInfo.updatedNativeSyncBaseItemTickInfos[i]);
            }
            jsTickInfo.setUpdatedNativeSyncBaseItemTickInfos(jsUpdated);
        } else {
            jsTickInfo.setUpdatedNativeSyncBaseItemTickInfos(new JsNativeSyncBaseItemTickInfo[0]);
        }

        // Convert killedSyncBaseItems
        if (nativeTickInfo.killedSyncBaseItems != null) {
            JsNativeSimpleSyncBaseItemTickInfo[] jsKilled = new JsNativeSimpleSyncBaseItemTickInfo[nativeTickInfo.killedSyncBaseItems.length];
            for (int i = 0; i < nativeTickInfo.killedSyncBaseItems.length; i++) {
                jsKilled[i] = convertNativeSimpleSyncBaseItemTickInfoToJs(nativeTickInfo.killedSyncBaseItems[i]);
            }
            jsTickInfo.setKilledSyncBaseItems(jsKilled);
        } else {
            jsTickInfo.setKilledSyncBaseItems(new JsNativeSimpleSyncBaseItemTickInfo[0]);
        }

        // Convert removeSyncBaseItemIds
        if (nativeTickInfo.removeSyncBaseItemIds != null) {
            jsTickInfo.setRemoveSyncBaseItemIds(nativeTickInfo.removeSyncBaseItemIds);
        } else {
            jsTickInfo.setRemoveSyncBaseItemIds(new int[0]);
        }

        return jsTickInfo;
    }

    private static JsNativeSyncBaseItemTickInfo convertNativeSyncBaseItemTickInfoToJs(NativeSyncBaseItemTickInfo info) {
        if (info == null) {
            return null;
        }

        JsNativeSyncBaseItemTickInfo jsInfo = JsNativeSyncBaseItemTickInfo.create();
        jsInfo.setId(info.id);
        jsInfo.setItemTypeId(info.itemTypeId);
        jsInfo.setX(info.x);
        jsInfo.setY(info.y);
        jsInfo.setZ(info.z);
        jsInfo.setAngle(info.angle);
        jsInfo.setBaseId(info.baseId);
        jsInfo.setTurretAngle(info.turretAngle);
        jsInfo.setSpawning(info.spawning);
        jsInfo.setBuildup(info.buildup);
        jsInfo.setHealth(info.health);
        jsInfo.setConstructing(info.constructing);
        jsInfo.setConstructingBaseItemTypeId(info.constructingBaseItemTypeId);

        if (info.harvestingResourcePosition != null) {
            jsInfo.setHarvestingResourcePosition(convertNativeDecimalPositionToJs(info.harvestingResourcePosition));
        }
        if (info.buildingPosition != null) {
            jsInfo.setBuildingPosition(convertNativeDecimalPositionToJs(info.buildingPosition));
        }
        if (info.factoryRallyPoint != null) {
            jsInfo.setFactoryRallyPoint(convertNativeDecimalPositionToJs(info.factoryRallyPoint));
        }

        if (info.containingItemTypeIds != null) {
            jsInfo.setContainingItemTypeIds(info.containingItemTypeIds);
        }
        if (info.factoryBuildQueue != null) {
            jsInfo.setFactoryBuildQueue(info.factoryBuildQueue);
        }
        jsInfo.setMaxContainingRadius(info.maxContainingRadius);
        jsInfo.setContained(info.contained);
        jsInfo.setIdle(info.idle);

        return jsInfo;
    }

    private static JsNativeSimpleSyncBaseItemTickInfo convertNativeSimpleSyncBaseItemTickInfoToJs(NativeSimpleSyncBaseItemTickInfo info) {
        if (info == null) {
            return null;
        }

        JsNativeSimpleSyncBaseItemTickInfo jsInfo = JsNativeSimpleSyncBaseItemTickInfo.create();
        jsInfo.setId(info.id);
        jsInfo.setItemTypeId(info.itemTypeId);
        jsInfo.setContained(info.contained);
        jsInfo.setX(info.x);
        jsInfo.setY(info.y);

        return jsInfo;
    }

    private static JsNativeDecimalPosition convertNativeDecimalPositionToJs(NativeDecimalPosition pos) {
        if (pos == null) {
            return null;
        }
        return JsNativeDecimalPosition.create(pos.x, pos.y);
    }
}
