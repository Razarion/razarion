package com.btxtech.uiservice.item;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.dto.ColdGameUiContext;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.Character;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeSyncBaseItemTickInfo;
import com.btxtech.shared.gameengine.datatypes.workerdto.PlayerBaseDto;
import com.btxtech.uiservice.DaggerUiBaseIntegrationTest;
import com.btxtech.uiservice.Diplomacy;
import com.btxtech.uiservice.control.GameUiControl;
import com.btxtech.uiservice.mock.BabylonRenderServiceAccessMock;
import com.btxtech.uiservice.terrain.InputService;
import org.junit.Assert;
import org.junit.Test;

import java.util.Collections;

import static com.btxtech.shared.dto.FallbackConfig.ATTACKER_ITEM_TYPE_ID;
import static com.btxtech.shared.dto.FallbackConfig.BUILDER_ITEM_TYPE_ID;
import static com.btxtech.shared.dto.FallbackConfig.FACTORY_ITEM_TYPE_ID;
import static com.btxtech.shared.dto.FallbackConfig.GENERATOR_ITEM_TYPE_ID;

public class BaseItemUiServiceTest extends DaggerUiBaseIntegrationTest {
    @Test
    public void test() {
        // Init
        ColdGameUiContext coldGameUiContext = FallbackConfig.coldGameUiControlConfig(null);
        coldGameUiContext.setUserContext(new UserContext()
                .userId("00001")
                .unlockedItemLimit(Collections.emptyMap())
                .levelId(1));
        setupUiEnvironment(coldGameUiContext);
        setupAlarmService();

        GameUiControl gameUiControl = getWeldBean(GameUiControl.class);
        gameUiControl.setColdGameUiContext(coldGameUiContext);
        gameUiControl.init();

        getWeldBean(InputService.class).onViewFieldChanged(
                250, 50,
                300, 50,
                500, 200,
                200, 200);

        setupCockpit();

        // Runtime
        createBase(coldGameUiContext.getUserContext().getUserId(), 21);

        NativeSyncBaseItemTickInfo info = new NativeSyncBaseItemTickInfo();
        info.id = 1;
        info.baseId = 21;
        info.itemTypeId = BUILDER_ITEM_TYPE_ID;
        info.x = 274;
        info.y = 100;
        info.spawning = 1;
        info.health = 1;
        info.buildup = 1;

        NativeSyncBaseItemTickInfo[] nativeSyncBaseItemTickInfos = new NativeSyncBaseItemTickInfo[1];
        nativeSyncBaseItemTickInfos[0] = info;

        BaseItemUiService baseItemUiService = getWeldBean(BaseItemUiService.class);
        baseItemUiService.updateSyncBaseItems(nativeSyncBaseItemTickInfos);

        BabylonRenderServiceAccessMock threeJsRendererServiceAccessMock = getWeldBean(BabylonRenderServiceAccessMock.class);
        Assert.assertEquals(1, threeJsRendererServiceAccessMock.getBabylonBaseItemMocks().size());
        BabylonRenderServiceAccessMock.BabylonBaseItemMock babylonBaseItemMock = threeJsRendererServiceAccessMock.getBabylonBaseItemMocks().get(0);
        // TODO assertDecimalPosition(new DecimalPosition(274, 100), babylonBaseItemMock.getPosition());
        Assert.assertEquals(0, babylonBaseItemMock.getAngle(), 0.0001);
        Assert.assertEquals(babylonBaseItemMock.getDiplomacy(), Diplomacy.OWN);
        Assert.assertFalse(babylonBaseItemMock.isSelect());
        Assert.assertFalse(babylonBaseItemMock.isHover());
    }

