package com.btxtech.shared.gameengine.planet;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.BoxItemPosition;
import com.btxtech.shared.dto.BoxRegionConfig;
import com.btxtech.shared.dto.InitialSlaveSyncItemInfo;
import com.btxtech.shared.gameengine.InitializeService;
import com.btxtech.shared.gameengine.InventoryTypeService;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.datatypes.BoxContent;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.InventoryItem;
import com.btxtech.shared.gameengine.datatypes.exception.ItemDoesNotExistException;
import com.btxtech.shared.gameengine.datatypes.exception.PositionCanNotBeFoundException;
import com.btxtech.shared.gameengine.datatypes.itemtype.BoxItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.BoxItemTypePossibility;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBoxItemInfo;
import com.btxtech.shared.gameengine.planet.bot.BotService;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncBoxItem;
import com.btxtech.shared.utils.MathHelper;

import jakarta.inject.Inject;
import jakarta.inject.Provider;
import jakarta.inject.Singleton;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.stream.Collectors;

/**
 * Created by Beat
 * 16.07.2016.
 */
@Singleton
public class BoxService {
    private static final long TICK_TO_SLEEP_MS = 10 * PlanetService.TICKS_PER_SECONDS;
    private final Logger logger = Logger.getLogger(BoxService.class.getName());
    private final SyncItemContainerServiceImpl syncItemContainerService;
    private final ItemTypeService itemTypeService;
    private final GameLogicService gameLogicService;
    private final InventoryTypeService inventoryTypeService;
    // A provider: the bot service reaches the box service through the base item service
    private final Provider<BotService> botService;
    private final Map<Integer, SyncBoxItem> boxes = new HashMap<>();
    private GameEngineMode gameEngineMode;
    private Collection<BoxRegion> boxRegion;
    private long ticksSinceLastCheck;

    @Inject
    public BoxService(InventoryTypeService inventoryTypeService,
                      GameLogicService gameLogicService,
                      ItemTypeService itemTypeService,
                      SyncItemContainerServiceImpl syncItemContainerService,
                      InitializeService initializeService,
                      Provider<BotService> botService) {
        this.botService = botService;
        this.inventoryTypeService = inventoryTypeService;
        this.gameLogicService = gameLogicService;
        this.itemTypeService = itemTypeService;
        this.syncItemContainerService = syncItemContainerService;
        initializeService.receivePlanetActivationEvent(this::onPlanetActivation);
    }

    private void onPlanetActivation(PlanetActivationEvent planetActivationEvent) {
        switch (planetActivationEvent.getType()) {
            case INITIALIZE:
                setup(planetActivationEvent);
                break;
            case STOP:
                stop();
                break;
            default:
                throw new IllegalArgumentException("BoxService.onPlanetActivation() can not handle: " + planetActivationEvent.getType());
        }
    }

    private void setup(PlanetActivationEvent planetActivationEvent) {
        synchronized (boxes) {
            boxes.clear();
        }
        gameEngineMode = planetActivationEvent.getGameEngineMode();
    }

    /** Same as {@link ResourceService#clearSlave()}, for the boxes. */
    public void clearSlave() {
        synchronized (boxes) {
            for (SyncBoxItem syncBoxItem : new ArrayList<>(boxes.values())) {
                try {
                    gameLogicService.onBoxDeleted(syncBoxItem, BoxDeletionReason.EXPIRED);
                } catch (Throwable t) {
                    logger.log(Level.WARNING, "BoxService.clearSlave failed for box id=" + syncBoxItem.getId() + ": " + t.getMessage(), t);
                }
            }
            boxes.clear();
        }
    }

    public void setupSlave(InitialSlaveSyncItemInfo initialSlaveSyncItemInfo) {
        if (initialSlaveSyncItemInfo.getSyncBoxItemInfos() != null) {
            for (SyncBoxItemInfo syncBoxItemInfo : initialSlaveSyncItemInfo.getSyncBoxItemInfos()) {
                try {
                    createSyncBoxItemSlave(syncBoxItemInfo);
                } catch (Throwable t) {
                    logger.log(Level.WARNING, "BoxService.setupSlave failed for box id=" + syncBoxItemInfo.getId() + ": " + t.getMessage(), t);
                }
            }
        }
    }

    private void stop() {
        synchronized (boxes) {
            boxes.clear();
        }
        boxRegion = null;
    }

    public void startBoxRegions(Collection<BoxRegionConfig> boxRegionConfigs) {
        boxRegion = boxRegionConfigs.stream().map(BoxRegion::new).collect(Collectors.toList());
        ticksSinceLastCheck = 0;
    }

