package com.btxtech.client.jso.facade;

import com.btxtech.client.jso.JsObject;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.BaseItemPlacerConfig;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.datatypes.config.ComparisonConfig;
import com.btxtech.shared.gameengine.datatypes.config.ConditionTrigger;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.ItemContainerType;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.utils.CollectionUtils;
import com.btxtech.uiservice.control.GameEngineControl;
import com.btxtech.uiservice.control.GameUiControl;
import com.btxtech.shared.gameengine.datatypes.config.QuestConfig;
import com.btxtech.uiservice.item.BaseItemUiService;
import com.btxtech.uiservice.item.SyncBaseItemMonitor;
import com.btxtech.uiservice.item.SyncBaseItemState;
import com.btxtech.uiservice.itemplacer.BaseItemPlacerService;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSFunctor;
import org.teavm.jso.JSObject;

import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Creates a JS proxy for ItemCockpitBridge.
 * Handles cockpit commands (build, fabricate, sell, unload) and state callbacks.
 */
public class JsItemCockpitBridge {
    private static final Logger logger = Logger.getLogger(JsItemCockpitBridge.class.getName());
    /** Around the player's own building in the region: the next building of his base stands next to it. */
    private static final double BUILD_OPEN_SEARCH_RADIUS = 25.0;
    /**
     * The first building in the region, around the middle of the picture: wide enough to find
     * ground clear of other bases on a crowded beach (every Phase 2 base of 13.12. stood within
     * x 80-155, y 345-390), within BaseItemPlacer's limit of 100 x 100. Only the ground on screen
     * can be judged, the rest is refused, so a wider circle only finds fewer spots, never wrong ones.
     */
    private static final double FIRST_BUILD_OPEN_SEARCH_RADIUS = 45.0;

    private static JSObject cockpitStateCallback;
    private static SyncBaseItemMonitor watchedContainerMonitor;
    private static SyncBaseItemMonitor watchedFactoryMonitor;
    private static JSObject watchedFactoryCallback;

