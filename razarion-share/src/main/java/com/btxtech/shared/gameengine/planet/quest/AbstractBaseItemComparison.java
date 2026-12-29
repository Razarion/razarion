package com.btxtech.shared.gameengine.planet.quest;


import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.GameLogicService;
import com.btxtech.shared.gameengine.planet.bot.BotService;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;

import java.util.Iterator;
import java.util.Set;

/**
 * User: Razarion contributors Date: 12.01.2011 Time: 12:05:40
 */
public abstract class AbstractBaseItemComparison extends AbstractUpdatingComparison {

    private final BotService botService;
    private final BaseItemService baseItemService;
    /** From then on bots count in a quest against other players, whatever players there are. */
    static long BOTS_COUNT_AFTER_MILLIS = 10 * 60 * 1000L;
    /** {@link com.btxtech.shared.gameengine.datatypes.packets.QuestProgressInfo#getBotBasesInformation} while bots count in such a quest */
    static final String ALL_BOTS = "All bots";
    private AbstractConditionProgress abstractConditionTrigger;
    // Only set in a quest against other players
    private boolean playersOnly;
    private long playersOnlySince;
    private Boolean botsCountSent;

    public AbstractBaseItemComparison(GameLogicService gameLogicService, BotService botService, BaseItemService baseItemService) {
        super(gameLogicService);
        this.botService = botService;
        this.baseItemService = baseItemService;
    }

    protected abstract void privateOnSyncBaseItem(SyncBaseItem syncBaseItem);

    public final void onSyncBaseItem(SyncBaseItem syncBaseItem) {
        privateOnSyncBaseItem(syncBaseItem);
    }

    @Override
    public AbstractConditionProgress getAbstractConditionProgress() {
        return abstractConditionTrigger;
    }

    @Override
    public void setAbstractConditionProgress(AbstractConditionProgress abstractConditionProgress) {
        this.abstractConditionTrigger = abstractConditionProgress;
    }

    void setPlayersOnly() {
        playersOnly = true;
        playersOnlySince = System.currentTimeMillis();
    }

    @Override
    public void handleDeferredUpdate() {
        super.handleDeferredUpdate();
        // The player must see it when bots start or stop to count
        if (playersOnly && botsCountSent != null && botsCountSent != isBotsCount()) {
            onProgressChanged();
        }
    }

    private boolean isBotsCount() {
        return System.currentTimeMillis() - playersOnlySince >= BOTS_COUNT_AFTER_MILLIS
                || !baseItemService.hasOtherPlayerTarget(getAbstractConditionProgress().getUserId());
    }

    protected boolean isTargetAllowed(Set<Integer> botIds, SyncBaseItem syncBaseItem) {
        if (!playersOnly) {
            return isBotIdAllowed(botIds, syncBaseItem);
        }
        PlayerBase base = syncBaseItem.getBase();
        if (base.getCharacter().isHuman()) {
            return PlayerTargetRule.isOldEnough(base.getCreatedMillis());
        }
        return isBotsCount();
    }

    protected boolean isBotIdAllowed(Set<Integer> botIds, SyncBaseItem syncBaseItem) {
        if (botIds != null) {
            Integer botId = syncBaseItem.getBase().getBotId();
            if (botId == null) {
                return false;
            }
            return botIds.contains(botId);
        }
        return true;
    }


    protected String setupBotBasesInformation(Set<Integer> botIds) {
        if (playersOnly) {
            botsCountSent = isBotsCount();
            return botsCountSent ? ALL_BOTS : null;
        }
        if (botIds != null) {
            StringBuilder botBasesString = new StringBuilder();
            for (Iterator<Integer> iterator = botIds.iterator(); iterator.hasNext(); ) {
                Integer botId = iterator.next();
                botBasesString.append(botService.getBotRunner(botId).getBotConfig().getName());
                if (iterator.hasNext()) {
                    botBasesString.append(", ");
                }
            }
            return botBasesString.toString();
        } else {
            return null;
        }
    }
}