    /**
     * The tips read every own item and the quest's enemies from here, off screen included - no
     * view field is set, so none of the items is rendered. Through Dagger directly: getWeldBean() is a
     * leftover of the Weld harness and returns null, which is why test() above fails.
     */
    @Test
    public void tipItemStates() {
        ColdGameUiContext coldGameUiContext = FallbackConfig.coldGameUiControlConfig(null);
        coldGameUiContext.setUserContext(new UserContext()
                .userId("00001")
                .unlockedItemLimit(Collections.emptyMap())
                .levelId(1));
        setupUiEnvironment(coldGameUiContext);
        setupAlarmService();
        createBase(coldGameUiContext.getUserContext().getUserId(), 21);
        getTestUiServiceDagger().baseItemUiService().addBase(new PlayerBaseDto()
                .name("Bot")
                .baseId(22)
                .character(Character.BOT));

        NativeSyncBaseItemTickInfo builder = tickInfo(1, 21, BUILDER_ITEM_TYPE_ID, 500, 600);
        builder.idle = false;
        NativeSyncBaseItemTickInfo factory = tickInfo(2, 21, FACTORY_ITEM_TYPE_ID, 510, 600);
        factory.buildup = 0.4;
        factory.factoryBuildQueue = new int[]{ATTACKER_ITEM_TYPE_ID, ATTACKER_ITEM_TYPE_ID};
        NativeSyncBaseItemTickInfo spawning = tickInfo(3, 21, ATTACKER_ITEM_TYPE_ID, 520, 600);
        spawning.spawning = 0.5;
        NativeSyncBaseItemTickInfo contained = tickInfo(4, 21, ATTACKER_ITEM_TYPE_ID, 530, 600);
        contained.contained = true;
        NativeSyncBaseItemTickInfo botGenerator = tickInfo(5, 22, GENERATOR_ITEM_TYPE_ID, 800, 600);
        NativeSyncBaseItemTickInfo botAttacker = tickInfo(6, 22, ATTACKER_ITEM_TYPE_ID, 810, 600);

        BaseItemUiService baseItemUiService = getTestUiServiceDagger().baseItemUiService();
        baseItemUiService.updateSyncBaseItems(new NativeSyncBaseItemTickInfo[]{builder, factory, spawning, contained, botGenerator, botAttacker});

        TipItemState[] typed = baseItemUiService.getTipItemStates(GENERATOR_ITEM_TYPE_ID);
        Assert.assertEquals(3, typed.length);
        Assert.assertEquals(1, typed[0].id);
        Assert.assertTrue(typed[0].own);
        Assert.assertFalse(typed[0].idle);
        Assert.assertEquals(500, typed[0].x, 0.0001);
        Assert.assertEquals(0, typed[0].factoryBuildQueue.length);
        Assert.assertEquals(2, typed[1].id);
        Assert.assertEquals(0.4, typed[1].buildup, 0.0001);
        Assert.assertArrayEquals(new int[]{ATTACKER_ITEM_TYPE_ID, ATTACKER_ITEM_TYPE_ID}, typed[1].factoryBuildQueue);
        Assert.assertEquals(5, typed[2].id);
        Assert.assertFalse(typed[2].own);

        Assert.assertEquals(4, baseItemUiService.getTipItemStates(0).length);
        Assert.assertEquals(2, baseItemUiService.getTipItemStates(-1).length);
    }