    public static JSObject createProxy(GameEngineControl gameEngineControl,
                                       BaseItemPlacerService baseItemPlacerService,
                                       ItemTypeService itemTypeService,
                                       BaseItemUiService baseItemUiService,
                                       GameUiControl gameUiControl) {
        JsObject proxy = JsObject.create();

        // requestBuild(builderId: number, itemTypeId: number)
        setIntIntVoid(proxy, "requestBuild", (builderId, itemTypeId) -> {
            try {
                BaseItemType toBeBuild = itemTypeService.getBaseItemType(itemTypeId);
                BaseItemPlacerConfig config = new BaseItemPlacerConfig().baseItemCount(1).baseItemTypeId(itemTypeId);
                // A building the active quest wants in a region: open on a valid spot around the
                // middle of the picture, in the region if it reaches there. The Angular side has
                // taken the camera to the region first (quest 386: the Dockyard has to stand in the
                // water, and the players who failed never got there - 2026-09-30). Without the
                // spot the placer opens at the screen centre, as before.
                PlaceConfig region = questRegionFor(gameUiControl, itemTypeId);
                if (region != null) {
                    // Outside the region the building would stand and cost and the quest would not
                    // count it, without a word: it is refused there instead, saying why (2026-10-04).
                    config.allowedArea(region).allowedAreaText("Build it in the marked region");
                }
                DecimalPosition viewCenter = region != null ? baseItemUiService.getViewFieldCenter() : null;
                if (viewCenter != null) {
                    // The player's base stands together: radar and power plant of quest 396 next to
                    // the factory of 395, not wherever the camera is. The first one opens away
                    // from other players (phone playtest 2026-12-13, Hawk-36).
                    // On land only: the Dockyard (386, 435, 501) goes on the water, where no base
                    // grows around it, and keeps searching around the middle of the picture.
                    boolean land = toBeBuild.getPhysicalAreaConfig() == null
                            || toBeBuild.getPhysicalAreaConfig().getTerrainType() != TerrainType.WATER;
                    DecimalPosition ownBuilding = land ? baseItemUiService.findNearestOwnBuilding(region, viewCenter) : null;
                    PlaceConfig searchArea;
                    if (ownBuilding != null) {
                        searchArea = new PlaceConfig().position(ownBuilding).radius(BUILD_OPEN_SEARCH_RADIUS);
                    } else {
                        searchArea = new PlaceConfig().position(viewCenter).radius(land ? FIRST_BUILD_OPEN_SEARCH_RADIUS : BUILD_OPEN_SEARCH_RADIUS);
                    }
                    config.openInAllowedArea(true)
                            .preferredArea(region)
                            .openSearchArea(searchArea);
                }
                baseItemPlacerService.activate(config, true, (decimalPositions, rallyPoint) -> {
                    gameEngineControl.buildCmdIds(builderId, CollectionUtils.getFirst(decimalPositions), itemTypeId, rallyPoint);
                });
            } catch (Throwable t) {
                logger.log(Level.WARNING, "requestBuild failed", t);
            }
        });

        // requestFabricate(factoryIds: number[], itemTypeId: number)
        // Factories queue, so instead of skipping busy ones we pick the factory with the fewest
        // pending units (active + waiting) to load-balance the order across the selection.
        setArrayIntVoid(proxy, "requestFabricate", (jsFactoryIds, itemTypeId) -> {
            try {
                int[] factoryIds = jsArrayToIntArray(jsFactoryIds);
                int bestFactoryId = -1;
                int bestPending = Integer.MAX_VALUE;
                for (int factoryId : factoryIds) {
                    try {
                        SyncBaseItemMonitor monitor = baseItemUiService.monitorSyncItem(factoryId);
                        int pending = monitor.getConstructingBaseItemTypeId() != null ? 1 : 0;
                        int[] queue = monitor.getFactoryBuildQueue();
                        if (queue != null) {
                            pending += queue.length;
                        }
                        monitor.release();
                        if (pending < bestPending) {
                            bestPending = pending;
                            bestFactoryId = factoryId;
                        }
                    } catch (Exception e) {
                        // Skip if monitor not found
                    }
                }
                if (bestFactoryId >= 0) {
                    gameEngineControl.fabricateCmdIds(bestFactoryId, itemTypeId);
                } else if (factoryIds.length > 0) {
                    gameEngineControl.fabricateCmdIds(factoryIds[0], itemTypeId);
                }
            } catch (Throwable t) {
                logger.log(Level.WARNING, "requestFabricate failed", t);
            }
        });

        // requestCancelFactoryQueue(factoryId: number, queueIndex: number)
        // queueIndex is into the waiting queue only (the active unit is not cancelable).
        setIntIntVoid(proxy, "requestCancelFactoryQueue", (factoryId, queueIndex) -> {
            try {
                gameEngineControl.cancelFactoryQueueCmdIds(factoryId, queueIndex);
            } catch (Throwable t) {
                logger.log(Level.WARNING, "requestCancelFactoryQueue failed", t);
            }
        });

        // sellItems(itemIds: number[])
        setArrayVoid(proxy, "sellItems", (jsItemIds) -> {
            try {
                int[] itemIds = jsArrayToIntArray(jsItemIds);
                gameEngineControl.sellItemIds(itemIds);
            } catch (Throwable t) {
                logger.log(Level.WARNING, "sellItems failed", t);
            }
        });

        // surrenderBase()
        setVoid(proxy, "surrenderBase", () -> {
            try {
                gameEngineControl.surrenderBase();
            } catch (Throwable t) {
                logger.log(Level.WARNING, "surrenderBase failed", t);
            }
        });

        // requestUnload(containerId: number)
        setIntVoid(proxy, "requestUnload", (containerId) -> {
            try {
                SyncBaseItemMonitor monitor = baseItemUiService.monitorSyncItem(containerId);
                SyncBaseItemState state = monitor.getSyncBaseItemState();
                int[] containingIds = state.getContainingItemTypeIds();
                DecimalPosition containerPosition = state.getPosition2d();
                int containerTypeId = state.getSyncBaseItem().getItemTypeId();
                monitor.release();
                if (containingIds != null && containingIds.length > 0) {
                    int baseItemTypeId = containingIds[0];
                    BaseItemPlacerConfig config = new BaseItemPlacerConfig().baseItemCount(1).baseItemTypeId(baseItemTypeId);
                    PlaceConfig reach = unloadReach(itemTypeService, containerTypeId, containerPosition);
                    if (reach != null) {
                        BaseItemType containerType = itemTypeService.getBaseItemType(containerTypeId);
                        config.allowedArea(reach).allowedAreaText("Too far from the "
                                + (containerType != null ? containerType.getInternalName() : "transport"))
                                // The ground in reach that takes a unit can be a thin strip nobody
                                // finds by trying (quest 392): open the placer on it, in the quest's
                                // region if the quest has one.
                                .openInAllowedArea(true)
                                .preferredArea(activeQuestRegion(gameUiControl));
                    }
                    baseItemPlacerService.activate(config, true, (decimalPositions, rallyPoint) -> {
                        gameEngineControl.unloadContainerCmd(containerId, CollectionUtils.getFirst(decimalPositions));
                    });
                }
            } catch (Throwable t) {
                logger.log(Level.WARNING, "requestUnload failed", t);
            }
        });

        // setCockpitStateCallback(callback: () => void)
        setCallbackSetter(proxy, "setCockpitStateCallback", (callback) -> {
            cockpitStateCallback = callback;
        });

        // watchContainerCount(containerId: number, callback: (count: number) => void)
        setIntCallbackVoid(proxy, "watchContainerCount", (containerId, callback) -> {
            try {
                unwatchContainerMonitor();
                watchedContainerMonitor = baseItemUiService.monitorSyncItem(containerId);
                // Send initial count immediately
                int[] initialIds = watchedContainerMonitor.getSyncBaseItemState().getContainingItemTypeIds();
                int initialCount = initialIds != null ? initialIds.length : 0;
                callJsFunctionWithInt(callback, initialCount);
                // Listen for changes
                watchedContainerMonitor.setContainingChangeListener(monitor -> {
                    int[] ids = watchedContainerMonitor.getSyncBaseItemState().getContainingItemTypeIds();
                    int count = ids != null ? ids.length : 0;
                    callJsFunctionWithInt(callback, count);
                });
            } catch (Throwable t) {
                logger.log(Level.WARNING, "watchContainerCount failed", t);
            }
        });

        // unwatchContainerCount()
        setVoid(proxy, "unwatchContainerCount", () -> {
            unwatchContainerMonitor();
        });

        // watchFactoryQueue(factoryId: number, callback: (snapshot: number[]) => void)
        // snapshot = [activeTypeId (0 = idle), progressPermille (0..1000), ...waitingTypeIds]
        setIntCallbackVoid(proxy, "watchFactoryQueue", (factoryId, callback) -> {
            try {
                unwatchFactoryQueueMonitor();
                watchedFactoryMonitor = baseItemUiService.monitorSyncItem(factoryId);
                watchedFactoryCallback = callback;
                pushFactoryQueueSnapshot();
                watchedFactoryMonitor.setFactoryQueueChangeListener(monitor -> pushFactoryQueueSnapshot());
                watchedFactoryMonitor.setConstructingChangeListener(monitor -> pushFactoryQueueSnapshot());
            } catch (Throwable t) {
                logger.log(Level.WARNING, "watchFactoryQueue failed", t);
            }
        });

        // unwatchFactoryQueue()
        setVoid(proxy, "unwatchFactoryQueue", () -> {
            unwatchFactoryQueueMonitor();
        });

        return proxy;
    }

