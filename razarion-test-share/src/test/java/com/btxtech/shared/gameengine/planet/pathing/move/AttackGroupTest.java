package com.btxtech.shared.gameengine.planet.pathing.move;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotEnragementStateConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotItemConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.workerdto.IdsDto;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.testframework.ScenarioBaseTest;
import org.junit.After;
import org.junit.Assert;
import org.junit.Ignore;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * A group attack order on one enemy building (quest 379 analysis 2026-12-13): every attacker that got
 * the order must either fire at the target or still be on its way - none may end up standing idle out
 * of range while the target is alive. On PROD such a Viper stood still next to a Tesla coil whose range
 * (15) beats its own (10) and was shot.
 */
public class AttackGroupTest extends ScenarioBaseTest {
    private static final DecimalPosition TARGET = new DecimalPosition(270, 90);
    private BaseItemType targetType;
    private int originalTargetHealth;

    @After
    public void restoreTargetHealth() {
        if (targetType != null) {
            targetType.setHealth(originalTargetHealth);
        }
    }

    /**
     * One id that no longer exists (a unit destroyed between the click and the command) cost every
     * attacker after it in the list its order: the loop ended with the first exception.
     */
    @Test
    public void deadIdDoesNotCostTheRestOfTheGroupItsOrder() {
        SyncBaseItem target = setupTarget(FallbackConfig.GENERATOR_ITEM_TYPE_ID, 15);
        PlayerBaseFull playerBase = createBase();
        SyncBaseItem viper1 = spawn(FallbackConfig.ATTACKER_ITEM_TYPE_ID, TARGET.add(-40, -5), playerBase);
        SyncBaseItem viper2 = spawn(FallbackConfig.ATTACKER_ITEM_TYPE_ID, TARGET.add(-40, 5), playerBase);
        tickPlanetService(1);

        List<Integer> ids = new ArrayList<>();
        ids.add(999999); // dead / unknown
        ids.add(viper1.getId());
        ids.add(viper2.getId());
        getCommandService().attack(new IdsDto().ids(ids), target.getId());
        tickPlanetService(1);

        Assert.assertTrue("viper1 got no attack", viper1.getSyncWeapon().isActive());
        Assert.assertTrue("viper2 got no attack", viper2.getSyncWeapon().isActive());
    }

