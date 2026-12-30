package com.btxtech.server.gameengine;

import com.btxtech.server.service.engine.EngineEventExecutor;
import com.btxtech.server.service.history.HistoryService;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.LevelService;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.LevelConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.BuilderType;
import com.btxtech.shared.gameengine.datatypes.itemtype.FactoryType;
import com.btxtech.shared.gameengine.datatypes.itemtype.HarvesterType;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.model.AbstractSyncPhysical;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncBuilder;
import com.btxtech.shared.gameengine.planet.model.SyncFactory;
import com.btxtech.shared.gameengine.planet.model.SyncHarvester;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Prices as on PROD: Factory 35, Harvester 15, Radar 35. */
class DeadEndProtectionTest {
    private static final String USER_ID = "user-1";
    private static final DecimalPosition RALLY = new DecimalPosition(10, 20);
    private static final DecimalPosition AT_BUILDER = new DecimalPosition(30, 40);
    private final BaseItemService baseItemService = mock(BaseItemService.class);
    private final ItemTypeService itemTypeService = mock(ItemTypeService.class);
    private final ClientSystemConnectionService connections = mock(ClientSystemConnectionService.class);
    private final EngineEventExecutor executor = mock(EngineEventExecutor.class);
    private final HistoryService history = mock(HistoryService.class);
    private final LevelService levelService = mock(LevelService.class);
    private final DeadEndProtection protection = new DeadEndProtection(baseItemService, itemTypeService, connections, executor, history, levelService);
    private final PlayerBaseFull base = mock(PlayerBaseFull.class);
    private final List<SyncBaseItem> items = new ArrayList<>();
    private final BaseItemType builderType = type(1, 50);
    private final BaseItemType harvesterType = type(2, 15);
    private final BaseItemType factoryType = type(4, 35);
    private final BaseItemType radarType = type(6, 35);
    private final BaseItemType dockyardType = type(11, 35);

    @BeforeEach
    void setUp() {
        builderType.setBuilderType(new BuilderType().ableToBuildIds(List.of(4, 6, 11)));
        harvesterType.setHarvesterType(new HarvesterType());
        factoryType.setFactoryType(new FactoryType().setAbleToBuildIds(List.of(1, 2, 3)));
        dockyardType.setFactoryType(new FactoryType().setAbleToBuildIds(List.of(12)));
        when(itemTypeService.getBaseItemTypes()).thenReturn(List.of(builderType, harvesterType, factoryType, radarType, dockyardType));
        when(baseItemService.getLimitation4ItemType(anyInt(), anyInt(), any())).thenReturn(1);
        when(baseItemService.getHumanBases()).thenReturn(List.of(base));
        SyncBaseItem given = mock(SyncBaseItem.class);
        when(baseItemService.giveUnit(any(), any(), any())).thenReturn(given);
        when(base.getBaseId()).thenReturn(7);
        when(base.getUserId()).thenReturn(USER_ID);
        when(base.getLevelId()).thenReturn(281);
        when(base.getItems()).thenReturn(items);
        when(levelService.getLevel(281)).thenReturn(new LevelConfig().number(12));
        when(connections.getClientSystemConnection(USER_ID)).thenReturn(mock(ClientSystemConnection.class));
        doAnswer(invocation -> {
            ((Runnable) invocation.getArgument(1)).run();
            return null;
        }).when(executor).execute(any(), any());
    }

    @Test
    void factoryRadarAndNoRazarionGetsAHarvester() {
        base(10, builder(), factory(1.0), item(radarType, 1.0));

        seconds(DeadEndProtection.CHECKS_BEFORE_HELP - 1);
        verify(baseItemService, never()).giveUnit(any(), any(), any());

        seconds(1);
        verify(baseItemService).giveUnit(harvesterType, RALLY, base);
        verify(connections).onUnitGiven(USER_ID, 2);
    }

    @Test
    void everyHelpIsRecordedAndCountedPerBase() {
        base(0, builder(), factory(1.0));
        seconds(2 * DeadEndProtection.CHECKS_BEFORE_HELP);
        verify(history).onDeadEndHarvesterGiven(eq(base), eq(12), any(), eq(1));
        verify(history).onDeadEndHarvesterGiven(eq(base), eq(12), any(), eq(2));

        // Repeating the offer is not another one
        base(0, harvester());
        seconds(DeadEndProtection.CHECKS_BEFORE_HELP + DeadEndProtection.CHECKS_BETWEEN_OFFERS);
        verify(connections, times(2)).onNewBaseOffer(USER_ID, true);
        verify(history, times(1)).onDeadEndNewBaseOffered(base, 12, 1);
    }

    @Test
    void aHarvesterOrTheRazarionForItIsNoDeadEnd() {
        base(15, builder(), factory(1.0));
        assertNull(protection.findDeadEnd(base));

        base(0, builder(), factory(1.0), harvester());
        assertNull(protection.findDeadEnd(base));
    }