    private static void unwatchContainerMonitor() {
        if (watchedContainerMonitor != null) {
            watchedContainerMonitor.setContainingChangeListener(null);
            watchedContainerMonitor.release();
            watchedContainerMonitor = null;
        }
    }

    private static void unwatchFactoryQueueMonitor() {
        if (watchedFactoryMonitor != null) {
            watchedFactoryMonitor.setFactoryQueueChangeListener(null);
            watchedFactoryMonitor.setConstructingChangeListener(null);
            watchedFactoryMonitor.release();
            watchedFactoryMonitor = null;
        }
        watchedFactoryCallback = null;
    }

    private static void pushFactoryQueueSnapshot() {
        if (watchedFactoryMonitor == null || watchedFactoryCallback == null) {
            return;
        }
        JSObject snapshot = newJsArray();
        Integer activeTypeId = watchedFactoryMonitor.getConstructingBaseItemTypeId();
        double constructing = watchedFactoryMonitor.getConstructing();
        jsArrayPush(snapshot, activeTypeId != null ? activeTypeId : 0);
        // Warmup reports the -1 sentinel via getConstructing(); clamp negatives to 0.
        jsArrayPush(snapshot, constructing > 0 ? (int) Math.round(constructing * 1000) : 0);
        int[] queue = watchedFactoryMonitor.getFactoryBuildQueue();
        if (queue != null) {
            for (int typeId : queue) {
                jsArrayPush(snapshot, typeId);
            }
        }
        callJsFunctionWithArray(watchedFactoryCallback, snapshot);
    }

    /**
     * Called from Java when cockpit state changes (item count, house space, resources).
     */
    public static void notifyCockpitStateChanged() {
        if (cockpitStateCallback != null) {
            callJsFunction(cockpitStateCallback);
        }
    }

    /**
     * The circle a container can actually set a unit down in, as an allowed area for the placer.
     * <p>
     * Unloading has a condition building does not: the engine refuses a spot the container cannot
     * reach ({@code SyncItemContainer.allowedUnload}), and it refuses it in silence - the order is
     * dropped and the tick clears it. The placer knew nothing about that range, so it showed green
     * ground the ship could not serve, and the player tapped it and got nothing. Measured on quest
     * 392: the crossing works, the unload is where it ends.
     * <p>
     * The radius is the plain range, not range plus the container's own radius, which is what the
     * engine allows. The difference is the ship's hull, and giving it away buys a margin for a ship
     * that drifts a little while the placer is open - being slightly stricter than the engine is
     * the safe direction: everything the placer calls green is then really placeable.
     *
     * @return null when there is nothing to limit by - the placer then behaves as before
     */
    /** The region the active quest counts in, or null. */
    /** The region of the active quest when it counts buildings of this type there, else null. */
    private static PlaceConfig questRegionFor(GameUiControl gameUiControl, int itemTypeId) {
        QuestConfig quest = gameUiControl.getServerQuest();
        if (quest == null || quest.getConditionConfig() == null
                || quest.getConditionConfig().getConditionTrigger() != ConditionTrigger.SYNC_ITEM_POSITION) {
            return null;
        }
        ComparisonConfig comparison = quest.getConditionConfig().getComparisonConfig();
        if (comparison == null || comparison.getTypeCount() == null || !comparison.getTypeCount().containsKey(itemTypeId)) {
            return null;
        }
        return comparison.getPlaceConfig();
    }