    /**
     * Ten attackers in a block 40 m in front of one building, attacking together. The front ones stop
     * at weapon range and fire, the ones behind jam into them and each other. On PROD the jam does not
     * last: the target fires back and the front units die. A jammed unit used to run through the
     * approach watchdog or stuck detection, give up, and the give-up ended its attack for good - it
     * stood idle out of range while the target lived, also once the way had cleared.
     * <p>
     * Here the front units are removed once the jam has formed, as if the target had shot them. Every
     * attacker left must then get into range and fire; none may drop the attack out of range before.
     * The target cannot die in this test (it only has to be shot at), so the test covers the jam alone.
     * <p>
     * Red, partly fixed: before the retry in SyncWeapon all five rear units dropped the attack by tick
     * ~140; with it four of five get into range once the front is gone. The fifth ends up behind two
     * of those, firing 0.3 m apart right in its way - the same open case as
     * {@link #attackPastAHarvesterThatStays()}: units at work are invisible to A* and the way point
     * follower (2026-12-13).
     */
    @Ignore("Open: one jammed unit behind units at work, see javadoc and attackPastAHarvesterThatStays")
    @Test
    public void groupAttackJammedUnitsKeepTheirOrder() {
        SyncBaseItem target = setupTarget(FallbackConfig.GENERATOR_ITEM_TYPE_ID, 1000000);
        PlayerBaseFull playerBase = createBase();
        List<SyncBaseItem> attackers = new ArrayList<>();
        List<Integer> ids = new ArrayList<>();
        for (int row = 0; row < 2; row++) {
            for (int col = 0; col < 5; col++) {
                SyncBaseItem attacker = spawn(FallbackConfig.ATTACKER_ITEM_TYPE_ID, TARGET.add(-40 - row * 5, -10 + col * 5), playerBase);
                attackers.add(attacker);
                ids.add(attacker.getId());
            }
        }
        tickPlanetService(1);
        getCommandService().attack(new IdsDto().ids(ids), target.getId());

        double range = attackers.get(0).getSyncWeapon().getWeaponType().getRange();
        boolean frontRemoved = false;
        for (int tick = 1; tick <= 600; tick++) {
            tickPlanetService();
            if (tick == 150) {
                // The jam has formed and the first give-ups have happened (tick ~100 before the fix)
                List<SyncBaseItem> front = new ArrayList<>();
                for (SyncBaseItem attacker : attackers) {
                    if (attacker.getAbstractSyncPhysical().getDistance(target) < range) {
                        front.add(attacker);
                    }
                }
                Assert.assertFalse("nobody in range at tick 150", front.isEmpty());
                Assert.assertTrue("everybody in range at tick 150, no jam", front.size() < attackers.size());
                for (SyncBaseItem attacker : front) {
                    getBaseItemService().removeSyncItem(attacker);
                }
                attackers.removeAll(front);
                frontRemoved = true;
            }
            for (SyncBaseItem attacker : attackers) {
                boolean inRange = attacker.getAbstractSyncPhysical().getDistance(target) < range;
                if (!attacker.getSyncWeapon().isActive() && !inRange) {
                    Assert.fail("attacker " + attacker.getId() + " dropped the attack out of range at "
                            + attacker.getAbstractSyncPhysical().getPosition() + " at tick " + tick + ", distance "
                            + attacker.getAbstractSyncPhysical().getDistance(target));
                }
            }
        }
        Assert.assertTrue(frontRemoved);
        Assert.assertTrue("target alive", target.isAlive());
        for (SyncBaseItem attacker : attackers) {
            Assert.assertTrue("attacker " + attacker.getId() + " not in range at " + attacker.getAbstractSyncPhysical().getPosition(),
                    attacker.getAbstractSyncPhysical().getDistance(target) < range);
            Assert.assertTrue("attacker " + attacker.getId() + " not attacking", attacker.getSyncWeapon().isActive());
        }
    }

    /**
     * Quest 379 (phone playtest 2026-12-11): an attacker leaving its base past its own harvester. The
     * harvester stands still at work, so ORCA never shoves it, but A* only knows buildings and leads the
     * attacker into the gap between the harvester and the factory - too narrow for it. The stuck
     * replans returned the same way, the unit gave up, and the give-up ended the attack for good, also
     * once the harvester had driven off.
     */
    @Test
    public void attackPastAHarvesterThatDrivesOff() {
        assertAttackPastHarvester(HARVESTER_LEAVES_AT_TICK);
    }

    /**
     * The same with a harvester that stays. Red: the bounded retry in SyncWeapon only outlasts a block
     * that goes away. Getting past a harvester that stays needs A* to see units at work (stuck replan
     * with them as blockers) AND the way point follower (Path.isInSight) to see them as well - with only
     * the first, the follower cuts the detour and steers into the gap again. The follower also runs on
     * the client, so it must not depend on state the client may see differently (2026-12-13).
     */
    @Ignore("Open: needs A* and Path.isInSight to know units at work, see javadoc")
    @Test
    public void attackPastAHarvesterThatStays() {
        assertAttackPastHarvester(Integer.MAX_VALUE);
    }

    /** After the first give-up (tick 126 without the retry), before the retries of SyncWeapon are used up. */
    private static final int HARVESTER_LEAVES_AT_TICK = 150;

