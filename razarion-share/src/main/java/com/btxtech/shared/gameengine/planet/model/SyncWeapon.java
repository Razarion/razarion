package com.btxtech.shared.gameengine.planet.model;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.command.AttackCommand;
import com.btxtech.shared.gameengine.datatypes.command.SimplePath;
import com.btxtech.shared.gameengine.datatypes.exception.ItemDoesNotExistException;
import com.btxtech.shared.gameengine.datatypes.exception.TargetHasNoPositionException;
import com.btxtech.shared.gameengine.datatypes.itemtype.WeaponType;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBaseItemInfo;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.SyncItemContainerServiceImpl;
import com.btxtech.shared.gameengine.planet.SyncService;
import com.btxtech.shared.gameengine.planet.pathing.PathingService;
import com.btxtech.shared.gameengine.planet.projectile.ProjectileService;
import com.btxtech.shared.utils.MathHelper;

import jakarta.inject.Inject;

import java.util.List;

/**
 * User: Razarion contributors
 * Date: 18.11.2009
 * Time: 16:02:26
 */

public class SyncWeapon extends SyncBaseAbility {
    private static final long CHECK_DELTA = 1000;
    private static final double MAX_DELTA_ANGLE = Math.toRadians(1);
    /**
     * How often one attack order may plan a fresh way after the movement layer gave up, see
     * {@link #tickAttack()}. Bounded on purpose: unbounded, a give-up followed by a fresh path is the
     * endless 6.0 s cycle of September 2026; never, and a unit blocked for a moment (an own harvester at
     * work, its own group) stands idle out of range for good (quest 379 analysis 2026-12-13).
     */
    static final int MAX_UNREACHABLE_RETRIES = 2;

    private final BaseItemService baseItemService;

    private final ProjectileService projectileService;

    private final SyncItemContainerServiceImpl syncItemContainerService;

    private final PathingService pathingService;

    private final SyncService syncService;
    private WeaponType weaponType;
    private SyncBaseItem target;
    private boolean followTarget;
    private double reloadProgress;
    private DecimalPosition targetPosition; // Not Synchronized
    private long targetPositionLastCheck; // Not Synchronized
    private Double turretAngle;
    private int unreachableRetries; // Not Synchronized, MASTER only

    @Inject
    public SyncWeapon(SyncService syncService, PathingService pathingService, SyncItemContainerServiceImpl syncItemContainerService, ProjectileService projectileService, BaseItemService baseItemService) {
        this.syncService = syncService;
        this.pathingService = pathingService;
        this.syncItemContainerService = syncItemContainerService;
        this.projectileService = projectileService;
        this.baseItemService = baseItemService;
    }

    public void init(WeaponType weaponType, SyncBaseItem syncBaseItem) {
        super.init(syncBaseItem);
        this.weaponType = weaponType;
        reloadProgress = weaponType.getReloadTime();
        if (weaponType.getTurretAngleVelocity() != null) {
            turretAngle = 0.0;
        }
    }

    public boolean isActive() {
        return target != null && getSyncBaseItem().isAlive();
    }

    /**
     * @return true if more tick are needed to fulfil the job
     */
    public boolean tick() {
        tickReload();
        return target != null && tickAttack();
    }

    public void tickReload() {
        if (reloadProgress < weaponType.getReloadTime()) {
            reloadProgress += PlanetService.TICK_FACTOR;
        }
    }

