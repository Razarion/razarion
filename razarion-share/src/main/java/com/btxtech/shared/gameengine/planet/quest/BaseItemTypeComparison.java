package com.btxtech.shared.gameengine.planet.quest;

import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.packets.QuestProgressInfo;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.GameLogicService;
import com.btxtech.shared.gameengine.planet.bot.BotService;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;

import jakarta.inject.Inject;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.logging.Logger;

/**
 * User: Razarion contributors Date: 18.07.2010 Time: 21:06:41
 */

public class BaseItemTypeComparison extends AbstractBaseItemComparison {
    private final Logger logger = Logger.getLogger(BaseItemTypeComparison.class.getName());

    private final ItemTypeService itemTypeService;

    private final BaseItemService baseItemService;
    private Map<BaseItemType, Integer> remaining;
    private Map<BaseItemType, Integer> total;
    private Set<Integer> botIds;

    @Inject
    public BaseItemTypeComparison(GameLogicService gameLogicService, BotService botService, BaseItemService baseItemService, ItemTypeService itemTypeService) {
        super(gameLogicService, botService, baseItemService);
        this.baseItemService = baseItemService;
        this.itemTypeService = itemTypeService;
    }

    public void init(Map<BaseItemType, Integer> baseItemType, String includeExistingUserId, Set<Integer> botIds) {
        init(baseItemType, includeExistingUserId, botIds, false);
    }

    public void init(Map<BaseItemType, Integer> baseItemType, String includeExistingUserId, Set<Integer> botIds, boolean isSellMode) {
        remaining = new HashMap<>();
        if (includeExistingUserId != null) {
            PlayerBaseFull playerBaseFull = (PlayerBaseFull) baseItemService.getPlayerBase4UserId(includeExistingUserId);
            if (playerBaseFull != null) {
                baseItemType.forEach((existingBaseItemType, count) -> {
                    int existing = playerBaseFull.findItemsOfType(existingBaseItemType.getId()).size();
                    if (isSellMode) {
                        // For SELL: can only sell what you have
                        int canSell = Math.min(count, existing);
                        if (canSell > 0) {
                            remaining.put(existingBaseItemType, canSell);
                        }
                    } else {
                        // For SYNC_ITEM_CREATED: reduce by what you already have
                        if (count > existing) {
                            remaining.put(existingBaseItemType, count - existing);
                        }
                    }
                });
            } else if (isSellMode) {
                // No base, nothing to sell - quest is already fulfilled
            } else {
                remaining.putAll(baseItemType);
            }
        } else {
            remaining.putAll(baseItemType);
        }
        total = new HashMap<>(baseItemType);
        this.botIds = botIds;
    }

    @Override
    protected void privateOnSyncBaseItem(SyncBaseItem syncBaseItem) {
        if (!isTargetAllowed(botIds, syncBaseItem)) {
            return;
        }
        Integer remainingCount = remaining.get(syncBaseItem.getBaseItemType());
        if (remainingCount == null) {
            return;
        }
        remainingCount--;
        if (remainingCount == 0) {
            remaining.remove(syncBaseItem.getBaseItemType());
        } else {
            remaining.put(syncBaseItem.getBaseItemType(), remainingCount);
        }
        onProgressChanged();
    }

    @Override
    public boolean isFulfilled() {
        return remaining.isEmpty();
    }

    @Override
    public void fillGenericComparisonValues(BackupComparisionInfo backupComparisionInfo) {
        for (Map.Entry<BaseItemType, Integer> entry : remaining.entrySet()) {
            backupComparisionInfo.addRemainingItemType(entry.getKey(), entry.getValue());
        }
    }

    @Override
    public void restoreFromGenericComparisonValue(BackupComparisionInfo backupComparisionInfo) {
        if (backupComparisionInfo.getRemainingItemTypes() == null) {
            // Backed up with nothing remaining: fulfilled, but not yet passed. Restoring that would
            // leave a fulfilled quest nobody passes, so the quest starts over instead.
            logger.info("BaseItemTypeComparison.restore() nothing remaining in backup, quest starts over: " + backupComparisionInfo);
            return;
        }
        remaining.clear();
        backupComparisionInfo.iterateOverRemainingItemType((itemTypeId, remainingCount) -> remaining.put(itemTypeService.getBaseItemType(itemTypeId), remainingCount));
    }

    @Override
    public QuestProgressInfo generateQuestProgressInfo() {
        Map<Integer, Integer> typeCount = new HashMap<>();
        for (Map.Entry<BaseItemType, Integer> entry : total.entrySet()) {
            Integer remaining = this.remaining.get(entry.getKey());
            if (remaining == null) {
                remaining = 0;
            }
            int count = entry.getValue() - remaining;
            typeCount.put(entry.getKey().getId(), count);
        }
        return new QuestProgressInfo().setTypeCount(typeCount).setBotBasesInformation(setupBotBasesInformation(botIds));
    }
}