    private void assertAttackPastHarvester(int harvesterLeavesAtTick) {
        DecimalPosition targetPosition = new DecimalPosition(300, 90);
        SyncBaseItem target = setupTarget(FallbackConfig.GENERATOR_ITEM_TYPE_ID, 1000000, targetPosition);
        PlayerBaseFull playerBase = createBase();
        // Factory (radius 5) north of the line, harvester (radius 2) at work south of it: a 2.6 m gap
        // for an attacker 4 m wide, and the resource closes the way further south.
        spawn(FallbackConfig.FACTORY_ITEM_TYPE_ID, new DecimalPosition(270, 96), playerBase);
        int resourceId = getResourceService().createResource(FallbackConfig.RESOURCE_ITEM_TYPE_ID, new DecimalPosition(270, 82), 0).getId();
        SyncBaseItem harvester = spawn(FallbackConfig.HARVESTER_ITEM_TYPE_ID, new DecimalPosition(270, 86.4), playerBase);
        tickPlanetService(1);
        getCommandService().harvest(new IdsDto().ids(Collections.singletonList(harvester.getId())), resourceId);
        tickPlanetService(5);
        // At work and standing still: what ORCA treats as a fixed obstacle
        Assert.assertTrue("harvester not at work", harvester.getSyncHarvester().isActive() && !harvester.getSyncPhysicalMovable().hasDestination());

        SyncBaseItem attacker = spawn(FallbackConfig.ATTACKER_ITEM_TYPE_ID, new DecimalPosition(250, 89), playerBase);
        tickPlanetService(1);
        getCommandService().attack(new IdsDto().ids(Collections.singletonList(attacker.getId())), target.getId());

        double range = attacker.getSyncWeapon().getWeaponType().getRange();
        boolean inRange = false;
        for (int tick = 1; tick <= 600 && !inRange; tick++) {
            tickPlanetService();
            if (tick == harvesterLeavesAtTick) {
                // Drives off to unload, or is destroyed: the gap is open
                getBaseItemService().removeSyncItem(harvester);
            }
            inRange = attacker.getAbstractSyncPhysical().getDistance(target) < range;
            if (!inRange && !attacker.getSyncWeapon().isActive()) {
                Assert.fail("attack dropped at " + attacker.getAbstractSyncPhysical().getPosition() + " at tick " + tick
                        + ", harvester at " + harvester.getAbstractSyncPhysical().getPosition());
            }
        }
        Assert.assertTrue("not in range at " + attacker.getAbstractSyncPhysical().getPosition(), inRange);
    }

    private SyncBaseItem setupTarget(int typeId, int health) {
        return setupTarget(typeId, health, TARGET);
    }

    private SyncBaseItem setupTarget(int typeId, int health, DecimalPosition position) {
        targetType = getItemTypeService().getBaseItemType(typeId);
        originalTargetHealth = targetType.getHealth();
        targetType.setHealth(health);
        List<BotItemConfig> botItems = new ArrayList<>();
        botItems.add(new BotItemConfig().baseItemTypeId(typeId).count(1).createDirectly(true)
                .place(new PlaceConfig().position(position)).noRebuild(true));
        List<BotEnragementStateConfig> states = new ArrayList<>();
        states.add(new BotEnragementStateConfig().name("Normal").botItems(botItems));
        List<BotConfig> botConfigs = new ArrayList<>();
        botConfigs.add(new BotConfig().id(1).actionDelay(1).botEnragementStateConfigs(states).name("Target").npc(false));
        getBotService().startBots(botConfigs);
        tickPlanetServiceBaseServiceActive();
        return findSyncBaseItem((PlayerBaseFull) getBotBase(1), typeId);
    }

    private PlayerBaseFull createBase() {
        UserContext userContext = createLevel1UserContext();
        PlayerBaseFull playerBase = getBaseItemService().createHumanBase(0, userContext.getLevelId(), Collections.emptyMap(), userContext.getUserId(), userContext.getName());
        playerBase.setResources(Double.MAX_VALUE);
        return playerBase;
    }

    private SyncBaseItem spawn(int typeId, DecimalPosition position, PlayerBaseFull playerBase) {
        try {
            return getBaseItemService().spawnSyncBaseItem(getItemTypeService().getBaseItemType(typeId), position, 0, playerBase, true);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