    private boolean tickAttack() {
        try {
            if (!target.isAlive()) {
                stop();
                return false;
            }

            if (turretAngle != null) {
                tickTurret(target.getAbstractSyncPhysical().getPosition());
            }

            if (!isInRange(target)) {
                if (!followTarget) {
                    stop();
                    return false;
                }
                if (!getAbstractSyncPhysical().canMove()) {
                    throw new IllegalStateException("SyncWeapon out of range from Target and getSyncPhysicalArea can not move");
                }
                if (getSyncPhysicalMovable().isDestinationUnreachable()) {
                    // The movement layer gave up: the target cannot be reached. Ending the attack is
                    // the honest outcome, and it is what SyncBuilder, SyncHarvester and the box
                    // pickup have always done — this was the one ability that never asked.
                    //
                    // What that cost: the branch below re-issues the path on "no destination", and a
                    // give-up looks exactly like that. PROD showed the same Viper cycling every
                    // 6.0 s — stuck detection plus three replans, then a fresh path, then the same
                    // again — for fifteen minutes, with nobody clicking.
                    //
                    // But a give-up is not always final for an attack. What blocks the way is often
                    // only there for a while - an own harvester at work in a gap next to the factory,
                    // the front of the own group standing and firing until the target shoots it - and
                    // the movement layer gives up within seconds (approach watchdog 2.5 s, stuck
                    // detection plus three replans 6 s). The unit then stood idle out of range for
                    // good: a Viper next to a Tesla coil (range 15 against 10) was shot without firing
                    // back (quest 379 analysis 2026-12-13). So a fresh way is planned a few times per
                    // order, MAX_UNREACHABLE_RETRIES, reset only by a new attack command: the loop
                    // above stays bounded, a lasting block still ends the attack.
                    if (baseItemService.getGameEngineMode() != GameEngineMode.MASTER) {
                        // Only the server decides; its give-up or new way reaches the client as sync.
                        return true;
                    }
                    if (unreachableRetries >= MAX_UNREACHABLE_RETRIES || !setPathToTarget()) {
                        stop();
                        return false;
                    }
                    unreachableRetries++;
                    return true;
                }
                if (!getSyncPhysicalMovable().hasDestination()) {
                    if (baseItemService.getGameEngineMode() == GameEngineMode.MASTER) {
                        if (!setPathToTarget()) {
                            stop();
                            return false;
                        }
                    } else {
                        return true;
                    }
                }

                // Check if target has moved away
                if (baseItemService.getGameEngineMode() == GameEngineMode.MASTER) {
                    if (targetPositionLastCheck + CHECK_DELTA < System.currentTimeMillis()) {
                        if (!targetPosition.equals(target.getAbstractSyncPhysical().getPosition())) {
                            targetPosition = target.getAbstractSyncPhysical().getPosition();
                            if (!setPathToTarget()) {
                                stop();
                                return false;
                            }
                        }
                        targetPositionLastCheck = System.currentTimeMillis();
                    }
                }
                return true;
            }

            if (followTarget && getSyncPhysicalMovable().hasDestination()) {
                getSyncPhysicalMovable().stop();
            }

            if (turretAngle != null && !isTurretOnTarget(target.getAbstractSyncPhysical().getPosition())) {
                return true;
            } else if (getAbstractSyncPhysical().canMove()) {
                double angle = getSyncBaseItem().getSyncPhysicalMovable().getPosition().getAngle(target.getAbstractSyncPhysical().getPosition());
                if (getSyncBaseItem().getSyncPhysicalMovable().turnTo(angle)) {
                    return true;
                }
            }

            doAttack(target);
            return true;
        } catch (TargetHasNoPositionException e) {
            // Target may moved to a container
            stop();
            return returnFalseIfReloaded();
        }
    }

    private void tickTurret(DecimalPosition target) {
        if (isTurretOnTarget(target)) {
            return;
        }

        double absoluteTargetAngle = calculateAbsoluteTargetAngle(target);
        double absoluteTurretAngle = calculateAbsoluteTurretAngle();

        double deltaAngle = MathHelper.negateAngle(absoluteTurretAngle) - MathHelper.negateAngle(absoluteTargetAngle);
        double moveAngle = getWeaponType().getTurretAngleVelocity() * PlanetService.TICK_FACTOR;
        if (Math.abs(deltaAngle) < moveAngle) {
            this.turretAngle -= deltaAngle;
        } else {
            this.turretAngle -= Math.signum(deltaAngle) * moveAngle; // TODO Math.signum() return 0 if deltaAngle = 0
        }
    }

    boolean isTurretOnTarget(DecimalPosition target) {
        double absoluteTargetAngle = calculateAbsoluteTargetAngle(target);
        double absoluteTorrentAngle = calculateAbsoluteTurretAngle();
        return MathHelper.compareWithPrecision(MathHelper.getAngle(absoluteTargetAngle, absoluteTorrentAngle), 0.0, MAX_DELTA_ANGLE);
    }

    private double calculateAbsoluteTargetAngle(DecimalPosition target) {
        return this.getAbstractSyncPhysical().getPosition().getAngle(target);
    }

    private double calculateAbsoluteTurretAngle() {
        return this.turretAngle + this.getAbstractSyncPhysical().getAngle();
    }

    private void doAttack(SyncBaseItem targetItem) {
        if (reloadProgress >= weaponType.getReloadTime()) {
            projectileService.fireProjectile(getSyncBaseItem(), targetItem);
            reloadProgress = 0;
        }
    }

    public void stop() {
        target = null;
        targetPosition = null;
    }

    private boolean returnFalseIfReloaded() {
        return reloadProgress < weaponType.getReloadTime();
    }

