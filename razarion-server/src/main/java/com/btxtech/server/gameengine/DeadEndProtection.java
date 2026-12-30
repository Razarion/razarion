package com.btxtech.server.gameengine;

import com.btxtech.server.service.engine.EngineEventExecutor;
import com.btxtech.server.service.history.HistoryService;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.LevelService;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.LevelConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;

/**
 * Helps a player whose base can never get on by itself. The idea is from the old game
 * (controltheland, DeadEndProtection), which offered a new base in both cases:
 * <ul>
 * <li>No money: no Harvester, and not enough Razarion for one. Three of the first eleven players who
 * landed on the new Nemesis (2026-12-30) spent their 100 Razarion on Factory, Radar and Powerplant and
 * left. He gets a Harvester. Not Razarion: an unfinished building would swallow it at once.</li>
 * <li>Nothing to build with: neither a Builder nor a Factory that could make one. He is offered a new
 * base; what he has left stays until he takes it.</li>
 * </ul>
 * Each help goes into the game history (DEAD_END_...), to see whether it keeps players and whether
 * somebody starts to live on it.
 * Only for players who are connected - the bases on Nemesis stay for good, and nobody plays them.
 * Runs on the tick thread only.
 */
@Service
public class DeadEndProtection {
    static final int CHECK_TICKS = PlanetService.TICKS_PER_SECONDS;
    /** So many checks in a row (seconds): a sale or a quest reward on its way often ends it. */
    static final int CHECKS_BEFORE_HELP = 3;
    /** The offer of a new base comes again after so many checks (seconds). */
    static final int CHECKS_BETWEEN_OFFERS = 60;
    private final Logger logger = LoggerFactory.getLogger(DeadEndProtection.class);
    private final BaseItemService baseItemService;
    private final ItemTypeService itemTypeService;
    private final ClientSystemConnectionService clientSystemConnectionService;
    private final EngineEventExecutor engineEventExecutor;
    private final HistoryService historyService;
    private final LevelService levelService;
    private final Map<Integer, State> states = new HashMap<>();
    /** Per base, also while its player is away; from zero after a restart of the server. */
    private final Map<Integer, Integer> harvestersGiven = new HashMap<>();
    private final Map<Integer, Integer> newBasesOffered = new HashMap<>();
    private int tickCount;

    enum DeadEnd {MONEY, BUILD}

    private static class State {
        private final DeadEnd deadEnd;
        private int checks;

        private State(DeadEnd deadEnd) {
            this.deadEnd = deadEnd;
        }
    }

    public DeadEndProtection(BaseItemService baseItemService,
                             ItemTypeService itemTypeService,
                             ClientSystemConnectionService clientSystemConnectionService,
                             EngineEventExecutor engineEventExecutor,
                             HistoryService historyService,
                             LevelService levelService) {
        this.baseItemService = baseItemService;
        this.itemTypeService = itemTypeService;
        this.clientSystemConnectionService = clientSystemConnectionService;
        this.engineEventExecutor = engineEventExecutor;
        this.historyService = historyService;
        this.levelService = levelService;
    }

    /**
     * @param leaving players on their way to another planet: their base is about to go
     */
    public void onPostTick(Predicate<String> leaving) {
        if (++tickCount < CHECK_TICKS) {
            return;
        }
        tickCount = 0;
        Set<Integer> seen = new HashSet<>();
        Set<Integer> alive = new HashSet<>();
        for (PlayerBaseFull base : baseItemService.getHumanBases()) {
            alive.add(base.getBaseId());
            try {
                String userId = base.getUserId();
                if (userId == null || leaving.test(userId)
                        || clientSystemConnectionService.getClientSystemConnection(userId) == null) {
                    continue;
                }
                seen.add(base.getBaseId());
                check(base);
            } catch (Throwable t) {
                logger.warn("Dead end check failed for {}", base, t);
            }
        }
        states.keySet().retainAll(seen);
        harvestersGiven.keySet().retainAll(alive);
        newBasesOffered.keySet().retainAll(alive);
    }

    private void check(PlayerBaseFull base) {
        DeadEnd deadEnd = findDeadEnd(base);
        State state = states.get(base.getBaseId());
        if (state != null && state.deadEnd != deadEnd) {
            states.remove(base.getBaseId());
            if (state.deadEnd == DeadEnd.BUILD && state.checks >= CHECKS_BEFORE_HELP) {
                offerNewBase(base, false);
            }
            state = null;
        }
        if (deadEnd == null) {
            return;
        }
        if (state == null) {
            state = new State(deadEnd);
            states.put(base.getBaseId(), state);
        }
        state.checks++;
        if (deadEnd == DeadEnd.MONEY) {
            if (state.checks >= CHECKS_BEFORE_HELP) {
                giveHarvester(base);
            }
        } else if ((state.checks - CHECKS_BEFORE_HELP) % CHECKS_BETWEEN_OFFERS == 0) {
            if (state.checks == CHECKS_BEFORE_HELP) {
                logger.info("[DeadEnd] BUILD base={} user={} level={} items={}", base.getBaseId(), base.getUserId(), base.getLevelId(), base.getItemCount());
                historyService.onDeadEndNewBaseOffered(base, levelNumber(base), newBasesOffered.merge(base.getBaseId(), 1, Integer::sum));
            }
            offerNewBase(base, true);
        }
    }

