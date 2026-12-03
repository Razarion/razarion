package com.btxtech.shared.gameengine.planet.bot;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Rectangle2D;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotEnragementStateConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotItemConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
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
 */
@Singleton
public class BotCampSpawner {
    private static final int CANDIDATES = 300;
    private static final int BEST_OF = 10;
    private static final long RETRY_MS = 30000;
    private static final long MIN_MOVE_ON_MS = 10000;
    private static final int LAYOUT_ATTEMPTS = 20;
    private final Logger logger = Logger.getLogger(BotCampSpawner.class.getName());
    private final Provider<BotService> botService;
    private final Provider<SyncItemContainerServiceImpl> syncItemContainerService;
    private final ItemTypeService itemTypeService;
    private final SimpleExecutorService simpleExecutorService;
    private final Random random = new Random();
    private final List<Camps> campsList = new ArrayList<>();

    @Inject
    public BotCampSpawner(Provider<BotService> botService,
                          Provider<SyncItemContainerServiceImpl> syncItemContainerService,
                          ItemTypeService itemTypeService,
                          SimpleExecutorService simpleExecutorService) {
        this.botService = botService;
        this.syncItemContainerService = syncItemContainerService;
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
                    DecimalPosition center = findSpot(plan);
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
            DecimalPosition center = findSpot(others);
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
        private DecimalPosition findSpot(List<DecimalPosition> others) {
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
                batch.sort(Comparator.comparingDouble((DecimalPosition center) -> distanceToNearest(center, others)).reversed());
                ordered.addAll(batch);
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

        private double distanceToNearest(DecimalPosition center, List<DecimalPosition> others) {
            double nearest = Double.MAX_VALUE;
            for (DecimalPosition other : others) {
                nearest = Math.min(nearest, other.getDistance(center));
            }
            return nearest;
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
}