    @Override
    public void synchronize(SyncBaseItemInfo syncBaseItemInfo) {
        if (syncBaseItemInfo.getTarget() != null) {
            target = syncItemContainerService.getSyncBaseItemSave(syncBaseItemInfo.getTarget());
            targetPosition = target.getAbstractSyncPhysical().getPosition();
            targetPositionLastCheck = System.currentTimeMillis();
        } else {
            target = null;
            targetPosition = null;
        }
        followTarget = syncBaseItemInfo.getFollowTarget();
        reloadProgress = syncBaseItemInfo.getReloadProgress();
        // Reconcile turretAngle with the *current* WeaponType: a warm restart restores
        // SyncBaseItemInfo from a backup taken before turretAngleVelocity was nulled (e.g. when
        // converting a turreted projectile tower to a Tesla coil), so a non-null backup value
        // would survive even though the new weapon has no turret. Subsequent tickTurret() calls
        // would then NPE on getTurretAngleVelocity() * TICK_FACTOR — caught by the outer
        // try/catch in BaseItemService, which silently stops the unit, re-guards it, and the
        // cycle repeats every tick: muzzle-flash plays each retry but the LIGHTNING/IMPACT
        // branch is never reached, so the player sees no bolt and no damage until something
        // resolves the loop.
        if (weaponType.getTurretAngleVelocity() == null) {
            turretAngle = null;
        } else {
            turretAngle = syncBaseItemInfo.getTurretAngle() != null
                    ? syncBaseItemInfo.getTurretAngle()
                    : 0.0;
        }
    }

    @Override
    public void fillSyncItemInfo(SyncBaseItemInfo syncBaseItemInfo) {
        if (target != null && target.isAlive()) {
            syncBaseItemInfo.setTarget(target.getId());
        }
        syncBaseItemInfo.setFollowTarget(followTarget);
        syncBaseItemInfo.setReloadProgress(reloadProgress);
        syncBaseItemInfo.setTurretAngle(turretAngle);
    }

    public void executeCommand(AttackCommand attackCommand) throws ItemDoesNotExistException {
        SyncBaseItem target = syncItemContainerService.getSyncBaseItemSave(attackCommand.getTarget());

        if (!getSyncBaseItem().isEnemy(target)) {
            throw new IllegalArgumentException("Can not attack friendly target. Own: " + getSyncBaseItem() + " target: " + target);
        }

        if (weaponType.getRange() <= 0) {
            throw new IllegalArgumentException("Can not attack target. Range mus be bigger than 0. Own: " + getSyncBaseItem());
        }

        if (weaponType.getDamage() <= 0) {
            throw new IllegalArgumentException("Can not attack target. Damage mus be bigger than 0. Own: " + getSyncBaseItem());
        }

        if (isItemTypeDisallowed(target)) {
            throw new IllegalArgumentException(this + " Weapon not allowed to attack item type: " + target);
        }

        this.target = target;
        followTarget = attackCommand.isFollowTarget();
        if (followTarget) {
            getSyncPhysicalMovable().setPath(attackCommand.getSimplePath());
        }
        targetPosition = target.getAbstractSyncPhysical().getPosition();
        targetPositionLastCheck = System.currentTimeMillis();
        unreachableRetries = 0;
    }

    public boolean isItemTypeDisallowed(SyncBaseItem target) {
        return weaponType.checkItemTypeDisallowed(target.getBaseItemType().getId());
    }

    boolean isAttackAllowed(SyncItem target) {
        return target instanceof SyncBaseItem
                && getAbstractSyncPhysical().hasPosition()
                && target.getAbstractSyncPhysical().hasPosition()
                && !isItemTypeDisallowed((SyncBaseItem) target);
    }

    /**
     * Master only: a new path to the target, or false when the attack cannot go on - the target is on
     * terrain this unit cannot get near, or the way ends short of it, out of weapon range.
     * <p>
     * Driving to the end of a short way and planning again there was a loop: the unit arrived, was still
     * out of range, had no destination, and the next search walked every reachable node again - 1.5 s
     * each on the game-engine thread, every few seconds for as long as the order stood (PROD 23.10.2026).
     */
    private boolean setPathToTarget() {
        SimplePath path = pathingService.setupPathToDestination(getSyncBaseItem(), 0, target);
        if (!path.isDestinationReachable() || !reachesWeaponRange(path, target)) {
            return false;
        }
        getSyncPhysicalMovable().setPath(path);
        syncService.notifySendSyncBaseItem(getSyncBaseItem());
        return true;
    }

    /**
     * False when the way ends short of the target and out of weapon range from there - a way across a
     * narrow channel that ends within range is still an attack.
     */
    public boolean reachesWeaponRange(SimplePath path, SyncItem target) {
        if (!path.isShortOfDestination()) {
            return true;
        }
        List<DecimalPosition> way = path.getWayPositions();
        DecimalPosition end = way.get(way.size() - 1);
        return target.getAbstractSyncPhysical().getDistance(end, getAbstractSyncPhysical().getRadius()) < weaponType.getRange();
    }

    boolean isInRange(SyncBaseItem target) throws TargetHasNoPositionException {
        return getSyncBaseItem().getAbstractSyncPhysical().isInRange(weaponType.getRange(), target);
    }

    public WeaponType getWeaponType() {
        return weaponType;
    }

    public SyncBaseItem getTarget() {
        return target;
    }

    public Double getTurretAngle() {
        return turretAngle;
    }
}