    private void giveHarvester(PlayerBaseFull base) {
        BaseItemType harvesterType = harvesterType(base);
        DecimalPosition position = harvesterType != null ? positionForHarvester(base, harvesterType) : null;
        if (position == null) {
            return; // the Builder is aboard a Transporter: the next check asks again
        }
        SyncBaseItem harvester = baseItemService.giveUnit(harvesterType, position, base);
        states.remove(base.getBaseId());
        logger.info("[DeadEnd] MONEY base={} user={} level={} razarion={} items={}: gave {}#{} at {}", base.getBaseId(), base.getUserId(),
                base.getLevelId(), Math.round(base.getResources()), base.getItemCount(), harvesterType.getInternalName(), harvester.getId(), position);
        historyService.onDeadEndHarvesterGiven(base, levelNumber(base), harvester, harvestersGiven.merge(base.getBaseId(), 1, Integer::sum));
        String userId = base.getUserId();
        int itemTypeId = harvesterType.getId();
        engineEventExecutor.execute("unit given to " + userId, () -> clientSystemConnectionService.onUnitGiven(userId, itemTypeId));
    }

    private Integer levelNumber(PlayerBaseFull base) {
        LevelConfig level = levelService.getLevel(base.getLevelId());
        return level != null ? level.getNumber() : null;
    }

    private void offerNewBase(PlayerBaseFull base, boolean offer) {
        String userId = base.getUserId();
        engineEventExecutor.execute("new base offer for " + userId, () -> clientSystemConnectionService.onNewBaseOffer(userId, offer));
    }

    /** What the base is stuck in, or null. */
    DeadEnd findDeadEnd(PlayerBaseFull base) {
        boolean harvester = false;
        boolean builder = false;
        boolean factory = false;
        for (SyncBaseItem item : base.getItems()) {
            harvester |= item.getSyncHarvester() != null;
            builder |= item.getSyncBuilder() != null;
            factory |= item.isBuildup() && buildsBuilders(item.getBaseItemType());
        }
        if (!builder && !factory) {
            return DeadEnd.BUILD;
        }
        if (harvester) {
            return null;
        }
        BaseItemType harvesterType = harvesterType(base);
        if (harvesterType == null) {
            return null; // not allowed at this level: nothing he could have done better
        }
        return base.getResources() < costToHarvester(base, harvesterType) ? DeadEnd.MONEY : null;
    }

    /** The Razarion still missing for a Harvester: what is paid in already, for the Factory or the unit, counts. */
    private double costToHarvester(PlayerBaseFull base, BaseItemType harvesterType) {
        double unit = harvesterType.getPrice();
        double cheapestFactory = Double.MAX_VALUE;
        for (BaseItemType type : itemTypeService.getBaseItemTypes()) {
            if (type.getFactoryType() != null && type.getFactoryType().isAbleToBuild(harvesterType.getId())
                    && baseItemService.getLimitation4ItemType(type.getId(), base.getLevelId(), base.getUnlockedItemLimit()) > 0) {
                cheapestFactory = Math.min(cheapestFactory, type.getPrice());
            }
        }
        for (SyncBaseItem item : base.getItems()) {
            BaseItemType type = item.getBaseItemType();
            if (type.getFactoryType() == null || !type.getFactoryType().isAbleToBuild(harvesterType.getId())) {
                continue;
            }
            cheapestFactory = Math.min(cheapestFactory, (1.0 - Math.min(1.0, item.getBuildup())) * type.getPrice());
            BaseItemType inWork = item.getSyncFactory() != null ? item.getSyncFactory().getToBeBuiltType() : null;
            if (inWork != null && inWork.getId() == harvesterType.getId()) {
                unit = Math.min(unit, (1.0 - Math.min(1.0, item.getSyncFactory().getBuildup())) * harvesterType.getPrice());
            }
        }
        return cheapestFactory + unit;
    }

    /** The cheapest Harvester the player may have, or null. */
    private BaseItemType harvesterType(PlayerBaseFull base) {
        return itemTypeService.getBaseItemTypes().stream()
                .filter(type -> type.getHarvesterType() != null && type.getPrice() > 0)
                .filter(type -> baseItemService.getLimitation4ItemType(type.getId(), base.getLevelId(), base.getUnlockedItemLimit()) > 0)
                .min(Comparator.comparingInt(BaseItemType::getPrice))
                .orElse(null);
    }

    private boolean buildsBuilders(BaseItemType type) {
        return type.getFactoryType() != null && itemTypeService.getBaseItemTypes().stream()
                .anyMatch(built -> built.getBuilderType() != null && type.getFactoryType().isAbleToBuild(built.getId()));
    }

    /** Where units of the Factory drive to, or at the Builder: both can be reached. */
    private DecimalPosition positionForHarvester(PlayerBaseFull base, BaseItemType harvesterType) {
        DecimalPosition atBuilder = null;
        for (SyncBaseItem item : base.getItems()) {
            if (item.isBuildup() && item.getSyncFactory() != null && item.getSyncFactory().getRallyPoint() != null
                    && item.getBaseItemType().getFactoryType().isAbleToBuild(harvesterType.getId())) {
                return item.getSyncFactory().getRallyPoint();
            }
            if (item.getSyncBuilder() != null && !item.isContainedIn()) {
                atBuilder = item.getAbstractSyncPhysical().getPosition();
            }
        }
        return atBuilder;
    }
}