    @Test
    void whatIsPaidInAlreadyCounts() {
        // Half a Factory: 17.5 + 15
        base(33, builder(), factory(0.5));
        assertNull(protection.findDeadEnd(base));
        base(32, builder(), factory(0.5));
        assertEquals(DeadEndProtection.DeadEnd.MONEY, protection.findDeadEnd(base));

        // The Harvester is two thirds done: 5 to go
        SyncBaseItem factory = factory(1.0);
        when(factory.getSyncFactory().getToBeBuiltType()).thenReturn(harvesterType);
        when(factory.getSyncFactory().getBuildup()).thenReturn(2.0 / 3.0);
        base(6, factory);
        assertNull(protection.findDeadEnd(base));
        base(4, factory);
        assertEquals(DeadEndProtection.DeadEnd.MONEY, protection.findDeadEnd(base));
    }

    @Test
    void withoutAFactoryTheHarvesterComesToTheBuilder() {
        base(30, builder(), item(radarType, 1.0));
        seconds(DeadEndProtection.CHECKS_BEFORE_HELP);
        verify(baseItemService).giveUnit(harvesterType, AT_BUILDER, base);
    }

    @Test
    void aBuilderAboardATransporterWaits() {
        SyncBaseItem builder = builder();
        when(builder.isContainedIn()).thenReturn(true);
        base(0, builder);
        seconds(10);
        verify(baseItemService, never()).giveUnit(any(), any(), any());

        when(builder.isContainedIn()).thenReturn(false);
        seconds(1);
        verify(baseItemService).giveUnit(harvesterType, AT_BUILDER, base);
    }

    @Test
    void neitherBuilderNorFactoryIsOfferedANewBaseAgainAndAgain() {
        // A Dockyard and a building site of a Factory help nobody
        base(500, harvester(), item(dockyardType, 1.0), factory(0.5));
        seconds(DeadEndProtection.CHECKS_BEFORE_HELP);
        verify(connections, times(1)).onNewBaseOffer(USER_ID, true);
        seconds(DeadEndProtection.CHECKS_BETWEEN_OFFERS - 1);
        verify(connections, times(1)).onNewBaseOffer(USER_ID, true);
        seconds(1);
        verify(connections, times(2)).onNewBaseOffer(USER_ID, true);

        items.add(builder());
        seconds(1);
        verify(connections).onNewBaseOffer(USER_ID, false);
        verify(baseItemService, never()).giveUnit(any(), any(), any());
    }

    @Test
    void whoIsOfflineOrLeavingOrMayNotHaveAHarvesterGetsNothing() {
        base(0, builder(), factory(1.0));
        for (int i = 0; i < 10 * DeadEndProtection.CHECK_TICKS; i++) {
            protection.onPostTick(USER_ID::equals);
        }
        when(connections.getClientSystemConnection(USER_ID)).thenReturn(null);
        seconds(10);
        when(connections.getClientSystemConnection(USER_ID)).thenReturn(mock(ClientSystemConnection.class));
        when(baseItemService.getLimitation4ItemType(eq(2), anyInt(), any())).thenReturn(0);
        seconds(10);
        verify(baseItemService, never()).giveUnit(any(), any(), any());
    }

    private void seconds(int seconds) {
        for (int i = 0; i < seconds * DeadEndProtection.CHECK_TICKS; i++) {
            protection.onPostTick(userId -> false);
        }
    }

    private void base(double razarion, SyncBaseItem... baseItems) {
        when(base.getResources()).thenReturn(razarion);
        items.clear();
        items.addAll(List.of(baseItems));
    }

    private static BaseItemType type(int id, int price) {
        BaseItemType type = new BaseItemType();
        type.setId(id);
        type.setPrice(price);
        return type;
    }

    private SyncBaseItem item(BaseItemType type, double buildup) {
        SyncBaseItem item = mock(SyncBaseItem.class);
        when(item.getBaseItemType()).thenReturn(type);
        when(item.getBuildup()).thenReturn(buildup);
        when(item.isBuildup()).thenReturn(buildup >= 1.0);
        return item;
    }

    private SyncBaseItem builder() {
        SyncBaseItem item = item(builderType, 1.0);
        AbstractSyncPhysical physical = mock(AbstractSyncPhysical.class);
        when(physical.getPosition()).thenReturn(AT_BUILDER);
        when(item.getSyncBuilder()).thenReturn(mock(SyncBuilder.class));
        when(item.getAbstractSyncPhysical()).thenReturn(physical);
        return item;
    }

    private SyncBaseItem harvester() {
        SyncBaseItem item = item(harvesterType, 1.0);
        when(item.getSyncHarvester()).thenReturn(mock(SyncHarvester.class));
        return item;
    }

    private SyncBaseItem factory(double buildup) {
        SyncBaseItem item = item(factoryType, buildup);
        SyncFactory syncFactory = mock(SyncFactory.class);
        when(syncFactory.getRallyPoint()).thenReturn(RALLY);
        when(item.getSyncFactory()).thenReturn(syncFactory);
        return item;
    }
}