    public void stopBoxRegions() {
        boxRegion = null;
        synchronized (boxes) {
            Collection<SyncBoxItem> tmp = new ArrayList<>(boxes.values());
            tmp.forEach(syncBoxItem -> {
                removeSyncBox(syncBoxItem);
                gameLogicService.onBoxDeleted(syncBoxItem, BoxDeletionReason.REGION_STOPPED);
            });
            boxes.clear();
        }
    }

    public void dropBoxes(List<BoxItemPosition> boxItemPositions) {
        for (BoxItemPosition boxItemPosition : boxItemPositions) {
            dropBox(boxItemPosition.getBoxItemTypeId(), boxItemPosition.getPosition(), boxItemPosition.getRotationZ());
        }
    }

    public SyncBoxItem dropBox(Integer boxItemTypeId, DecimalPosition position2d, double zRotation) {
        BoxItemType boxItemType = itemTypeService.getBoxItemType(boxItemTypeId);
        SyncBoxItem syncBoxItem = syncItemContainerService.createSyncBoxItem(boxItemType, position2d, zRotation);
        int ttlTicks = Integer.MAX_VALUE;
        if (boxItemType.getTtl() != null) {
            ttlTicks = boxItemType.getTtl() * PlanetService.TICKS_PER_SECONDS;
        }
        syncBoxItem.setup(ttlTicks);
        synchronized (boxes) {
            boxes.put(syncBoxItem.getId(), syncBoxItem);
        }
        gameLogicService.onBoxCreated(syncBoxItem);
        return syncBoxItem;
    }

    public void onSyncBoxItemPicked(SyncBoxItem box, SyncBaseItem picker) {
        if (gameEngineMode != GameEngineMode.MASTER) {
            return;
        }

        removeSyncBox(box);
        gameLogicService.onBoxDeleted(box, BoxDeletionReason.PICKED);
        if (picker.getBase().isAbandoned()) {
            return;
        }

        BoxContent boxContent = new BoxContent();
        box.getBoxItemType().getBoxItemTypePossibilities().stream()
                .filter(boxItemTypePossibility -> MathHelper.isRandomPossibility(boxItemTypePossibility.getPossibility()))
                .forEach(boxItemTypePossibility -> setupBoxContent(boxItemTypePossibility, boxContent));

        gameLogicService.onBoxPicked(box, picker, boxContent);
    }

    public void onSlaveSyncBoxItemChanged(SyncBoxItemInfo syncBoxItemInfo) {
        SyncBoxItem syncBoxItem = boxes.get(syncBoxItemInfo.getId());
        if (syncBoxItem == null) {
            createSyncBoxItemSlave(syncBoxItemInfo);
        } else {
            throw new IllegalArgumentException("BoxService.onSlaveSyncBoxItemChanged() SyncBoxItem already exists: " + syncBoxItemInfo);
        }
    }

    private void createSyncBoxItemSlave(SyncBoxItemInfo syncBoxItemInfo) {
        BoxItemType boxItemType = itemTypeService.getBoxItemType(syncBoxItemInfo.getBoxItemTypeId());
        SyncBoxItem syncBoxItem = syncItemContainerService.createSyncBoxItemSlave(boxItemType, syncBoxItemInfo.getId(), syncBoxItemInfo.getSyncPhysicalAreaInfo().getPosition(), syncBoxItemInfo.getSyncPhysicalAreaInfo().getAngle());
        syncBoxItem.setup(Integer.MAX_VALUE);
        synchronized (boxes) {
            boxes.put(syncBoxItem.getId(), syncBoxItem);
        }
        gameLogicService.onBoxCreated(syncBoxItem);
    }

    public void removeSyncBoxSlave(SyncBoxItem box) {
        removeSyncBox(box);
        gameLogicService.onBoxDeleted(box, BoxDeletionReason.SLAVE_REMOVED);
    }


    private void removeSyncBox(SyncBoxItem box) {
        box.kill();
        syncItemContainerService.destroySyncItem(box);
        synchronized (boxes) {
            boxes.remove(box.getId());
        }
    }

    private void setupBoxContent(BoxItemTypePossibility boxItemTypePossibility, BoxContent boxContent) {
        if (boxItemTypePossibility.getInventoryItemId() != null) {
            InventoryItem inventoryItem = inventoryTypeService.getInventoryItem(boxItemTypePossibility.getInventoryItemId());
            boxContent.addInventoryItem(inventoryItem);
//            gameLogicService.onInventoryItemFromBox(userContext, syncBoxItem, boxItemTypePossibility);
        } else if (boxItemTypePossibility.getInventoryArtifactId() != null) {
            boxContent.addInventoryArtifact(inventoryTypeService.getInventoryArtifact(boxItemTypePossibility.getInventoryArtifactId()));
        } else if (boxItemTypePossibility.getCrystals() != null) {
            boxContent.addCrystals(boxItemTypePossibility.getCrystals());
        } else {
            throw new IllegalArgumentException("Can not handle boxItemTypePossibility: " + boxItemTypePossibility);
        }
    }

