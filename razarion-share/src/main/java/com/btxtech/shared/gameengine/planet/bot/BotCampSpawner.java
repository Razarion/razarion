package com.btxtech.shared.gameengine.planet.bot;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Rectangle2D;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotEnragementStateConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotItemConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.SyncItemContainerServiceImpl;
import com.btxtech.shared.system.SimpleExecutorService;
import com.btxtech.shared.system.SimpleScheduledFuture;

import jakarta.inject.Inject;
import jakarta.inject.Provider;
import jakarta.inject.Singleton;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.stream.Collectors;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Spreads the camps of a region bot (BotType.REGION) over its region.
 * <p>
 * The bot is one camp: a realm and its items at their places, relative to the camp centre (0/0). Each
 * camp is a copy of it moved to a spot of the region, and a bot runner of its own with a base of its
 * own, all under the bot's id, so a quest that names the bot counts the kills on every camp.
 * <p>
 * A spot has room on the terrain for every item at its place, keeps the camps from overlapping, and -
 * with a clearance - has no item of anybody within the realm and the clearance around it. Of the spots
 * that qualify the farthest of ten random ones from the other camps is taken, so the camps spread over
 * the region evenly instead of where the dice put them, without crowding its edges.
 * <p>
 * At the start all camps are planned before any is set up, and a plan in which some camp finds no spot
 * is thrown away and made anew: one at a time, an early camp in the middle of a narrow strip can take the
 * room of two (the extractor camps of the noob island, whose strips the garrison's realm cuts in two,
 * got 3 of 4 camps in a third of the starts), and a camp that does not move on would never get it back.
 * <p>
 * With campMoveOn a camp whose items are all destroyed is set up anew elsewhere after the longest re-pop
 * time of its items: units parked at the old spot find nothing there any more - at the fixed outposts
 * of quest 412 the guards players left behind shot every respawn at once. Without it the items come
 * back where the camp stands, as at an outpost.
 * <p>
 * A camp that moves on goes towards the human bases that came last, if they stand outside its region
 * and no camp is near them yet - see {@link #wantedNear}. Spread alone drove the camps away from the
 * players: they land on one side of Phase 2 and clear the camps there, and each wiped camp went to
 * the spot farthest from the others, which was the empty side. By the afternoon the nearest L10
 * Spire of a new player was 470 m away instead of 180 (PROD playtest 2026-12-23, Comet-46).
 */
@Singleton
public class BotCampSpawner {
    private static final int CANDIDATES = 300;
    private static final int BEST_OF = 10;
    private static final long RETRY_MS = 30000;
    private static final long MIN_MOVE_ON_MS = 10000;
    private static final int LAYOUT_ATTEMPTS = 20;
    /**
     * A base this far from the region's bounding box at most draws a camp that moves on. Phase 2 bases
     * stand 60-110 m from the L10 Spire band and 130-180 m from the Uplink band; the noob island bases,
     * whose newest are always beginners, more than 270 m from either.
     */
    static final double ATTRACT_REACH = 200;
    /** A base with a camp this near has one; the next camp goes to another base. */
    static final double SERVED_DISTANCE = 150;
    /** Only the bases that came last draw camps: their players are the ones on the way to them. */
    static final int NEWEST_BASES = 3;
    /**
     * Only players who fight camps draw them: the first camp a quest asks for is the Spire of level 7. On the
     * round island every base stands within reach, and the newest are beginners.
     */
    static final int MIN_LEVEL = 7;
    /** Not onto the doorstep: spots nearer to a base than this come after all others. */
    static final double MIN_GAP = 60;
    private final Logger logger = Logger.getLogger(BotCampSpawner.class.getName());
    private final Provider<BotService> botService;
    private final Provider<SyncItemContainerServiceImpl> syncItemContainerService;
    private final Provider<BaseItemService> baseItemService;
    private final ItemTypeService itemTypeService;
    private final SimpleExecutorService simpleExecutorService;
    private final Random random = new Random();
    private final List<Camps> campsList = new ArrayList<>();

    @Inject
    public BotCampSpawner(Provider<BotService> botService,
                          Provider<SyncItemContainerServiceImpl> syncItemContainerService,
                          Provider<BaseItemService> baseItemService,
                          ItemTypeService itemTypeService,
                          SimpleExecutorService simpleExecutorService) {
        this.botService = botService;
        this.syncItemContainerService = syncItemContainerService;
        this.baseItemService = baseItemService;
        this.itemTypeService = itemTypeService;
        this.simpleExecutorService = simpleExecutorService;
    }

    public void start(BotConfig regionBot) {
        Camps camps = new Camps(regionBot);
        synchronized (campsList) {
            campsList.add(camps);
        }
        camps.setUpAll();
    }

    public void killAll() {
        synchronized (campsList) {
            campsList.forEach(Camps::kill);
            campsList.clear();
        }
    }

    /**
     * How far a realm reaches from the camp centre (0/0).
     */
    static double realmReach(PlaceConfig realm) {
        if (realm.getPosition() != null) {
            return realm.getPosition().magnitude() + (realm.getRadius() != null ? realm.getRadius() : 0);
        }
        Rectangle2D aabb = realm.toAabb();
        double reach = 0;
        for (DecimalPosition corner : new DecimalPosition[]{aabb.getStart(), aabb.getEnd(),
                new DecimalPosition(aabb.getStart().getX(), aabb.getEnd().getY()),
                new DecimalPosition(aabb.getEnd().getX(), aabb.getStart().getY())}) {
            reach = Math.max(reach, corner.magnitude());
        }
        return reach;
    }

    private class Camps {
        private final BotConfig regionBot;
        private final double realmReach;
        private final long moveOnMs;
        private final Map<BotRunner, DecimalPosition> centers = new HashMap<>();
        private final Collection<SimpleScheduledFuture> pending = new ArrayList<>();
        private boolean killed;

        Camps(BotConfig regionBot) {
            this.regionBot = regionBot;
            realmReach = realmReach(regionBot.getRealm());
            long longestRePop = 0;
            for (BotEnragementStateConfig state : regionBot.getBotEnragementStateConfigs()) {
                for (BotItemConfig item : state.getBotItems()) {
                    if (item.getRePopTime() != null) {
                        longestRePop = Math.max(longestRePop, item.getRePopTime());
                    }
                }
            }
            moveOnMs = Math.max(MIN_MOVE_ON_MS, longestRePop);
        }

        /**
         * All camps, from the best of a few plans: the first in which every camp has a spot, else the one
         * with the most. Those without a spot try again later, one at a time.
         */
        synchronized void setUpAll() {
            List<DecimalPosition> best = new ArrayList<>();
            for (int attempt = 0; attempt < LAYOUT_ATTEMPTS && best.size() < regionBot.getCampCount(); attempt++) {
                List<DecimalPosition> plan = new ArrayList<>();
                for (int i = 0; i < regionBot.getCampCount(); i++) {
                    DecimalPosition center = findSpot(plan, List.of());
                    if (center == null) {
                        break;
                    }
                    plan.add(center);
                }
                if (plan.size() > best.size()) {
                    best = plan;
                }
            }
            for (DecimalPosition center : best) {
                setUpAt(null, center);
            }
            for (int i = best.size(); i < regionBot.getCampCount(); i++) {
                setUp(null, null);
            }
        }

        /**
         * A camp at a free spot: a new runner, or the given one moving on from where it stood.
         */
        synchronized void setUp(BotRunner runner, DecimalPosition leaving) {
            if (killed) {
                return;
            }
            List<DecimalPosition> others = new ArrayList<>(centers.values());
            if (leaving != null) {
                others.add(leaving);
            }
            List<DecimalPosition> wanted = leaving != null ? wanted() : List.of();
            DecimalPosition center = findSpot(others, wanted);
            if (center == null) {
                logger.warning("BotCampSpawner: no free spot for a camp of " + regionBot.getInternalName() + " (" + regionBot.getId() + "), next try in " + RETRY_MS / 1000 + " s");
                schedule(RETRY_MS, () -> setUp(runner, leaving));
                return;
            }
            setUpAt(runner, center);
        }

        private void setUpAt(BotRunner runner, DecimalPosition center) {
            BotConfig camp = regionBot.movedBy(center);
            BotRunner campRunner = runner;
            if (campRunner == null) {
                campRunner = botService.get().startBot(camp);
            } else {
                campRunner.start(camp);
            }
            if (regionBot.isCampMoveOn()) {
                BotRunner finalRunner = campRunner;
                campRunner.setOnWiped(() -> moveOn(finalRunner));
            }
            centers.put(campRunner, center);
            logger.info("BotCampSpawner: camp of " + regionBot.getInternalName() + " (" + regionBot.getId() + ") at " + center);
        }

        synchronized void moveOn(BotRunner runner) {
            DecimalPosition leaving = centers.remove(runner);
            schedule(moveOnMs, () -> setUp(runner, leaving));
        }

        synchronized void kill() {
            killed = true;
            pending.forEach(SimpleScheduledFuture::cancel);
            pending.clear();
        }

        private void schedule(long delay, Runnable runnable) {
            SimpleScheduledFuture[] future = new SimpleScheduledFuture[1];
            future[0] = simpleExecutorService.schedule(delay, () -> {
                synchronized (Camps.this) {
                    pending.remove(future[0]);
                }
                try {
                    runnable.run();
                } catch (Throwable t) {
                    logger.log(Level.SEVERE, "BotCampSpawner: " + regionBot.getInternalName(), t);
                }
            }, SimpleExecutorService.Type.BOT_TIMER);
            pending.add(future[0]);
        }

        /**
         * The farthest of ten random qualifying spots from the others: the other camps, the spot a camp
         * leaves, or the camps planned so far.
         */
        private DecimalPosition findSpot(List<DecimalPosition> others, List<DecimalPosition> wanted) {
            PlaceConfig region = regionBot.getCampRegion();
            Rectangle2D aabb = region.toAabb();
            double campDistance = 2 * realmReach;
            Double clearance = regionBot.getCampClearance();
            List<DecimalPosition> candidates = new ArrayList<>();
            for (int i = 0; i < CANDIDATES; i++) {
                DecimalPosition center = new DecimalPosition(aabb.getStart().getX() + random.nextDouble() * aabb.width(),
                        aabb.getStart().getY() + random.nextDouble() * aabb.height());
                if (!region.checkInside(center)) {
                    continue;
                }
                if (others.stream().anyMatch(other -> other.getDistance(center) < campDistance)) {
                    continue;
                }
                if (clearance != null && !syncItemContainerService.get().findBaseItemsOverlapping(center, realmReach + clearance, null).isEmpty()) {
                    continue;
                }
                candidates.add(center);
            }
            // Best candidate of a few (Mitchell): the farthest of all would glue the camps to the edges of
            // the region, the farthest of ten random ones spreads them and leaves the middle its share.
            List<DecimalPosition> ordered = new ArrayList<>();
            for (int start = 0; start < candidates.size(); start += BEST_OF) {
                List<DecimalPosition> batch = new ArrayList<>(candidates.subList(start, Math.min(start + BEST_OF, candidates.size())));
                batch.sort(Comparator.comparingDouble((DecimalPosition center) -> nearest(center, others)).reversed());
                ordered.addAll(batch);
            }
            if (!wanted.isEmpty()) {
                ordered = orderTowards(ordered, wanted);
            }
            for (DecimalPosition center : ordered) {
                BotConfig camp = regionBot.movedBy(center);
                if (botService.get().isInOtherRealm(camp.getRealm(), centers.keySet())) {
                    continue;
                }
                if (itemsFit(camp)) {
                    return center;
                }
            }
            return null;
        }

        /**
         * The bases a camp moving on should go to; empty if none, and then it spreads as before.
         */
        private List<DecimalPosition> wanted() {
            try {
                return wantedNear(baseItemService.get().getHumanBuildingSpots(MIN_LEVEL), regionBot.getCampRegion(), new ArrayList<>(centers.values()));
            } catch (Throwable t) {
                logger.log(Level.WARNING, "BotCampSpawner: no bases to move towards for " + regionBot.getInternalName(), t);
                return List.of();
            }
        }

        /**
         * Every item placed at its place has room on the terrain there.
         */
        private boolean itemsFit(BotConfig camp) {
            for (BotEnragementStateConfig state : camp.getBotEnragementStateConfigs()) {
                for (BotItemConfig item : state.getBotItems()) {
                    if (item.getBaseItemTypeId() == null || item.getSpreadPlace() != null) {
                        continue;
                    }
                    BaseItemType baseItemType = itemTypeService.getBaseItemType(item.getBaseItemTypeId());
                    PlaceConfig place = item.getPlace() != null ? item.getPlace() : camp.getRealm();
                    try {
                        syncItemContainerService.get().getFreeNearestPositionToCenter(baseItemType.getPhysicalAreaConfig().getTerrainType(),
                                baseItemType.getPhysicalAreaConfig().getRadius(),
                                false,
                                place);
                    } catch (Exception e) {
                        return false;
                    }
                }
            }
            return true;
        }
    }

    /**
     * The centres of the newest {@link #NEWEST_BASES} human bases that stand outside the camp region,
     * within {@link #ATTRACT_REACH} of it, and have no camp within {@link #SERVED_DISTANCE}. Outside
     * the region: in Phase 2 the players come from the coast to the camp bands; on the noob island they
     * live inside the regions of the garrison camps, which attack, and a camp is not to move in next
     * door to a beginner.
     */
    static List<DecimalPosition> wantedNear(List<BaseSpot> bases, PlaceConfig region, List<DecimalPosition> camps) {
        Rectangle2D aabb = region.toAabb();
        return bases.stream()
                .filter(base -> !region.checkInside(base.center))
                .filter(base -> distanceToRectangle(base.center, aabb) <= ATTRACT_REACH)
                .filter(base -> camps.stream().noneMatch(camp -> camp.getDistance(base.center) <= SERVED_DISTANCE))
                .sorted(Comparator.comparingLong((BaseSpot base) -> base.createdMillis).reversed())
                .limit(NEWEST_BASES)
                .map(base -> base.center)
                .collect(Collectors.toList());
    }

    /**
     * Nearest to a wanted base first; spots closer than {@link #MIN_GAP} to one after all others,
     * in their old order.
     */
    static List<DecimalPosition> orderTowards(List<DecimalPosition> candidates, List<DecimalPosition> wanted) {
        List<DecimalPosition> near = new ArrayList<>();
        List<DecimalPosition> doorstep = new ArrayList<>();
        for (DecimalPosition candidate : candidates) {
            (nearest(candidate, wanted) < MIN_GAP ? doorstep : near).add(candidate);
        }
        near.sort(Comparator.comparingDouble(candidate -> nearest(candidate, wanted)));
        near.addAll(doorstep);
        return near;
    }

    private static double nearest(DecimalPosition position, List<DecimalPosition> others) {
        double nearest = Double.MAX_VALUE;
        for (DecimalPosition other : others) {
            nearest = Math.min(nearest, other.getDistance(position));
        }
        return nearest;
    }

    private static double distanceToRectangle(DecimalPosition position, Rectangle2D rectangle) {
        double dx = Math.max(Math.max(rectangle.getStart().getX() - position.getX(), 0), position.getX() - rectangle.getEnd().getX());
        double dy = Math.max(Math.max(rectangle.getStart().getY() - position.getY(), 0), position.getY() - rectangle.getEnd().getY());
        return Math.sqrt(dx * dx + dy * dy);
    }

    /**
     * Where the buildings of a human base stand on average, and when the base was created.
     */
    public static class BaseSpot {
        final DecimalPosition center;
        final long createdMillis;

        public BaseSpot(DecimalPosition center, long createdMillis) {
            this.center = center;
            this.createdMillis = createdMillis;
        }
    }
}