    /**
     * Units coming into view together are built over several ticks once one tick has spent
     * CREATE_BUDGET_MILLIS on them - and the first unit of a tick is built whatever it costs.
     */
    @Test
    public void createBudget() {
        ColdGameUiContext coldGameUiContext = FallbackConfig.coldGameUiControlConfig(null);
        coldGameUiContext.setUserContext(new UserContext()
                .userId("00001")
                .unlockedItemLimit(Collections.emptyMap())
                .levelId(1));
        setupUiEnvironment(coldGameUiContext);
        setupAlarmService();
        createBase(coldGameUiContext.getUserContext().getUserId(), 21);
        getTestUiServiceDagger().inputService().onViewFieldChanged(
                400, 500,
                700, 500,
                700, 700,
                400, 700);

        BaseItemUiService baseItemUiService = getTestUiServiceDagger().baseItemUiService();
        long[] now = {0};
        // every unit takes 5 ms to build
        baseItemUiService.createClock = () -> {
            now[0] += 5;
            return now[0];
        };
        NativeSyncBaseItemTickInfo[] tick = {
                tickInfo(1, 21, BUILDER_ITEM_TYPE_ID, 500, 600),
                tickInfo(2, 21, BUILDER_ITEM_TYPE_ID, 520, 600),
                tickInfo(3, 21, BUILDER_ITEM_TYPE_ID, 540, 600)};
        BabylonRenderServiceAccessMock renderer = getTestUiServiceDagger().babylonRenderServiceAccessMock();

        baseItemUiService.updateSyncBaseItems(tick);
        // 0 -> 5 ms, 5 -> 10 ms: the budget of 8 is spent after the second
        Assert.assertEquals(2, renderer.getBabylonBaseItemMocks().size());

        baseItemUiService.updateSyncBaseItems(tick);
        Assert.assertEquals(3, renderer.getBabylonBaseItemMocks().size());

        baseItemUiService.updateSyncBaseItems(tick);
        Assert.assertEquals(3, renderer.getBabylonBaseItemMocks().size());
    }

    @Test
    public void createBudgetAlwaysBuildsOne() {
        ColdGameUiContext coldGameUiContext = FallbackConfig.coldGameUiControlConfig(null);
        coldGameUiContext.setUserContext(new UserContext()
                .userId("00001")
                .unlockedItemLimit(Collections.emptyMap())
                .levelId(1));
        setupUiEnvironment(coldGameUiContext);
        setupAlarmService();
        createBase(coldGameUiContext.getUserContext().getUserId(), 21);
        getTestUiServiceDagger().inputService().onViewFieldChanged(
                400, 500,
                700, 500,
                700, 700,
                400, 700);

        BaseItemUiService baseItemUiService = getTestUiServiceDagger().baseItemUiService();
        long[] now = {0};
        // a unit far over the budget on its own
        baseItemUiService.createClock = () -> {
            now[0] += 50;
            return now[0];
        };
        NativeSyncBaseItemTickInfo[] tick = {
                tickInfo(1, 21, BUILDER_ITEM_TYPE_ID, 500, 600),
                tickInfo(2, 21, BUILDER_ITEM_TYPE_ID, 520, 600)};
        BabylonRenderServiceAccessMock renderer = getTestUiServiceDagger().babylonRenderServiceAccessMock();

        baseItemUiService.updateSyncBaseItems(tick);
        Assert.assertEquals(1, renderer.getBabylonBaseItemMocks().size());
        baseItemUiService.updateSyncBaseItems(tick);
        Assert.assertEquals(2, renderer.getBabylonBaseItemMocks().size());
    }

    @Test
    public void containerTransferIsShown() {
        ColdGameUiContext coldGameUiContext = FallbackConfig.coldGameUiControlConfig(null);
        coldGameUiContext.setUserContext(new UserContext()
                .userId("00001")
                .unlockedItemLimit(Collections.emptyMap())
                .levelId(1));
        setupUiEnvironment(coldGameUiContext);
        setupAlarmService();
        createBase(coldGameUiContext.getUserContext().getUserId(), 21);
        getTestUiServiceDagger().inputService().onViewFieldChanged(
                400, 500,
                700, 500,
                700, 700,
                400, 700);
        BaseItemUiService baseItemUiService = getTestUiServiceDagger().baseItemUiService();
        BabylonRenderServiceAccessMock renderer = getTestUiServiceDagger().babylonRenderServiceAccessMock();
        NativeSyncBaseItemTickInfo info = tickInfo(1, 21, BUILDER_ITEM_TYPE_ID, 500, 600);
        NativeSyncBaseItemTickInfo[] tick = {info};

        baseItemUiService.updateSyncBaseItems(tick);
        BabylonRenderServiceAccessMock.BabylonBaseItemMock loaded = renderer.getBabylonBaseItemMocks().get(0);
        Assert.assertFalse(loaded.isLeftContainer()); // Came into view, not out of a transporter

        info.contained = true;
        baseItemUiService.updateSyncBaseItems(tick);
        Assert.assertTrue(loaded.isEnteredContainer());
        Assert.assertEquals(0, renderer.getBabylonBaseItemMocks().size());

        info.contained = false;
        baseItemUiService.updateSyncBaseItems(tick);
        Assert.assertTrue(renderer.getBabylonBaseItemMocks().get(0).isLeftContainer());

        // Unloaded out of view, then scrolled into view
        info.contained = true;
        baseItemUiService.updateSyncBaseItems(tick);
        info.contained = false;
        info.x = 2000;
        baseItemUiService.updateSyncBaseItems(tick);
        info.x = 500;
        baseItemUiService.updateSyncBaseItems(tick);
        Assert.assertFalse(renderer.getBabylonBaseItemMocks().get(0).isLeftContainer());
    }