    private static PlaceConfig activeQuestRegion(GameUiControl gameUiControl) {
        QuestConfig quest = gameUiControl.getServerQuest();
        if (quest == null || quest.getConditionConfig() == null || quest.getConditionConfig().getComparisonConfig() == null) {
            return null;
        }
        return quest.getConditionConfig().getComparisonConfig().getPlaceConfig();
    }

    private static PlaceConfig unloadReach(ItemTypeService itemTypeService, int containerTypeId,
                                           DecimalPosition containerPosition) {
        if (containerPosition == null) {
            return null;
        }
        BaseItemType containerType = itemTypeService.getBaseItemType(containerTypeId);
        ItemContainerType itemContainerType = containerType != null ? containerType.getItemContainerType() : null;
        if (itemContainerType == null) {
            return null;
        }
        return new PlaceConfig().position(containerPosition).radius(itemContainerType.getRange());
    }

    // --- JS array conversion ---

    @JSBody(params = {"jsArray"}, script =
            "var len = jsArray.length; var result = []; for (var i = 0; i < len; i++) { result[i] = jsArray[i] | 0; } return result;")
    private static native int[] jsArrayToIntArray(JSObject jsArray);

    // --- Functor interfaces ---

    @JSFunctor
    interface IntIntVoidCallback extends JSObject {
        void call(int a, int b);
    }

    @JSFunctor
    interface ArrayIntVoidCallback extends JSObject {
        void call(JSObject arr, int value);
    }

    @JSFunctor
    interface ArrayVoidCallback extends JSObject {
        void call(JSObject arr);
    }

    @JSFunctor
    interface IntVoidCallback extends JSObject {
        void call(int value);
    }

    @JSFunctor
    interface CallbackSetterCallback extends JSObject {
        void call(JSObject callback);
    }

    @JSFunctor
    interface IntCallbackVoidCallback extends JSObject {
        void call(int value, JSObject callback);
    }

    @JSFunctor
    interface VoidCallback extends JSObject {
        void call();
    }

    // --- setMethod helpers ---

    @JSBody(params = {"obj", "name", "fn"}, script = "obj[name] = fn;")
    private static native void setIntIntVoid(JSObject obj, String name, IntIntVoidCallback fn);

    @JSBody(params = {"obj", "name", "fn"}, script = "obj[name] = fn;")
    private static native void setArrayIntVoid(JSObject obj, String name, ArrayIntVoidCallback fn);

    @JSBody(params = {"obj", "name", "fn"}, script = "obj[name] = fn;")
    private static native void setArrayVoid(JSObject obj, String name, ArrayVoidCallback fn);

    @JSBody(params = {"obj", "name", "fn"}, script = "obj[name] = fn;")
    private static native void setIntVoid(JSObject obj, String name, IntVoidCallback fn);

    @JSBody(params = {"obj", "name", "fn"}, script = "obj[name] = fn;")
    private static native void setCallbackSetter(JSObject obj, String name, CallbackSetterCallback fn);

    @JSBody(params = {"obj", "name", "fn"}, script = "obj[name] = fn;")
    private static native void setIntCallbackVoid(JSObject obj, String name, IntCallbackVoidCallback fn);

    @JSBody(params = {"obj", "name", "fn"}, script = "obj[name] = fn;")
    private static native void setVoid(JSObject obj, String name, VoidCallback fn);

    @JSBody(params = {"fn"}, script = "fn();")
    private static native void callJsFunction(JSObject fn);

    @JSBody(params = {"fn", "value"}, script = "fn(value);")
    private static native void callJsFunctionWithInt(JSObject fn, int value);

    @JSBody(params = {}, script = "return [];")
    private static native JSObject newJsArray();

    @JSBody(params = {"arr", "value"}, script = "arr.push(value);")
    private static native void jsArrayPush(JSObject arr, int value);

    @JSBody(params = {"fn", "arr"}, script = "fn(arr);")
    private static native void callJsFunctionWithArray(JSObject fn, JSObject arr);
}
