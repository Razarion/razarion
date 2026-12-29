package com.btxtech.shared.gameengine.planet.quest;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Polygon2D;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.ComparisonConfig;
import com.btxtech.shared.gameengine.datatypes.config.ConditionConfig;
import com.btxtech.shared.gameengine.datatypes.config.ConditionTrigger;
import com.btxtech.shared.gameengine.datatypes.config.QuestConfig;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

/**
 * A quest against other players: bots count only while there is no other player to attack, or after a while.
 */
public class PlayersOnlyKilledTest extends AbstractQuestServiceTest {
    private final long minBaseAge = PlayerTargetRule.MIN_BASE_AGE_MILLIS;
    private final long botsCountAfter = AbstractBaseItemComparison.BOTS_COUNT_AFTER_MILLIS;
    private SyncBaseItem actor;
    private SyncBaseItem otherPlayer;
    private SyncBaseItem bot;
    private String userId;

    @Before
    public void before() {
        setup();
        PlayerBaseFull botBase = setupHarvesterBot(1, Polygon2D.fromRectangle(170, 70, 10, 10));
        PlayerBaseFull myBase = createHumanBaseWithBaseItem(new DecimalPosition(20, 20), createLevel1UserContext("me"));
        PlayerBaseFull otherBase = createHumanBaseWithBaseItem(new DecimalPosition(60, 20), createLevel1UserContext("other"));
        tickPlanetServiceBaseServiceActive();
        userId = myBase.getUserId();
        actor = findSyncBaseItem(myBase, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        otherPlayer = findSyncBaseItem(otherBase, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        bot = findSyncBaseItem(botBase, FallbackConfig.HARVESTER_ITEM_TYPE_ID);
    }

    @After
    public void after() {
        PlayerTargetRule.MIN_BASE_AGE_MILLIS = minBaseAge;
        AbstractBaseItemComparison.BOTS_COUNT_AFTER_MILLIS = botsCountAfter;
    }

    @Test
    public void onlyOtherPlayersCount() {
        PlayerTargetRule.MIN_BASE_AGE_MILLIS = 0;
        activate();
        kill(bot);
        assetQuestProgressCountDownload(userId, 0, null);
        kill(otherPlayer);
        assetQuestProgressCountDownload(userId, 1, null);
        kill(otherPlayer);
        assertQuestPassed(userId);
    }

    @Test
    public void botsCountWithoutTarget() {
        // The other player has just landed: no target, and hitting him does not count
        activate();
        kill(otherPlayer);
        assetQuestProgressCountDownload(userId, 0, AbstractBaseItemComparison.ALL_BOTS);
        kill(bot);
        assetQuestProgressCountDownload(userId, 1, AbstractBaseItemComparison.ALL_BOTS);
        kill(bot);
        assertQuestPassed(userId);
    }

    @Test
    public void botsCountAfterAWhile() {
        PlayerTargetRule.MIN_BASE_AGE_MILLIS = 0;
        activate();
        assetQuestProgressCountDownload(userId, 0, null);
        AbstractBaseItemComparison.BOTS_COUNT_AFTER_MILLIS = 0;
        // The player is told without having done anything
        for (int i = 0; i < 100; i++) {
            getQuestService().tick();
        }
        assetQuestProgressCountGameLogicListener(userId, 0, AbstractBaseItemComparison.ALL_BOTS);
        kill(bot);
        kill(otherPlayer);
        assertQuestPassed(userId);
    }

    private void activate() {
        getQuestService().addQuestListener(createQuestListener());
        getQuestService().activateCondition(userId, new QuestConfig().id(9101).conditionConfig(new ConditionConfig()
                .conditionTrigger(ConditionTrigger.SYNC_ITEM_KILLED).comparisonConfig(new ComparisonConfig().count(2).playersOnly(true))));
    }

    private void kill(SyncBaseItem target) {
        getQuestService().onSyncItemKilled(target, actor);
    }
}