    /**
     * Where the next building of a build quest is searched: the player's own finished building in
     * the region nearest to the picture's middle - not a unit, not one still going up, not one
     * outside the region, not another base's (phone playtest 2026-12-13, Hawk-36).
     */
    @Test
    public void findNearestOwnBuilding() {
        ColdGameUiContext coldGameUiContext = FallbackConfig.coldGameUiControlConfig(null);
        coldGameUiContext.setUserContext(new UserContext()
                .userId("00001")
                .unlockedItemLimit(Collections.emptyMap())
                .levelId(1));
        setupUiEnvironment(coldGameUiContext);
        setupAlarmService();
        createBase(coldGameUiContext.getUserContext().getUserId(), 21);
        getTestUiServiceDagger().baseItemUiService().addBase(new PlayerBaseDto()
                .name("Other")
                .baseId(22)
                .character(Character.HUMAN));

        NativeSyncBaseItemTickInfo builder = tickInfo(1, 21, BUILDER_ITEM_TYPE_ID, 101, 100);
        NativeSyncBaseItemTickInfo goingUp = tickInfo(2, 21, GENERATOR_ITEM_TYPE_ID, 102, 100);
        goingUp.buildup = 0.5;
        NativeSyncBaseItemTickInfo foreign = tickInfo(3, 22, FACTORY_ITEM_TYPE_ID, 103, 100);
        NativeSyncBaseItemTickInfo outside = tickInfo(4, 21, FACTORY_ITEM_TYPE_ID, 400, 100);
        NativeSyncBaseItemTickInfo far = tickInfo(5, 21, FACTORY_ITEM_TYPE_ID, 180, 100);
        NativeSyncBaseItemTickInfo near = tickInfo(6, 21, GENERATOR_ITEM_TYPE_ID, 140, 100);

        BaseItemUiService baseItemUiService = getTestUiServiceDagger().baseItemUiService();
        baseItemUiService.updateSyncBaseItems(new NativeSyncBaseItemTickInfo[]{builder, goingUp, foreign, outside, far, near});

        PlaceConfig region = new PlaceConfig().position(new DecimalPosition(150, 100)).radius(100.0);
        DecimalPosition found = baseItemUiService.findNearestOwnBuilding(region, new DecimalPosition(100, 100));
        Assert.assertNotNull(found);
        Assert.assertEquals(140, found.getX(), 0.0001);

        Assert.assertNull(baseItemUiService.findNearestOwnBuilding(
                new PlaceConfig().position(new DecimalPosition(100, 100)).radius(10.0), new DecimalPosition(100, 100)));
    }

    private NativeSyncBaseItemTickInfo tickInfo(int id, int baseId, int itemTypeId, double x, double y) {
        NativeSyncBaseItemTickInfo info = new NativeSyncBaseItemTickInfo();
        info.id = id;
        info.baseId = baseId;
        info.itemTypeId = itemTypeId;
        info.x = x;
        info.y = y;
        info.spawning = 1;
        info.health = 1;
        info.buildup = 1;
        info.idle = true;
        return info;
    }
}