    /** The box, or null if it is gone. */
    public SyncBoxItem findSyncBoxItem(int id) {
        return boxes.get(id);
    }

    public SyncBoxItem getSyncBoxItem(int id) {
        SyncBoxItem syncBoxItem = boxes.get(id);
        if (syncBoxItem == null) {
            throw new ItemDoesNotExistException(id);
        }
        return syncBoxItem;
    }

    public void tick() {
        try {
            if (boxRegion == null) {
                return;
            }
            ticksSinceLastCheck++;
            if (ticksSinceLastCheck < TICK_TO_SLEEP_MS) {
                return;
            }
            ticksSinceLastCheck = 0;
            Collection<SyncBoxItem> boxesToRemove;
            synchronized (boxes) {
                boxesToRemove = boxes.values().stream().filter(syncBoxItem -> !syncBoxItem.tickTtl((int) TICK_TO_SLEEP_MS)).collect(Collectors.toList());
            }
            // A box somebody is on the way to waits for him. It used to vanish in front of the units, which
            // then stood where it had been (playtest 2026-12-29: gone 8 s after the pick order). Its time is
            // up all the same: it goes with the first check after the last picker gave up.
            boxesToRemove.removeIf(this::isBeingPicked);
            boxesToRemove.forEach(syncBoxItem -> {
                removeSyncBox(syncBoxItem);
                gameLogicService.onBoxDeleted(syncBoxItem, BoxDeletionReason.EXPIRED);
            });
            boxRegion.forEach(this::handleBoxRegion);
        } catch (Throwable t) {
            logger.log(Level.WARNING, t.getMessage(), t);
        }
    }

    private boolean isBeingPicked(SyncBoxItem syncBoxItem) {
        return syncItemContainerService.iterateOverBaseItems(false, false, false,
                syncBaseItem -> syncBaseItem.isPicking(syncBoxItem) ? true : null);
    }

    private void handleBoxRegion(BoxRegion boxRegion) {
        if (boxRegion.tick(TICK_TO_SLEEP_MS)) {
            try {
                dropRegionBoxes(boxRegion);
                boxRegion.setupNextDropTime();
            } catch (Exception e) {
                logger.log(Level.WARNING, e.getMessage(), e);
            }
        }
    }

    private void dropRegionBoxes(BoxRegion boxRegion) {
        BoxItemType boxItemType = itemTypeService.getBoxItemType(boxRegion.getBoxRegionConfig().getBoxItemTypeId());
        for (int i = 0; i < boxRegion.getBoxRegionConfig().getCount(); i++) {
            try {
                DecimalPosition position = syncItemContainerService.getFreeRandomPosition(boxItemType.getTerrainType(), boxItemType.getRadius() + boxRegion.getBoxRegionConfig().getMinDistanceToItems(), true, boxRegion.getBoxRegionConfig().getRegion());
                dropBox(boxItemType.getId(), position, MathHelper.getRandomAngle());
            } catch (PositionCanNotBeFoundException e) {
                logger.warning("Can not find free place for box item type " + boxItemType.getId() + " in region: " + e.getMessage());
            }
        }
    }

    public List<SyncBoxItemInfo> getSyncBoxItemInfos() {
        List<SyncBoxItemInfo> syncBoxItemInfos = new ArrayList<>();
        synchronized (boxes) {
            for (SyncBoxItem syncBoxItem : boxes.values()) {
                syncBoxItemInfos.add(syncBoxItem.getSyncInfo());
            }
        }
        return syncBoxItemInfos;
    }

    public void onSyncBaseItemKilled(SyncBaseItem syncBaseItem) {
        Integer dropBoxItemTypeId = syncBaseItem.getBaseItemType().getDropBoxItemTypeId();
        if (dropBoxItemTypeId == null) {
            return;
        }
        if (syncBaseItem.isSpawning()) {
            return;
        }
        if (!syncBaseItem.isBuildup()) {
            return;
        }
        Integer botId = syncBaseItem.getBase().getBotId();
        if (botId != null && botService.get().isNoBoxDrop(botId)) {
            return;
        }
        if (MathHelper.isRandomPossibility(syncBaseItem.getDropBoxPossibility())) {
            dropBox(dropBoxItemTypeId, syncBaseItem.getAbstractSyncPhysical().getPosition(), MathHelper.getRandomAngle());
        }
    }
}
