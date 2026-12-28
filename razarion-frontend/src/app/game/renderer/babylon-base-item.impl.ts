import {Animation} from "@babylonjs/core/Animations/animation";
import {DynamicTexture} from "@babylonjs/core/Materials/Textures/dynamicTexture";
import {Color4} from "@babylonjs/core/Maths/math.color";
import {Vector3} from "@babylonjs/core/Maths/math.vector";
import {AbstractMesh} from "@babylonjs/core/Meshes/abstractMesh";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder";
import {ParticleSystem} from "@babylonjs/core/Particles/particleSystem";
import {Scene} from "@babylonjs/core/scene";
import {Observer} from "@babylonjs/core/Misc/observable";
import {
  BabylonBaseItem,
  BaseItemType,
  DecimalPosition,
  Diplomacy,
  MarkerConfig,
  Vertex,
} from "../../gwtangular/GwtAngularFacade";
import {GwtHelper} from "../../gwtangular/GwtHelper";
import {BabylonItemImpl} from "./babylon-item.impl";
import {BabylonModelService} from "./babylon-model.service";
import {BabylonRenderServiceAccessImpl} from "./babylon-render-service-access-impl.service";
import {ActionService} from "../action.service";
import {UiConfigCollectionService} from "../ui-config-collection.service";
import {SelectionService as TsSelectionService} from "../selection.service";
import {AdvancedDynamicTexture} from '@babylonjs/gui/2D/advancedDynamicTexture';
import {TextBlock} from '@babylonjs/gui/2D/controls/textBlock';
import {Rectangle} from '@babylonjs/gui/2D/controls/rectangle';
import {Image} from '@babylonjs/gui/2D/controls/image';

import {Nullable} from '@babylonjs/core/types';
import {BabylonLightning} from "./babylon-lightning";
import {BabylonEnergyBeam} from "./babylon-energy-beam";
import {BabylonMuzzleFlash} from "./babylon-muzzle-flash";
import {BabylonBuildupEffect} from "./babylon-buildup-effect";
import {BabylonHarvestingBeam} from "./babylon-harvesting-beam";
import {BabylonBuildingDebris} from "./babylon-building-debris";
import {BabylonExplosion} from "./babylon-explosion";
import {BabylonImpact} from "./babylon-impact";
import {BabylonWreckage} from "./babylon-wreckage";
import {BabylonDamageEffect} from "./babylon-damage-effect";
import {RenderObject} from "./render-object";
import {ShipWakeRenderer} from "./ship-wake-renderer";
import {DriveDust} from "./drive-dust";
import {DriveTracks, TrackTrail} from "./drive-tracks";
import {BabylonGroundDecal} from "./babylon-ground-decal";
import {BowWaveHalo} from "./bow-wave-halo";
import {ContainerTransfer} from "./container-transfer";
import {renderBuildLoop, renderDriveLoop, renderServo} from "./procedural-sounds";

// Unit sound levels, relative to the weapon sounds (0.8-1.0).
const SERVO_VOLUME = 0.5;
const ARM_SAMPLE_VOLUME = 0.5;
// 1 = the recording's pitch both ways (asked for 2026-11-06). 0.7 would match the recording's own
// lowering pitch (396 / 566 Hz).
const ARM_RETRACT_PLAYBACK_RATE = 1;
const BUILD_LOOP_VOLUME = 0.35;
const BUILD_SAMPLE_VOLUME = 0.45;
const HARVEST_SAMPLE_VOLUME = 0.4;
const DRIVE_LOOP_VOLUME = 0.28;
const DRIVE_SAMPLE_VOLUME = 0.45;
// Faster than this (m/s) counts as driving; slower is ORCA shuffling or a correction.
const DRIVE_MIN_SPEED = 0.25;
// A jump further than this in one tick is a teleport/snap, not driving.
const DRIVE_MAX_TICK_DISTANCE = 8;
// The engine keeps running this long after the last move, so short stops don't stutter it.
const DRIVE_HOLD_MS = 400;
// Turning on the spot faster than this (radians per second, ~6°/s) runs the engine too.
const DRIVE_MIN_TURN_RATE = 0.1;
// A puff of dust every so many metres driven.
const DUST_SPACING_M = 0.45;
// Engine pitch while turning on the spot: a slow drive.
const TURN_ENGINE_PITCH = 0.9;
import {Subscription} from 'rxjs';
import {SnapSmoother} from "./snap-smoother";
import {TickPacer} from './tick-pacer';
import {FactoryProgressGlide} from './factory-progress-glide';

// Wave-bobbing for ships: small sinusoidal Y / pitch / roll oscillation so
// stationary water units visibly ride the surface. Three different periods
// (and a per-ship phase offset derived from the item id) keep neighbouring
// ships from rocking in sync, which would betray the procedural source.
const SHIP_BOB_AMP_Y_M = 0.08;
const SHIP_BOB_AMP_PITCH = 0.025;  // ~1.4 deg
const SHIP_BOB_AMP_ROLL = 0.040;   // ~2.3 deg
const SHIP_BOB_PERIOD_Y_S = 3.2;
const SHIP_BOB_PERIOD_PITCH_S = 4.1;
const SHIP_BOB_PERIOD_ROLL_S = 5.3;

export class BabylonBaseItemImpl extends BabylonItemImpl implements BabylonBaseItem {
  private static trailSmokeTextureCache: DynamicTexture | null = null;

  // See GWT java PlanetService
  static readonly TICK_TIME_MILLI_SECONDS: number = 100;
  /** How long a unit glides to the position of a tick - see TickPacer. Fed by the renderer per tick. */
  static readonly tickPacer = new TickPacer();
  /**
   * A position this far from where the unit is drawn is not driven there, it is set: a unit that
   * appears, is unloaded or was put somewhere else must not be seen gliding across the map.
   */
  private static readonly TELEPORT_DISTANCE = 20;
  /** A tick that moved a unit less than this (squared, 1 cm) did not move it. */
  private static readonly DRIVING_STEP_SQ = 0.0001;
  private baseId: number;
  private harvestingBeamEffect: BabylonHarvestingBeam | null = null;
  private nameBlock: TextBlock | null = null;
  private emoteBubble: Rectangle | null = null;
  /** Over an own building that stands still for want of something, see setStatusIcon. */
  private statusIcon: Image | null = null;
  private statusIconSource: string | null = null;
  private static readonly EMOTE_MILLIS = 3500;
  private buildup: number | null = null;
  private progress: number = 0;
  private idle = false;
  private position3D: Vector3 | null = null;
  private oldPosition3D: Vector3 | null = null;
  /** Where the glide from oldPosition3D to position3D is, without the fading correction offset. */
  private glidePosition3D: Vector3 | null = null;
  private readonly snapSmoother = new SnapSmoother();
  private lastPositionUpdateTime: number | null = null;
  /** The glide of the current position update, fixed when it starts so a change of pace cannot jerk it. */
  private positionGlideMillis = BabylonBaseItemImpl.TICK_TIME_MILLI_SECONDS;
  private rotationGlideMillis = BabylonBaseItemImpl.TICK_TIME_MILLI_SECONDS;
  /** Frames drawn at the target of a driving tick, not yet known to be waiting - see interpolate. */
  private heldWaitFrames = 0;
  private rotation3D: Vector3 | null = null;
  private oldRotation3D: Vector3 | null = null;
  private lastRotationUpdateTime: number | null = null;
  private idleCallback: ((idle: boolean) => void) | null = null;
  private buildupCallback: ((buildup: number) => void) | null = null;
  private healthCallback: ((health: number) => void) | null = null;
  private lastHealth: number = 1.0;
  /**
   * One GUI texture for the names over all units, made when the first name is needed. It used to be
   * one full-screen texture per unit, name or not: a screen-sized canvas each (~8 MB at 1920x1080) and
   * one more full-screen layer blended per frame - for a label that only other players' units carry.
   */
  private static nameTexture: AdvancedDynamicTexture | null = null;
  private buildupEffect: BabylonBuildupEffect | null = null;
  private cleanedUp = false;
  private isExploding = false;
  private damageEffect: BabylonDamageEffect | null = null;
  private factoryBuildPhase: 'idle' | 'intro' | 'progress' | 'finished' = 'idle';
  private readonly factoryProgressGlide = new FactoryProgressGlide();
  /** Draws the build progress every frame, only while the factory builds. */
  private factoryProgressObserver: Observer<Scene> | null = null;
  private factoryScanEffect: BabylonBuildupEffect | null = null;
  // Preview model of the unit currently being built by this factory (null when idle).
  private factoryBuildPreviewRenderObject: RenderObject | null = null;
  private factoryBuildPreviewBuildupEffect: BabylonBuildupEffect | null = null;
  private factoryBuildPreviewTypeId: number = 0;
  // Server-provided rally point in game coords (DecimalPosition.x → world X, .y → world Z).
  // Null until the first tick after factory creation. Used by the outro animation so the build
  // preview slides to the actual spawn position instead of the static FactoryType offset.
  private factoryRallyPointGameX: number | null = null;
  private factoryRallyPointGameZ: number | null = null;
  private wakeRenderer: ShipWakeRenderer | null = null;
  // Land units only: the dust behind them, and the metres driven since the last puff.
  private driveDust: DriveDust | null = null;
  private dustDistance = 0;
  private trackTrail: TrackTrail | null = null;
  // Bow-wave foam halo for non-movable water units (e.g. dockyards).
  // Movable water units get their halo via ShipWakeRenderer instead. Created
  // lazily on first setPosition so it doesn't briefly flash at world origin.
  private bowHalo: BowWaveHalo | null = null;
  // Ground plate for buildings whose type has a ground decal radius (e.g. bot extractors); created lazily in setPosition.
  private groundDecal: BabylonGroundDecal | null = null;
  private nameVisibilitySubscription: Subscription | null = null;
  /** Set while this unit, just unloaded, is on its way from the transporter to the ground. */
  private unloading: ContainerTransfer | null = null;
  /** The transporter that takes the model in once the item is disposed. */
  private loadingInto: BabylonBaseItemImpl | null = null;
  // Drive sound: on while position updates keep coming faster than DRIVE_MIN_SPEED.
  private driveSoundUntil = 0;
  private driveSoundActive = false;
  // Fastest speed seen so far; the engine pitch rises towards it. Speed is not in the client DTO.
  private driveReferenceSpeed = 3;
  private drivePitch = TURN_ENGINE_PITCH;

  constructor(id: number,
              private baseItemType: BaseItemType,
              baseId: number,
              diplomacy: Diplomacy,
              userName: string,
              rendererService: BabylonRenderServiceAccessImpl,
              actionService: ActionService,
              tsSelectionService: TsSelectionService,
              babylonModelService: BabylonModelService,
              uiConfigCollectionService: UiConfigCollectionService,
              disposeCallback: ((permanent: boolean) => void) | null) {
    super(id,
      baseItemType,
      diplomacy,
      rendererService,
      babylonModelService,
      uiConfigCollectionService,
      actionService,
      tsSelectionService,
      rendererService.baseItemContainer,
      disposeCallback);

    this.baseId = baseId;
    this.updateItemCursor();

    if (baseItemType.getPhysicalAreaConfig().fulfilledMovable()) {
      rendererService.addInterpolationListener(this);
      if (this.isWaterUnit()) {
        this.wakeRenderer = new ShipWakeRenderer(rendererService.getScene());
      } else {
        this.driveDust = DriveDust.get(rendererService.getScene());
        this.trackTrail = new TrackTrail(DriveTracks.get(rendererService.getScene()));
      }
    }
    // BowWaveHalo for non-movable water units is created lazily in setPosition.

    this.setupName(userName);
    this.preloadWeaponAndExplosionAudio();
  }

  // Pre-warms the audio buffer cache so the very first muzzle/impact/explosion
  // shot has no network+decode latency. Construction takes seconds — plenty of
  // time for the buffers to be ready before the first shot fires.
  private preloadWeaponAndExplosionAudio(): void {
    const audioService = this.rendererService.babylonAudioService;
    const weapon = this.baseItemType.getWeaponType();
    const muzzleId = weapon?.getMuzzleFlashAudioConfig()?.getAudioId();
    if (muzzleId != null) {
      audioService.preloadAudio(muzzleId);
    }
    const impactId = weapon?.getImpactAudioConfig()?.getAudioId();
    if (impactId != null) {
      audioService.preloadAudio(impactId);
    }
    const explosionId = this.baseItemType.getExplosionAudioItemConfigId();
    if (explosionId != null) {
      audioService.preloadAudio(explosionId);
    }
    // The builder arm loop is NOT loaded here: the builder is the first unit, so this would put it
    // into the first seconds of the game. It loads on selection or on the first build instead.
  }

  override select(active: boolean): void {
    super.select(active);
    if (active) {
      this.preloadBuildArmAudio();
    }
  }

  private preloadBuildArmAudio(): void {
    const armAudioId = this.baseItemType.getBuildArmAudioId();
    if (armAudioId != null) {
      this.rendererService.babylonAudioService.preloadAudio(armAudioId);
    }
    // The building loop starts when the arm is out - loaded on selection, it is there by then.
    const buildAudioId = this.baseItemType.getBuildAudioId();
    if (buildAudioId != null) {
      this.rendererService.babylonAudioService.preloadAudio(buildAudioId);
    }
    const harvestAudioId = this.baseItemType.getHarvestAudioId();
    if (harvestAudioId != null) {
      this.rendererService.babylonAudioService.preloadAudio(harvestAudioId);
    }
  }

  public static createDummy(id: number): BabylonBaseItem {
    return new class implements BabylonBaseItem {
      getBaseItemType(): BaseItemType {
        return <any>{}
      }

      dispose(): void {
      }

      removeFromView(): void {
      }

      setAngle(angle: number): void {
      }

      getAngle(): number {
        return 0;
      }

      getPosition(): Vertex | null {
        return null;
      }

      setHealth(health: number): void {
      }

      setPosition(position: Vertex): void {
      }

      getId(): number {
        return id;
      }

      setup(): void {
      }

      isEnemy(): boolean {
        return false;
      }

      select(active: boolean): void {
      }

      hover(active: boolean): void {
      }

      mark(markerConfig: MarkerConfig | null): void {
      }

      setBuildingPosition(xOrPosition: any, y?: number): void {

      }

      setHarvestingPosition(harvestingPosition: DecimalPosition | null): void {
      }

      setBuildup(buildup: number): void {
      }

      setConstructing(progress: number, constructingBaseItemTypeId: number): void {
      }

      setFactoryRallyPoint(xOrPosition: any, y?: number): void {
      }

      setIdle(idle: boolean): void {

      }

      onProjectileFired(tagetSyncBaseItemId: number, targetPosition: DecimalPosition): void {
      }

      onExplode(): void {
      }

      getBaseId(): number {
        return 0;
      }

      updateUserName(userName: string): void {
      }

      setTurretAngle(turretAngle: number): void {
      }

      enterContainer(): void {
      }

      leaveContainer(): void {
      }
    }
  }

  enterContainer(): void {
    this.loadingInto = this.rendererService.findContainerOf(this);
    this.dispose();
  }

  leaveContainer(): void {
    const transporter = this.rendererService.findContainerOf(this);
    if (!transporter) {
      return;
    }
    this.unloading = new ContainerTransfer(this.rendererService.getScene(), this.getRenderObject().getModel3D(),
      transporter.getRenderObject().getModel3D(), this.getRadius(), 'unload', () => {
        this.unloading = null;
        this.raiseLandingDust();
      });
  }

  private raiseLandingDust(): void {
    const position = this.getContainer().position;
    const radius = this.getRadius();
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      this.driveDust?.puff(position.x + Math.sin(angle) * radius, position.y + 0.2, position.z + Math.cos(angle) * radius);
    }
  }

  /** The item is gone for the game, but a unit that went into a transporter is still seen going in. */
  protected override disposeRenderObject(): void {
    if (!this.loadingInto) {
      super.disposeRenderObject();
      return;
    }
    const renderObject = this.getRenderObject();
    renderObject.setActionManager(null);
    renderObject.getModel3D().getChildMeshes().forEach(mesh => mesh.isPickable = false);
    new ContainerTransfer(this.rendererService.getScene(), renderObject.getModel3D(),
      this.loadingInto.getRenderObject().getModel3D(), this.getRadius(), 'load', () => super.disposeRenderObject());
  }

  override dispose() {
    if (this.isExploding) {
      return;
    }
    this.cleanupBaseItemSafely();
    super.dispose();
  }

  override setPosition(position: Vertex): void {
    super.setPosition(position);
    // Lazy bow-wave halo for non-movable water buildings (e.g. dockyards).
    // Movable water units route their halo through ShipWakeRenderer instead.
    if (
      position &&
      this.isWaterUnit() &&
      !this.baseItemType.getPhysicalAreaConfig().fulfilledMovable()
    ) {
      if (!this.bowHalo) {
        const radius = this.baseItemType.getPhysicalAreaConfig().getRadius();
        // Square halo slightly larger than the building footprint.
        const size = radius * 2.4;
        this.bowHalo = new BowWaveHalo(this.rendererService.getScene(), size, size);
      }
      const c = this.getContainer();
      this.bowHalo.setPose(c.position.x, c.position.z, c.rotation.y);
    }
    const groundDecalRadius = this.baseItemType.getGroundDecalRadius?.() ?? 0;
    if (position && groundDecalRadius > 0 && !this.cleanedUp
      && !this.baseItemType.getPhysicalAreaConfig().fulfilledMovable()) {
      if (!this.groundDecal) {
        this.groundDecal = new BabylonGroundDecal(this.rendererService.getScene(), groundDecalRadius, this.rendererService);
      }
      const c = this.getContainer();
      this.groundDecal.place(c.position.x, c.position.z, c.rotation.y);
    }
  }

  override removeFromView() {
    if (this.isExploding) {
      return;
    }
    this.cleanupBaseItemSafely();
    super.removeFromView();
  }

  /** The effects may fail; the model still has to go (see BabylonItemImpl.disposeInternal). */
  private cleanupBaseItemSafely() {
    try {
      this.cleanupBaseItem();
    } catch (e) {
      BabylonItemImpl.reportDisposeFailure(this.baseItemType.getInternalName(), this.getId(), e);
    }
  }

  private cleanupBaseItem() {
    if (this.baseItemType.getPhysicalAreaConfig().fulfilledMovable()) {
      this.rendererService.removeInterpolationListener(this);
    }
    this.rendererService.babylonAudioService.releaseLoop(this.soundKey('drive'));
    this.rendererService.babylonAudioService.releaseLoop(this.soundKey('build'));
    this.rendererService.babylonAudioService.releaseLoop(this.soundKey('harvest'));
    this.driveSoundActive = false;
    this.unloading?.cancel();
    this.unloading = null;
    this.wakeRenderer?.dispose();
    this.wakeRenderer = null;
    this.bowHalo?.dispose();
    this.bowHalo = null;
    this.groundDecal?.dispose();
    this.groundDecal = null;
    this.cleanedUp = true;
    this.buildupEffect?.cleanup();
    this.buildupEffect = null;
    this.harvestingBeamEffect?.dispose();
    this.harvestingBeamEffect = null;
    this.damageEffect?.dispose();
    this.damageEffect = null;
    this.factoryBuildPhase = 'idle';
    this.stopFactoryProgressGlide();
    this.disposeFactoryScanEffect();
    this.disposeFactoryBuildPreview();
    this.nameVisibilitySubscription?.unsubscribe();
    this.nameVisibilitySubscription = null;
    if (this.nameBlock) {
      BabylonBaseItemImpl.nameTexture?.removeControl(this.nameBlock);
      this.nameBlock.dispose();
      this.nameBlock = null;
    }
    this.removeEmote();
    this.setStatusIcon(null);
  }

  /**
   * An icon over an own building that stands still for want of something: a factory with something
   * to build and no Razarion for it, a radar without power (playtest 2026-12-28: the player looks at
   * the building, not at the cockpit, and with several of them the cockpit does not say which). Own
   * buildings only - over an enemy's it would tell that the enemy is broke or out of power. The
   * renderer sets it from the ids the client reports (BabylonRenderServiceAccessImpl.statusIconOf)
   * and again for a building that comes back into view; null takes it down.
   * <p>
   * On the same layer as the names and the emotes, where the name would stand - an own unit has no
   * name. It pulses slowly, like the warnings in the cockpit, and takes no taps.
   */
  setStatusIcon(source: string | null): void {
    if (source === this.statusIconSource) {
      return;
    }
    if (this.statusIcon) {
      BabylonBaseItemImpl.nameTexture?.removeControl(this.statusIcon);
      this.statusIcon.dispose();
      this.statusIcon = null;
      this.statusIconSource = null;
    }
    if (!source || GwtHelper.gwtIssueStringEnum(this.diplomacy, Diplomacy) !== Diplomacy.OWN) {
      return;
    }
    const icon = new Image('status icon', source);
    icon.width = '44px';
    icon.height = '44px';
    icon.isPointerBlocker = false;
    BabylonBaseItemImpl.unitNameTexture(this.rendererService.getScene()).addControl(icon);
    icon.linkWithMesh(this.getContainer());
    icon.linkOffsetY = -70 - this.baseItemType.getPhysicalAreaConfig().getRadius() * 2;
    this.statusIcon = icon;
    this.statusIconSource = source;
    const start = performance.now();
    const pulse = () => {
      if (this.statusIcon !== icon) {
        return;
      }
      icon.alpha = 0.7 + 0.3 * Math.cos((performance.now() - start) / 1600 * 2 * Math.PI);
      requestAnimationFrame(pulse);
    };
    requestAnimationFrame(pulse);
  }

  /**
   * A sign over the unit for a few seconds - a wave, a thumb (EmoteService). The bare sign above
   * the name, no plate behind it: it jumps up large for a moment, so the eye catches it, and
   * settles. The cost is that of the name beside it - a linked control redraws the layer every
   * frame anyway while the unit moves - and only for the seconds it shows.
   */
  showEmote(glyph: string): void {
    this.removeEmote();
    const bubble = new Rectangle('emote');
    bubble.width = '90px';
    bubble.height = '70px';
    bubble.thickness = 0;
    bubble.isPointerBlocker = false;
    const text = new TextBlock();
    text.text = glyph;
    text.fontSize = glyph.length > 2 ? 30 : 40;
    text.fontWeight = 'bold';
    text.color = '#ffffff';
    // The emoji carry their own colours; the outline is for "GG" and keeps it readable on any ground.
    text.outlineWidth = 4;
    text.outlineColor = 'black';
    text.shadowColor = 'rgba(0, 0, 0, 0.6)';
    text.shadowBlur = 6;
    text.shadowOffsetY = 2;
    bubble.addControl(text);
    BabylonBaseItemImpl.unitNameTexture(this.rendererService.getScene()).addControl(bubble);
    bubble.linkWithMesh(this.getContainer());
    bubble.linkOffsetY = -105 - this.baseItemType.getPhysicalAreaConfig().getRadius() * 2;
    bubble.scaleX = bubble.scaleY = 0.3;
    const start = performance.now();
    const tick = () => {
      if (this.emoteBubble !== bubble) {
        return;
      }
      const t = performance.now() - start;
      bubble.scaleX = bubble.scaleY = BabylonBaseItemImpl.emoteScale(t);
      bubble.alpha = t > BabylonBaseItemImpl.EMOTE_MILLIS - 500 ? Math.max(0, (BabylonBaseItemImpl.EMOTE_MILLIS - t) / 500) : 1;
      if (t >= BabylonBaseItemImpl.EMOTE_MILLIS) {
        this.removeEmote();
        return;
      }
      requestAnimationFrame(tick);
    };
    this.emoteBubble = bubble;
    requestAnimationFrame(tick);
  }

  /**
   * Size of the sign over its life: from small up to 1.7 in a fifth of a second, back to 1 by
   * half a second, then held.
   */
  static emoteScale(t: number): number {
    const PEAK = 1.7, UP = 200, SETTLE = 500;
    if (t <= UP) {
      const p = t / UP;
      return 0.3 + (PEAK - 0.3) * (1 - Math.pow(1 - p, 3));
    }
    if (t <= SETTLE) {
      const p = (t - UP) / (SETTLE - UP);
      return PEAK - (PEAK - 1) * (p * p * (3 - 2 * p));
    }
    return 1;
  }

  private removeEmote(): void {
    if (this.emoteBubble) {
      BabylonBaseItemImpl.nameTexture?.removeControl(this.emoteBubble);
      this.emoteBubble.dispose();
      this.emoteBubble = null;
    }
  }

  getBaseItemType(): BaseItemType {
    return this.baseItemType;
  }

  getHealth(): number {
    return this.lastHealth;
  }

  setHealthCallback(callback: ((health: number) => void) | null) {
    this.healthCallback = callback;
  }

  setHealth(health: number): void {
    this.lastHealth = health;
    if (this.healthCallback) {
      this.healthCallback(health);
    }

    // Damage visual effects (smoke, fire, material darkening)
    if (health < 1.0) {
      if (!this.damageEffect) {
        this.damageEffect = new BabylonDamageEffect(
          this.rendererService.getScene(),
          this.getContainer(),
          this.baseItemType.getPhysicalAreaConfig().getRadius()
        );
      }
      this.damageEffect.update(health);
    } else if (this.damageEffect) {
      this.damageEffect.update(1.0);
      this.damageEffect.dispose();
      this.damageEffect = null;
    }
  }

  getBuildup(): number {
    return this.buildup ?? 1.0;
  }

  /**
   * Null until the engine has reported a buildup for this item. Most items never do and are
   * simply finished, which is why getBuildup() defaults to 1.0 - but a construction site that
   * was just placed has not reported yet either, and reading that as "done" makes it invisible
   * to anything looking for something to finish.
   */
  getBuildupOrNull(): number | null {
    return this.buildup;
  }

  setBuildup(buildup: number): void {
    const previousBuildup = this.buildup;
    this.buildup = buildup;
    if (this.buildupCallback) {
      this.buildupCallback(buildup);
    }
    this.getRenderObject().setEffectsActive(buildup >= 1.0);

    if (buildup >= 1.0) {
      if (this.buildupEffect?.isInitialized()) {
        this.buildupEffect.complete();
        if (!this.buildupEffect.isBuildingBeamActive()) {
          this.buildupEffect = null;
        }
        this.updateItemCursor();
      }
      return;
    }

    // Buildup not progressing: builder stopped, remove ring but keep mesh state
    if (previousBuildup !== null && buildup === previousBuildup) {
      if (this.buildupEffect?.isInitialized()) {
        this.buildupEffect.cleanupRing();
      }
      return;
    }

    if (!this.buildupEffect) {
      this.buildupEffect = new BabylonBuildupEffect(
        this.rendererService.getScene(),
        this.getContainer() as Mesh,
        BabylonRenderServiceAccessImpl.color4Diplomacy(this.diplomacy),
        this.baseItemType.getPhysicalAreaConfig().getRadius()
      );
    }

    if (!this.buildupEffect.isInitialized()) {
      this.buildupEffect.init();
    }

    if (this.buildupEffect.isInitialized() && !this.buildupEffect.hasScanLine()) {
      this.buildupEffect.createRing();
    }

    if (this.buildupEffect.isInitialized()) {
      this.buildupEffect.updateVisibility(buildup);
    }
  }

  setConstructing(progress: number, constructingBaseItemTypeId: number): void {
    const previousProgress = this.progress;
    this.progress = Math.max(0, progress);

    const renderObject = this.getRenderObject();

    // Factory build animation: intro (platform goes down) then progress-scrubbed (platform rises).
    // progress < 0 is the master's warmup sentinel (see SyncFactory.fillSyncItemInfo).
    if (renderObject.hasProgressAnimation()) {
      // Hand-off: the master created the finished unit inside the factory - where the preview stands -
      // and moved on: to the next unit of the queue (warmup progress < 0, or a fresh low progress) or
      // to idle (progress 0). The real unit arrives in the same tick, so the preview goes now; it
      // drives out by itself. Also from 'progress': the client does not always see the 1.0 before
      // the master moves on.
      const nextCycle = progress < 0 || progress < previousProgress - 0.5;
      if ((this.factoryBuildPhase === 'finished' && progress < 1.0)
        || (this.factoryBuildPhase === 'progress' && progress !== 0 && nextCycle)) {
        this.endFactoryBuildCycle();
      }

      // Resume mid-build after a recreate: the item was culled out of view while building and the
      // camera scrolled back, so a fresh instance starts in 'idle' and never receives the progress<0
      // warmup sentinel that normally drives idle->intro->progress. Promote it straight into the
      // progress phase (skipping the intro platform-descend) so the progress branch below restores
      // the scan plate, build preview and platform height instead of the unit popping in abruptly.
      if (progress > 0 && this.factoryBuildPhase === 'idle') {
        this.factoryBuildPhase = 'progress';
        renderObject.resumeBuildAnimation();
        this.startFactoryProgressGlide(progress);
        this.startBuildSound();
      }

      if (progress < 0 && this.factoryBuildPhase === 'idle') {
        // Warmup phase: play intro animation (platform goes down)
        this.factoryBuildPhase = 'intro';
        const introSeconds = this.baseItemType.getFactoryType()?.getAnimationIntroSeconds() || 0;
        // The platform going down sounds like the builder's arm, the building like its beam.
        this.playServo(renderObject.getIntroDurationSeconds(introSeconds), true);
        renderObject.setBuildAnimationActive(true, () => {
          if (this.factoryBuildPhase === 'intro') {
            this.factoryBuildPhase = 'progress';
            this.startFactoryProgressGlide(0);
            this.startFactoryScanEffect();
            this.startBuildSound();
          }
        }, introSeconds);
      } else if (progress < 0) {
        // Still in warmup phase (server intro) — skip, intro animation is already playing.
      } else if (progress === 0 && this.factoryBuildPhase !== 'idle') {
        // Factory stopped (unit created or warmup cancelled).
        this.endFactoryBuildCycle();
      } else if (this.factoryBuildPhase === 'progress') {
        const now = Date.now();
        this.factoryProgressGlide.onTick(progress, now, BabylonBaseItemImpl.tickPacer.glideMillis());
        this.startFactoryScanEffect();
        this.startFactoryBuildPreview(constructingBaseItemTypeId);
        this.drawFactoryProgress(now);
      }
      // 'finished': the master holds 1.0 until the unit is created.
    }

    this.handleConstructing();
  }

  private startFactoryProgressGlide(progress: number): void {
    this.factoryProgressGlide.start(progress, Date.now());
    if (!this.factoryProgressObserver) {
      this.factoryProgressObserver = this.rendererService.getScene().onBeforeRenderObservable.add(() => this.drawFactoryProgress(Date.now()));
    }
  }

  private stopFactoryProgressGlide(): void {
    if (this.factoryProgressObserver) {
      this.rendererService.getScene().onBeforeRenderObservable.remove(this.factoryProgressObserver);
      this.factoryProgressObserver = null;
    }
  }

  private drawFactoryProgress(now: number): void {
    if (this.factoryBuildPhase !== 'progress' || this.isExploding) {
      this.stopFactoryProgressGlide();
      return;
    }
    const shown = this.factoryProgressGlide.valueAt(now);
    this.getRenderObject().setProgressAnimationValue(shown);
    this.updateFactoryScanEffectPosition(shown);
    this.updateFactoryBuildPreview(shown);
    if (this.factoryProgressGlide.isFinishedAt(now)) {
      // Built. The preview stands finished in the factory until the master creates the real
      // unit there (it may wait for the unit before to leave the spot); the hand-off in
      // setConstructing then replaces it.
      this.factoryBuildPhase = 'finished';
      this.stopFactoryProgressGlide();
      this.getRenderObject().setBuildAnimationActive(false);
      this.stopBuildSound();
      this.disposeFactoryScanEffect();
      if (this.factoryBuildPreviewBuildupEffect?.isInitialized()) {
        this.factoryBuildPreviewBuildupEffect.complete();
      }
    }
  }

  setFactoryRallyPoint(xOrPosition: any, y?: number): void {
    if (typeof xOrPosition === 'number' && typeof y === 'number') {
      this.factoryRallyPointGameX = xOrPosition;
      this.factoryRallyPointGameZ = y;
    } else if (xOrPosition && typeof xOrPosition.getX === 'function') {
      this.factoryRallyPointGameX = xOrPosition.getX();
      this.factoryRallyPointGameZ = xOrPosition.getY();
    } else {
      this.factoryRallyPointGameX = null;
      this.factoryRallyPointGameZ = null;
    }
  }

  setIdle(idle: boolean): void {
    if (this.idle != idle) {
      if (this.idleCallback) {
        this.idleCallback(idle);
      }
    }
    this.idle = idle;
  }

  getIdle(): boolean {
    return this.idle;
  }

  setIdleCallback(callback: ((idle: boolean) => void) | null) {
    this.idleCallback = callback;
  }

  setBuildupCallback(callback: ((buildup: number) => void) | null) {
    this.buildupCallback = callback;
  }

  handleConstructing(): void {
    // Factory progress slider removed — the scan plate + build preview now provide visual feedback.
  }

  /**
   * Creates the factory's scan plate effect (rectangular holographic plates) inside the rising
   * column footprint. The plate's Y position is updated by updateFactoryScanEffectPosition().
   * Idempotent — safe to call repeatedly while the factory is in the progress phase.
   */
  private startFactoryScanEffect(): void {
    if (this.factoryScanEffect) {
      return;
    }
    const renderObject = this.getRenderObject();
    const footprint = renderObject.getProgressAnimationFootprintExtents();
    if (!footprint) {
      return;
    }
    this.factoryScanEffect = new BabylonBuildupEffect(
      this.rendererService.getScene(),
      this.getContainer() as Mesh,
      BabylonRenderServiceAccessImpl.color4Diplomacy(this.diplomacy),
      // Radius unused by createRectangularScan — pass smallest half-extent for any future fallback.
      Math.min(footprint.width, footprint.depth) / 2
    );
    this.factoryScanEffect.createRectangularScan(footprint.width, footprint.depth);
    // The column rectangle isn't necessarily centered on the model origin, so offset the parent
    // transform to the footprint center. The plates inherit this offset.
    if (this.factoryScanEffect.scanLine) {
      this.factoryScanEffect.scanLine.position.x = footprint.centerX;
      this.factoryScanEffect.scanLine.position.z = footprint.centerZ;
    }
    this.updateFactoryScanEffectPosition(this.factoryProgressGlide.valueAt(Date.now()));
  }

  private updateFactoryScanEffectPosition(progress: number): void {
    if (!this.factoryScanEffect || !this.factoryScanEffect.scanLine) {
      return;
    }
    const yRange = this.getRenderObject().getProgressAnimationLocalYRange();
    if (!yRange) {
      return;
    }
    // Track the column tops as they rise from frame 0 (y=min) to frame last (y=max).
    this.factoryScanEffect.scanLine.position.y = yRange.min + progress * (yRange.max - yRange.min);
  }

  private disposeFactoryScanEffect(): void {
    if (this.factoryScanEffect) {
      this.factoryScanEffect.cleanupRing();
      this.factoryScanEffect = null;
    }
  }

  /**
   * Clones the unit-to-be-built's model3D inside the factory container and prepares a
   * BabylonBuildupEffect for it. Idempotent (returns early if the same typeId is already loaded);
   * disposes and recreates if the factory switched to building a different unit type.
   */
  private startFactoryBuildPreview(constructingBaseItemTypeId: number): void {
    if (constructingBaseItemTypeId <= 0) {
      return;
    }
    if (this.factoryBuildPreviewTypeId === constructingBaseItemTypeId) {
      return;
    }
    this.disposeFactoryBuildPreview();

    // Look up the BaseItemType for the to-be-built unit via the ItemTypeService bridge.
    const itemTypeService: any = (this.rendererService as any).gwtAngularService?.gwtAngularFacade?.itemTypeService;
    if (!itemTypeService || typeof itemTypeService.getBaseItemTypeAngular !== 'function') {
      return;
    }
    const toBeBuiltType = itemTypeService.getBaseItemTypeAngular(constructingBaseItemTypeId);
    if (!toBeBuiltType) {
      return;
    }
    const model3DId = toBeBuiltType.getModel3DId?.();
    if (model3DId == null) {
      return;
    }
    // The preview is decoration on top of the factory's own scan plate. If the glb has not landed
    // yet there is nothing to show and nothing to wait for - the next build cycle asks again, by
    // which time the models are there. Better a plain scan plate than a subscription whose
    // callback lands after the factory finished building.
    if (!this.babylonModelService.isModel3DReady(model3DId)) {
      return;
    }

    this.factoryBuildPreviewTypeId = constructingBaseItemTypeId;
    this.factoryBuildPreviewRenderObject = this.babylonModelService.cloneModel3D(
      model3DId, this.getContainer(), this.diplomacy);

    // Position the preview at the column rectangle center so it sits inside the rising platform
    // rather than at the model origin (which may be offset from the column footprint center).
    const footprint = this.getRenderObject().getProgressAnimationFootprintExtents();
    if (footprint) {
      this.factoryBuildPreviewRenderObject.setPositionXZ(footprint.centerX, footprint.centerZ);
    }

    // Rotate the preview to face toward the rally point offset so the unit looks in the direction
    // it will exit. Game angle convention: atan2(dx, dy) where dy = game Y = Babylon Z.
    // Negate because Babylon's Y rotation is CW from above but models face -Z by default.
    const factoryType = this.baseItemType.getFactoryType();
    const rox = factoryType?.getRallyOffsetX() || 0;
    const roy = factoryType?.getRallyOffsetY() || 0;
    if (rox !== 0 || roy !== 0) {
      this.factoryBuildPreviewRenderObject.setRotationY(-Math.atan2(roy, rox));
    }

    // Set up the buildup effect so meshes above/intersecting the scan line render with the gray/grid
    // build-up shader and meshes fully below render with the unit's normal materials. We deliberately
    // skip createRing() — the factory has its own scan plate so the unit doesn't need its own ring.
    const previewMesh = this.factoryBuildPreviewRenderObject.getModel3D() as Mesh;
    this.factoryBuildPreviewBuildupEffect = new BabylonBuildupEffect(
      this.rendererService.getScene(),
      previewMesh,
      BabylonRenderServiceAccessImpl.color4Diplomacy(this.diplomacy),
      toBeBuiltType.getPhysicalAreaConfig().getRadius()
    );
    this.factoryBuildPreviewBuildupEffect.init();
    // The unit itself, ready when it leaves the factory - made in a quiet moment of the build
    if (GwtHelper.gwtIssueStringEnum(this.diplomacy, Diplomacy) === Diplomacy.OWN) {
      this.babylonModelService.prepareSpareModel3D(model3DId, this.diplomacy);
    }
  }

  /**
   * Updates the build preview's mesh visibility so the scan line stays in sync with the factory's
   * column scan plate. The scan plate's Y is computed from the column animation Y range mapped to
   * the current progress value.
   */
  private updateFactoryBuildPreview(progress: number): void {
    if (!this.factoryBuildPreviewBuildupEffect || !this.factoryBuildPreviewBuildupEffect.isInitialized()) {
      return;
    }
    const yRange = this.getRenderObject().getProgressAnimationLocalYRange();
    if (!yRange) {
      return;
    }
    const localScanY = yRange.min + progress * (yRange.max - yRange.min);
    const worldScanY = this.getContainer().position.y + localScanY;
    this.factoryBuildPreviewBuildupEffect.applyMeshVisibilityAtWorldY(worldScanY);
  }

  private disposeFactoryBuildPreview(): void {
    if (this.factoryBuildPreviewBuildupEffect) {
      this.factoryBuildPreviewBuildupEffect.cleanup();
      this.factoryBuildPreviewBuildupEffect = null;
    }
    if (this.factoryBuildPreviewRenderObject) {
      this.factoryBuildPreviewRenderObject.dispose();
      this.factoryBuildPreviewRenderObject = null;
    }
    this.factoryBuildPreviewTypeId = 0;
  }

  /** Ends the build cycle shown on the factory: outro, sound and scan plate off, preview gone. */
  private endFactoryBuildCycle(): void {
    this.factoryBuildPhase = 'idle';
    this.stopFactoryProgressGlide();
    this.getRenderObject().setBuildAnimationActive(false);
    this.stopBuildSound();
    this.disposeFactoryScanEffect();
    this.disposeFactoryBuildPreview();
  }

  onProjectileFired(targetSyncBaseItemId: number, targetPosition: DecimalPosition): void {
    const targetBaseItem = this.rendererService.getBabylonBaseItemById(targetSyncBaseItemId);
    if (!targetBaseItem) {
      // Benign race: the PROJECTILE_FIRED event references a target the client already removed
      // (destroyed around the same tick). Use debug so it is not forwarded to the server log.
      console.debug("Target base item not found:", targetSyncBaseItemId);
      return;
    }

    const muzzleFlashAudioConfig = this.baseItemType.getWeaponType()?.getMuzzleFlashAudioConfig();
    if (muzzleFlashAudioConfig != null) {
      this.rendererService.babylonAudioService.playAudioAtPositionWithConfig(muzzleFlashAudioConfig, this.getContainer().position);
    }

    const renderObject = this.getRenderObject();
    let startPosition: Vector3 = renderObject.getBeamOrigin() ?? renderObject.getModel3D().getAbsolutePosition();

    const weaponKind = this.baseItemType.getWeaponType()?.getWeaponKind();

    // Procedural muzzle flash particle systems. Skipped for ENERGY_BEAM — that effect draws its
    // own energy-coloured muzzle flash, and the ballistic powder/smoke burst would look wrong on it.
    if (weaponKind !== "ENERGY_BEAM") {
      BabylonMuzzleFlash.fire(this.rendererService.getScene(), startPosition, this.getContainer().forward.clone());
    }

    const targetPos = targetBaseItem.getContainer().position.clone();
    // Raise impact point above the target so the effect is visible, not hidden inside the mesh
    const targetRadius = targetBaseItem.getBaseItemType().getPhysicalAreaConfig().getRadius();
    targetPos.y += targetRadius * 0.8;

    // Both sides are recorded, so a camera following either base counts this fight as its own.
    this.rendererService.combatTracker.record(targetPos, [this.getBaseId(), targetBaseItem.getBaseId()]);

    if (weaponKind === "ENERGY_BEAM") {
      const scene = this.rendererService.getScene();
      // Event-driven, one shot per fire (like LIGHTNING): open the sustained beam, then dispose it
      // after a short on-time. Origin is re-read each frame so it tracks the muzzle/turret.
      const containerPosition = this.getContainer().position;
      const beam = new BabylonEnergyBeam(
        scene,
        () => renderObject.getBeamOrigin(),
        () => containerPosition.clone()
      );
      beam.start(targetPos);
      const durationMs = this.baseItemType.getWeaponType()?.getLightningDurationMs() ?? 350;
      setTimeout(() => beam.dispose(), durationMs);
      BabylonImpact.detonate(scene, targetPos);
      const impactAudioConfig = this.baseItemType.getWeaponType()?.getImpactAudioConfig();
      if (impactAudioConfig != null) {
        this.rendererService.babylonAudioService.playAudioAtPositionWithConfig(impactAudioConfig, targetPos);
      }
      return;
    }

    if (weaponKind === "LIGHTNING") {
      const scene = this.rendererService.getScene();
      const durationMs = this.baseItemType.getWeaponType()?.getLightningDurationMs() ?? undefined;
      BabylonLightning.fire(scene, startPosition, targetPos, durationMs);
      // Lightning has no flying projectile, so the impact VFX must be triggered here.
      BabylonImpact.detonate(scene, targetPos);
      const impactAudioConfig = this.baseItemType.getWeaponType()?.getImpactAudioConfig();
      if (impactAudioConfig != null) {
        this.rendererService.babylonAudioService.playAudioAtPositionWithConfig(impactAudioConfig, targetPos);
      }
      return;
    }

    this.createProjectile(startPosition, null, targetPos);
  }

  onExplode(): void {
    const start = performance.now();
    try {
      this.explode();
    } finally {
      this.rendererService.tickApplyProbe.recordExplode(performance.now() - start);
    }
  }

  private explode(): void {
    // A unit dying is the moment a filmed battle is about, and it is the last chance to note
    // where it happened - the item is on its way out.
    this.rendererService.combatTracker.record(this.getContainer().position.clone(), [this.getBaseId()]);

    // Drop selection brackets, hover, and the marker disc BEFORE the debris loop detaches
    // and clones child meshes — otherwise these container-parented decorations get treated as
    // regular child meshes, cloned 3x and tumbled with the wreckage.
    this.select(false);
    this.hover(false);
    this.mark(null);

    const explosionAudioId = this.baseItemType.getExplosionAudioItemConfigId();
    if (explosionAudioId != null) {
      this.rendererService.babylonAudioService.playAudioAtPosition(explosionAudioId, this.getContainer().position);
    }

    // Fireball + debris + shockwave — procedural effect, independent of server-side
    // NodeParticleSystemSet data so it also runs in gwtmock mode.
    BabylonExplosion.detonate(
      this.rendererService.getScene(),
      this.getContainer().position.clone(),
    );

    const wreckagePosition = this.getContainer().position.clone();
    const wreckageRadius = this.baseItemType.getPhysicalAreaConfig().getRadius();
    const scene = this.rendererService.getScene();

    this.isExploding = true;
    setTimeout(() => {
      try {
        // Freeze all AnimationGroups targeting this render object. Otherwise loop/idle
        // animations (spinning dishes, fans, construction progress) keep writing to the
        // detached debris meshes' position/rotation every frame and fight with the
        // physics integration in BabylonBuildingDebris.
        this.stopAllAnimations();

        // Collect the visible child meshes, clone each a few times for density, and
        // detach them into world space — then let BabylonBuildingDebris simulate each
        // as an independent rigid body (outward+upward impulse, gravity, ground bounce).
        // Zero Hour–style "wegspicken": individual chunks tumble instead of a uniform
        // radial push (MeshExploder).
        const container = this.getContainer();
        const originals: Mesh[] = [];
        for (const mesh of container.getChildMeshes(false) as Mesh[]) {
          if (mesh.isVisible && mesh.getTotalVertices() > 0) {
            originals.push(mesh);
          }
        }

        const survivingMeshes: Mesh[] = [];
        const clonesPerOriginal = 3;
        for (const orig of originals) {
          // World-space anchor for each chunk's initial position: the mesh's current
          // absolute transform, captured BEFORE detaching so the parent world matrix
          // is still in effect.
          const worldPos = orig.getAbsolutePosition().clone();

          orig.setParent(null);
          orig.position.copyFrom(worldPos);
          survivingMeshes.push(orig);

          for (let c = 0; c < clonesPerOriginal; c++) {
            try {
              const clone = orig.clone(`${orig.name}_debris${c}`, null);
              if (clone) {
                clone.setParent(null);
                clone.material = orig.material;
                // Slight positional jitter so clones don't z-fight with the original.
                clone.position.copyFrom(worldPos);
                clone.position.x += (Math.random() - 0.5) * wreckageRadius * 0.5;
                clone.position.y += Math.random() * 1.5;
                clone.position.z += (Math.random() - 0.5) * wreckageRadius * 0.5;
                survivingMeshes.push(clone);
              }
            } catch (_) {}
          }
        }

        BabylonBuildingDebris.tumble(scene, survivingMeshes, wreckagePosition, settledMeshes => {
          // Order matters: clear isExploding FIRST so the override dispose() guard doesn't
          // no-op the cleanup (the renderObject/container would otherwise leak, and the
          // BaseItem stays registered in BaseItemUiService).
          this.isExploding = false;
          this.dispose();
          BabylonWreckage.spawn(
            scene,
            wreckagePosition,
            wreckageRadius,
            settledMeshes,
            true, // keepDebrisTransforms — physics already placed them on the ground
          );
        });
      } catch (e) {
        console.warn(e);
      }
    }, 100)
  }

  setBuildingPosition(xOrPosition: any, y?: number): void {
    // Only Builders use the buildingPosition channel. Factories also have a build animation
    // (driven via setConstructing) but share the same RenderObject.buildAnimationActive flag,
    // so without this guard the per-tick setBuildingPosition(null) call from BaseItemUiService
    // would cancel the factory's intro animation immediately.
    if (this.baseItemType.getBuilderType() == null) {
      return;
    }

    let bx: number | null = null;
    let by: number | null = null;

    if (typeof xOrPosition === 'number' && typeof y === 'number') {
      bx = xOrPosition;
      by = y;
    } else if (xOrPosition && typeof xOrPosition.getX === 'function') {
      bx = xOrPosition.getX();
      by = xOrPosition.getY();
    }

    const hasPosition = bx !== null && by !== null;

    const renderObject = this.getRenderObject();
    // Idempotency guards: use both the build animation flag (covers the intro window before the
    // beam itself starts) and the beam state (covers units without an intro phase).
    const buildInProgress = renderObject.isBuildAnimationActive() || this.buildupEffect?.isBuildingBeamActive() === true;

    if (hasPosition && buildInProgress) {
      return;
    }
    if (!hasPosition && !buildInProgress) {
      return;
    }

    // Read warmup/cooldown durations from the BuilderType so the intro/outro animations can be
    // time-stretched to match the server-side warmup/cooldown windows. 0 = no scaling.
    const builderType = this.baseItemType.getBuilderType();
    const warmupSeconds = builderType ? builderType.getBuildAnimationWarmupSeconds() : 0;
    const cooldownSeconds = builderType ? builderType.getBuildAnimationCooldownSeconds() : 0;

    const audio = this.rendererService.babylonAudioService;
    if (!hasPosition) {
      this.buildupEffect?.disposeBuildingBeam();
      renderObject.setBuildAnimationActive(false, undefined, undefined, cooldownSeconds);
      audio.releaseLoop(this.soundKey('build'));
      this.playServo(renderObject.getOutroDurationSeconds(cooldownSeconds), false);
      return;
    }
    this.playServo(renderObject.getIntroDurationSeconds(warmupSeconds), true);

    const targetVector = new Vector3(bx!, this.getContainer().position.y, by!);
    // Defer the build beam start until the intro animation finishes (e.g. Builder arm fully
    // extended). For units without an intro phase the callback fires immediately, so the beam
    // starts on the same tick as before — backwards compatible.
    renderObject.setBuildAnimationActive(true, () => {
      // The intro animation can outlast the item's own buildup: when the builder finishes being
      // built in that window, setBuildup drops buildupEffect, and an item that is gone in the
      // meantime has none either. Hence fetched here, not before the intro (5 sessions in 3 days
      // crashed the render tick on that, 2026-11-08).
      if (this.cleanedUp) {
        return;
      }
      // After the cleanedUp check: a loop started for a removed item would hum on with no owner.
      this.startBuildSound();
      this.ensureBuildupEffect().startBuildingBeam(
        targetVector,
        {
          getBeamOrigin: () => renderObject.getBeamOrigin(),
          getContainerPosition: () => this.getContainer().position.clone()
        },
        (target: Vector3) => {
          const targetItem = this.rendererService.findBabylonBaseItemAtPosition(target);
          if (targetItem?.buildupEffect?.scanLine) {
            targetItem.buildupEffect.scanLine.computeWorldMatrix(true);
            return targetItem.buildupEffect.scanLine.getAbsolutePosition().clone();
          }
          return null;
        }
      );
    }, warmupSeconds, cooldownSeconds);
  }

  private ensureBuildupEffect(): BabylonBuildupEffect {
    if (!this.buildupEffect) {
      this.buildupEffect = new BabylonBuildupEffect(
        this.rendererService.getScene(),
        this.getContainer() as Mesh,
        BabylonRenderServiceAccessImpl.color4Diplomacy(this.diplomacy),
        this.baseItemType.getPhysicalAreaConfig().getRadius()
      );
    }
    return this.buildupEffect;
  }

  setHarvestingPosition(xOrPosition: any, y?: number): void {
    let hx: number | null = null;
    let hy: number | null = null;

    if (typeof xOrPosition === 'number' && typeof y === 'number') {
      hx = xOrPosition;
      hy = y;
    } else if (xOrPosition && typeof xOrPosition.getX === 'function') {
      hx = xOrPosition.getX();
      hy = xOrPosition.getY();
    }

    const hasPosition = hx !== null && hy !== null;

    if (hasPosition && this.harvestingBeamEffect?.isActive()) {
      return;
    }
    if (!hasPosition && !this.harvestingBeamEffect) {
      return;
    }

    const audio = this.rendererService.babylonAudioService;
    if (!hasPosition) {
      this.harvestingBeamEffect?.dispose();
      this.harvestingBeamEffect = null;
      audio.releaseLoop(this.soundKey('harvest'));
      return;
    }
    // Only a recorded sound: there is no synthetic harvesting hum.
    const harvestAudioId = this.baseItemType.getHarvestAudioId();
    if (harvestAudioId != null) {
      audio.requestLoop(this.soundKey('harvest'), 'harvest', this.getContainer(), {audioId: harvestAudioId},
        HARVEST_SAMPLE_VOLUME, 1);
    }

    const renderObject = this.getRenderObject();
    this.harvestingBeamEffect = new BabylonHarvestingBeam(
      this.rendererService.getScene(),
      () => renderObject.getBeamOrigin(),
      () => this.getContainer().position.clone()
    );
    const terrainY = this.rendererService.getTerrainHeightAt(hx!, hy!) ?? 0;
    this.harvestingBeamEffect.start(new Vector3(hx!, terrainY, hy!));
  }

  getBaseId(): number {
    return this.baseId;
  }

  setTurretAngle(turretAngle: number): void {
    if (this.getRenderObject().getTurretMesh() != null) {
      this.getRenderObject().getTurretMesh()!.rotationQuaternion = null;
      this.getRenderObject().getTurretMesh()!.rotation.y = -turretAngle;
    }
  }

  updateUserName(userName: string): void {
    if (this.nameBlock) {
      this.nameBlock.text = userName;
    } else {
      this.setupName(userName);
    }
  }

  override onPosition3D(position3D: Vector3): boolean {
    this.updateDriveSound(position3D);
    let updateImmediately = !this.position3D || this.lastPositionUpdateTime === null
      || Vector3.Distance(this.getContainer().position, position3D) > BabylonBaseItemImpl.TELEPORT_DISTANCE;
    // The frames it stood at the last target were waiting only if it drives on from there.
    if (this.heldWaitFrames > 0 && this.position3D && !updateImmediately
      && Vector3.DistanceSquared(this.position3D, position3D) > BabylonBaseItemImpl.DRIVING_STEP_SQ) {
      BabylonBaseItemImpl.tickPacer.recordUnitWaitFrames(this.heldWaitFrames);
    }
    this.heldWaitFrames = 0;
    const now = Date.now();
    if (updateImmediately) {
      this.snapSmoother.reset(position3D, now);
      this.oldPosition3D = position3D.clone();
      this.glidePosition3D = position3D.clone();
    } else {
      // A correction moves the start of the glide with it; the fading offset keeps the unit where it is drawn
      const correction = this.snapSmoother.onTarget(position3D, now);
      const glideStart = this.glidePosition3D ?? this.getContainer().position;
      this.oldPosition3D = correction ? glideStart.add(correction) : glideStart.clone();
    }
    this.position3D = position3D.clone();
    this.lastPositionUpdateTime = now;
    this.positionGlideMillis = BabylonBaseItemImpl.tickPacer.glideMillis();
    return updateImmediately;
  }

  override onRotation3D(rotation3D: Vector3): boolean {
    this.updateTurnSound(rotation3D);
    let updateImmediately = this.rotation3D === null || this.lastRotationUpdateTime === null;
    this.oldRotation3D = updateImmediately ? rotation3D.clone() : this.getContainer().rotation.clone();
    this.rotation3D = rotation3D.clone();
    this.lastRotationUpdateTime = Date.now();
    this.rotationGlideMillis = BabylonBaseItemImpl.tickPacer.glideMillis();
    return updateImmediately;
  }

  private soundKey(kind: 'drive' | 'build' | 'harvest'): string {
    return `${kind}-${this.getId()}`;
  }

  /** Bigger units sound deeper: 1.0 at radius ~1.8, clamped to a fifth either way. */
  private sizePitch(): number {
    const radius = this.baseItemType.getPhysicalAreaConfig().getRadius();
    return Math.min(1.3, Math.max(0.75, 1.35 / Math.sqrt(Math.max(radius, 0.1))));
  }

  /** The building hum: the builder's beam, the factory's scan plate. */
  private startBuildSound(): void {
    const audio = this.rendererService.babylonAudioService;
    // A recorded building sound replaces the synthetic one; it keeps its own pitch, like the engine.
    const buildAudioId = this.baseItemType.getBuildAudioId();
    if (buildAudioId != null) {
      audio.requestLoop(this.soundKey('build'), 'build', this.getContainer(), {audioId: buildAudioId},
        BUILD_SAMPLE_VOLUME, 1);
    } else {
      audio.requestLoop(this.soundKey('build'), 'build', this.getContainer(),
        {bufferKey: 'build-loop', render: renderBuildLoop}, BUILD_LOOP_VOLUME, this.sizePitch());
    }
  }

  private stopBuildSound(): void {
    this.rendererService.babylonAudioService.releaseLoop(this.soundKey('build'));
  }

  private playServo(durationSeconds: number, extend: boolean): void {
    if (durationSeconds <= 0) {
      return;
    }
    // A library loop if one is set on the item type, else the synthesised servo.
    const armAudioId = this.baseItemType.getBuildArmAudioId();
    if (armAudioId != null) {
      this.rendererService.babylonAudioService.playLoopForDuration(armAudioId, this.getContainer(),
        durationSeconds, extend ? 1 : ARM_RETRACT_PLAYBACK_RATE, ARM_SAMPLE_VOLUME);
      return;
    }
    // One buffer per tenth of a second, so the sound ends with the arm whatever the warmup.
    const rounded = Math.round(durationSeconds * 10) / 10;
    this.rendererService.babylonAudioService.playProceduralAtNode(
      `servo-${extend ? 'out' : 'in'}-${rounded}`,
      () => renderServo(rounded, extend),
      this.getContainer(),
      SERVO_VOLUME);
  }

  /**
   * The client gets no speed, so it is taken from the position updates: they come once per tick
   * while the unit moves and stop when it stands. The engine is switched off in interpolate()
   * once no move came for DRIVE_HOLD_MS.
   */
  private updateDriveSound(newPosition: Vector3): void {
    if (!this.baseItemType.getPhysicalAreaConfig().fulfilledMovable()
      || this.position3D === null || this.lastPositionUpdateTime === null) {
      return;
    }
    const now = Date.now();
    const dx = newPosition.x - this.position3D.x;
    const dz = newPosition.z - this.position3D.z;
    const distance = Math.sqrt(dx * dx + dz * dz);
    if (distance > DRIVE_MAX_TICK_DISTANCE) {
      return;
    }
    const seconds = Math.max(now - this.lastPositionUpdateTime, 50) / 1000;
    const speed = distance / seconds;
    if (speed < DRIVE_MIN_SPEED) {
      return;
    }
    this.driveReferenceSpeed = Math.max(this.driveReferenceSpeed, speed);
    this.keepEngineRunning(now, 0.85 + 0.3 * Math.min(speed / this.driveReferenceSpeed, 1));
  }

  /**
   * Turning on the spot moves nothing, only the heading changes - the engine runs all the same.
   * Only the yaw counts: the tilt follows the terrain and changes while driving straight.
   */
  private updateTurnSound(newRotation: Vector3): void {
    if (!this.baseItemType.getPhysicalAreaConfig().fulfilledMovable()
      || this.rotation3D === null || this.lastRotationUpdateTime === null) {
      return;
    }
    const now = Date.now();
    let delta = Math.abs(newRotation.y - this.rotation3D.y) % (2 * Math.PI);
    delta = Math.min(delta, 2 * Math.PI - delta);
    const seconds = Math.max(now - this.lastRotationUpdateTime, 50) / 1000;
    if (delta / seconds < DRIVE_MIN_TURN_RATE) {
      return;
    }
    // Turning while driving (a curve) keeps the driving pitch, or it would jump every tick.
    this.keepEngineRunning(now, this.driveSoundActive ? this.drivePitch : TURN_ENGINE_PITCH);
  }

  private keepEngineRunning(now: number, speedPitch: number): void {
    this.drivePitch = speedPitch;
    this.driveSoundUntil = now + DRIVE_HOLD_MS;
    this.driveSoundActive = true;
    const audio = this.rendererService.babylonAudioService;
    const driveAudioId = this.baseItemType.getDriveAudioId();
    if (driveAudioId != null) {
      // A recorded engine was picked for this item type: only the speed bends its pitch, the size
      // pitch would change the sound that was chosen.
      audio.requestLoop(this.soundKey('drive'), 'drive', this.getContainer(), {audioId: driveAudioId},
        DRIVE_SAMPLE_VOLUME, speedPitch);
      return;
    }
    const variant = this.isWaterUnit() ? 'water' : 'ground';
    audio.requestLoop(this.soundKey('drive'), 'drive', this.getContainer(),
      {bufferKey: `drive-${variant}`, render: () => renderDriveLoop(variant)}, DRIVE_LOOP_VOLUME, speedPitch * this.sizePitch());
  }

  /** Turns the wheels and raises dust for the way driven since the last frame. */
  private showDriving(dust: DriveDust, position: Vector3, dx: number, dz: number): void {
    if (dx === 0 && dz === 0) {
      return;
    }
    const yaw = this.getContainer().rotation.y;
    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);
    const distance = dx * forwardX + dz * forwardZ;
    this.getRenderObject().rollWheels(distance);
    this.trackTrail?.update(this.getRenderObject().getRearWheelContacts());

    if (!this.isDustDue(dust, Math.abs(distance))) {
      return;
    }
    const back = this.baseItemType.getPhysicalAreaConfig().getRadius() * 0.9 * Math.sign(distance);
    const side = (Math.random() - 0.5) * 0.8;
    dust.puff(position.x - forwardX * back + forwardZ * side, position.y + 0.2, position.z - forwardZ * back - forwardX * side);
  }

  /** Turning on the spot raises dust too, all around: the wheels scrape wherever they stand. */
  private showTurning(dust: DriveDust, yawDelta: number): void {
    const radius = this.baseItemType.getPhysicalAreaConfig().getRadius();
    if (yawDelta === 0) {
      return;
    }
    this.trackTrail?.update(this.getRenderObject().getRearWheelContacts());
    if (!this.isDustDue(dust, Math.abs(yawDelta) * radius)) {
      return;
    }
    const position = this.getContainer().position;
    const angle = Math.random() * 2 * Math.PI;
    dust.puff(position.x + Math.sin(angle) * radius * 0.8, position.y + 0.2, position.z + Math.cos(angle) * radius * 0.8);
  }

  /** Counts the metres the wheels went over the ground; true when the next puff is due. */
  private isDustDue(dust: DriveDust, metres: number): boolean {
    this.dustDistance += metres;
    if (this.dustDistance < (dust.isCrowded() ? 3 * DUST_SPACING_M : DUST_SPACING_M)) {
      return false;
    }
    this.dustDistance = 0;
    return true;
  }

  interpolate(date: number): void {
    let driving = false;
    if (this.driveSoundActive && date > this.driveSoundUntil) {
      this.driveSoundActive = false;
      this.rendererService.babylonAudioService.releaseLoop(this.soundKey('drive'));
    }
    if (this.lastPositionUpdateTime !== null && this.position3D && this.oldPosition3D) {
      let t = (date - this.lastPositionUpdateTime) / this.positionGlideMillis;
      if (t > 1) {
        t = 1;
      }
      // Driving: the last tick moved it. Frames at the target are only held here: a unit that has
      // stopped gets no further position at all, and its frames are not waiting. They count as
      // waiting once the next position shows it drove on (onPosition3D).
      if (Vector3.DistanceSquared(this.oldPosition3D, this.position3D) > BabylonBaseItemImpl.DRIVING_STEP_SQ) {
        if (t >= 1) {
          this.heldWaitFrames++;
        } else {
          BabylonBaseItemImpl.tickPacer.recordUnitFrame(false);
        }
      }
      const before = this.getContainer().position;
      this.glidePosition3D = Vector3.Lerp(this.oldPosition3D, this.position3D, t);
      const position = this.glidePosition3D.add(this.snapSmoother.offsetAt(date));
      this.getContainer().position = position;
      if (this.driveDust) {
        const dx = position.x - before.x;
        const dz = position.z - before.z;
        driving = dx * dx + dz * dz > 1e-6;
        if (!this.unloading) {
          this.showDriving(this.driveDust, position, dx, dz);
        }
      }
    }

    if (this.lastRotationUpdateTime !== null && this.rotation3D !== null && this.oldRotation3D !== null) {
      let t = (date - this.lastRotationUpdateTime) / this.rotationGlideMillis;
      if (t > 1) {
        t = 1;
      }
      const yawBefore = this.getContainer().rotation.y;
      this.getContainer().rotation = new Vector3(
        BabylonBaseItemImpl.interpolateAngleRadians(this.oldRotation3D.x, this.rotation3D.x, t),
        BabylonBaseItemImpl.interpolateAngleRadians(this.oldRotation3D.y, this.rotation3D.y, t),
        BabylonBaseItemImpl.interpolateAngleRadians(this.oldRotation3D.z, this.rotation3D.z, t)
      );
      if (this.driveDust && !driving && !this.unloading) {
        // The short way round: the yaw jumps by a full turn at +-180 degrees
        const yawDelta = this.getContainer().rotation.y - yawBefore;
        this.showTurning(this.driveDust, Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta)));
      }
    }

    // Wave-bobbing: applied AFTER position/rotation interpolation so the
    // sinusoidal offsets ride on top of the underlying lerp, and BEFORE
    // wakeRenderer so the wake spawn point follows the bobbing hull.
    if (this.wakeRenderer && this.position3D !== null) {
      const c = this.getContainer();
      const tSec = date / 1000;
      const phase = this.getId() * 0.6;
      const TWO_PI = 2 * Math.PI;
      c.position.y += Math.sin(tSec * TWO_PI / SHIP_BOB_PERIOD_Y_S + phase) * SHIP_BOB_AMP_Y_M;
      c.rotation.x += Math.sin(tSec * TWO_PI / SHIP_BOB_PERIOD_PITCH_S + phase * 1.3) * SHIP_BOB_AMP_PITCH;
      c.rotation.z += Math.sin(tSec * TWO_PI / SHIP_BOB_PERIOD_ROLL_S + phase * 0.7) * SHIP_BOB_AMP_ROLL;
      this.wakeRenderer.update(date, c.position, c.rotation.y);
    }
  }


  private static getTrailSmokeTexture(scene: Scene): DynamicTexture {
    if (BabylonBaseItemImpl.trailSmokeTextureCache) return BabylonBaseItemImpl.trailSmokeTextureCache;
    const size = 256;
    const tex = new DynamicTexture("ProjectileTrailSmokeTex", {width: size, height: size}, scene, false);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

    // Soft round puff billboarded toward camera — organic cloud shape of overlapping blobs.
    const cx = size / 2;
    const cy = size / 2;
    const blobs = [
      {x: cx, y: cy, r: 110},
      {x: cx - 30, y: cy - 20, r: 70},
      {x: cx + 35, y: cy + 15, r: 65},
      {x: cx + 10, y: cy - 35, r: 55},
      {x: cx - 25, y: cy + 30, r: 50},
      {x: cx + 30, y: cy - 25, r: 45},
      {x: cx - 15, y: cy - 10, r: 80},
    ];
    for (const blob of blobs) {
      const grad = ctx.createRadialGradient(blob.x, blob.y, 0, blob.x, blob.y, blob.r);
      grad.addColorStop(0.0, "rgba(235, 235, 230, 0.95)");
      grad.addColorStop(0.4, "rgba(220, 220, 215, 0.6)");
      grad.addColorStop(0.8, "rgba(190, 190, 185, 0.2)");
      grad.addColorStop(1.0, "rgba(160, 160, 155, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }

    tex.update();
    // Prevent the shared cache from being disposed together with any ParticleSystem that uses it
    // (disposeOnStop = true on the trail would otherwise wipe the texture after the first projectile).
    tex.dispose = () => {
    };
    BabylonBaseItemImpl.trailSmokeTextureCache = tex;
    return tex;
  }

  private createProjectile(start: Vector3, targetImpactMesh: Nullable<AbstractMesh>, targetPosition: Nullable<Vector3>): void {
    if (!this.baseItemType.getWeaponType()!.getProjectileSpeed()) {
      return;
    }
    const projectileSpeed = GwtHelper.gwtIssueNumber(this.baseItemType.getWeaponType()!.getProjectileSpeed());
    if (projectileSpeed <= 0.0) {
      return;
    }

    const scene = this.rendererService.getScene();

    const meshProjectile = MeshBuilder.CreateSphere("Projectile", {
      diameter: 0.2,
      segments: 1
    }, scene);
    meshProjectile.material = this.rendererService.projectileMaterial;
    meshProjectile.position = start.clone();
    meshProjectile.computeWorldMatrix(true);

    // Rocket exhaust trail: billboarded smoke puffs emitted from the projectile.
    const destination = targetImpactMesh ? targetImpactMesh.getAbsolutePosition() : targetPosition!;

    const smokeTrail = new ParticleSystem("ProjectileSmokeTrail", 400, scene);
    smokeTrail.particleTexture = BabylonBaseItemImpl.getTrailSmokeTexture(scene);
    smokeTrail.emitter = meshProjectile;
    smokeTrail.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    smokeTrail.minEmitBox = new Vector3(-0.05, -0.05, -0.05);
    smokeTrail.maxEmitBox = new Vector3(0.05, 0.05, 0.05);
    smokeTrail.direction1 = new Vector3(-0.2, -0.2, -0.2);
    smokeTrail.direction2 = new Vector3(0.2, 0.2, 0.2);
    smokeTrail.minLifeTime = 0.1;
    smokeTrail.maxLifeTime = 0.2;
    smokeTrail.emitRate = 300;
    smokeTrail.minSize = 0.25;
    smokeTrail.maxSize = 0.4;
    smokeTrail.minEmitPower = 0.05;
    smokeTrail.maxEmitPower = 0.2;
    // Almost-white hot core → fiery orange → warm transition → grey smoke → fade.
    smokeTrail.addColorGradient(0.00, new Color4(1.00, 0.97, 0.90, 0.95));
    smokeTrail.addColorGradient(0.08, new Color4(1.00, 0.75, 0.35, 0.92));
    smokeTrail.addColorGradient(0.20, new Color4(1.00, 0.55, 0.15, 0.88));
    smokeTrail.addColorGradient(0.40, new Color4(0.90, 0.75, 0.60, 0.75));
    smokeTrail.addColorGradient(0.65, new Color4(0.78, 0.76, 0.73, 0.55));
    smokeTrail.addColorGradient(0.85, new Color4(0.68, 0.68, 0.68, 0.30));
    smokeTrail.addColorGradient(1.00, new Color4(0.40, 0.40, 0.40, 0.00));
    smokeTrail.addSizeGradient(0.00, 0.3);
    smokeTrail.addSizeGradient(0.40, 0.65);
    smokeTrail.addSizeGradient(1.00, 1.0);
    smokeTrail.gravity = new Vector3(0, 0.2, 0);
    smokeTrail.disposeOnStop = true;
    smokeTrail.start();

    const frameRate = 1;
    const xSlide = new Animation("Projectile",
      "position",
      frameRate,
      Animation.ANIMATIONTYPE_VECTOR3,
      Animation.ANIMATIONLOOPMODE_CONSTANT);

    const keyFrames = [];

    keyFrames.push({
      frame: 0,
      value: start
    });

    keyFrames.push({
      frame: 1,
      value: destination
    });

    xSlide.setKeys(keyFrames);

    meshProjectile.animations.push(xSlide);


    let animatable = scene.beginAnimation(meshProjectile,
      0,
      1,
      false,
      projectileSpeed / start.subtract(destination).length());
    animatable.onAnimationEnd = () => {
      try {
        // Freeze the emitter so already-emitted puffs keep rendering after the projectile is gone.
        smokeTrail.emitter = meshProjectile.getAbsolutePosition().clone();
        smokeTrail.stop();
        scene.removeMesh(meshProjectile);
        meshProjectile.dispose();
        BabylonImpact.detonate(scene, destination);
        const impactAudioConfig = this.baseItemType.getWeaponType()?.getImpactAudioConfig();
        if (impactAudioConfig != null) {
          this.rendererService.babylonAudioService.playAudioAtPositionWithConfig(impactAudioConfig, destination);
        }
      } catch (e) {
        console.warn(`BabylonBaseItemImpl animatable.onAnimationEnd failed ${e}`)
      }
    };
  }

  /**
   * The name label is linked to the model node, and the interpolation reads its transform, so both
   * have to be pointed at the model that just replaced the placeholder. Everything else the base
   * item draws - health bar, beams, buildup effect - resolves the container at use time and needs
   * no fixing up.
   */
  protected override onRenderObjectReplaced(): void {
    // It moved the placeholder; the model is put where the unit stands
    this.unloading?.cancel();
    this.unloading = null;
    if (this.nameBlock) {
      this.nameBlock.linkWithMesh(this.getContainer());
    }
    // Same for the status icon: a building scrolled back into view is set up on the placeholder,
    // and the icon stayed where the disposed placeholder was (2026-12-28)
    if (this.statusIcon) {
      this.statusIcon.linkWithMesh(this.getContainer());
    }
    if (this.emoteBubble) {
      this.emoteBubble.linkWithMesh(this.getContainer());
    }
    if (this.position3D) {
      // Skip the interpolation for this one step: it would otherwise lerp the real model in from
      // wherever the placeholder's untouched transform happened to be, i.e. from the map origin.
      this.getContainer().position = this.position3D.clone();
      this.oldPosition3D = this.position3D.clone();
      this.glidePosition3D = this.position3D.clone();
      this.snapSmoother.reset(this.position3D, Date.now());
    }
    if (this.rotation3D) {
      this.getContainer().rotation = this.rotation3D.clone();
      this.oldRotation3D = this.rotation3D.clone();
    }
  }

  /**
   * The owner's name over the unit - for other players' units only. Over your own it said your own
   * name thirty times; over somebody else's it says that this unit is a person's, and whose. Every
   * human base has a name since the anonymous ones carry their call sign (2026-11-17).
   */
  private setupName(userName: string) {
    if (!userName || GwtHelper.gwtIssueStringEnum(this.diplomacy, Diplomacy) === Diplomacy.OWN) {
      return;
    }
    this.nameBlock = new TextBlock();
    this.nameBlock.text = userName;
    this.nameBlock.color = BabylonRenderServiceAccessImpl.color4Diplomacy(this.diplomacy).toHexString();
    this.nameBlock.fontSize = 18;
    this.nameBlock.outlineWidth = 5;
    this.nameBlock.outlineColor = "black";
    BabylonBaseItemImpl.unitNameTexture(this.rendererService.getScene()).addControl(this.nameBlock);
    this.nameBlock.linkWithMesh(this.getContainer());
    this.nameBlock.linkOffsetY = -62 - this.baseItemType.getPhysicalAreaConfig().getRadius() * 2;
    // Honour the user's "Show unit names" preference live.
    this.nameVisibilitySubscription = this.rendererService.uiSettingsService.unitNamesVisible$
      .subscribe(visible => {
        if (this.nameBlock) {
          this.nameBlock.isVisible = visible;
        }
      });
  }

  private static unitNameTexture(scene: Scene): AdvancedDynamicTexture {
    const existing = BabylonBaseItemImpl.nameTexture;
    if (existing && existing.getScene() === scene) {
      return existing;
    }
    existing?.dispose();
    const texture = AdvancedDynamicTexture.CreateFullscreenUI('Unit names', true, scene);
    texture.disablePicking = true; // Prevent mouse down on terrain cursor change
    BabylonBaseItemImpl.nameTexture = texture;
    return texture;
  }

  static interpolateAngleRadians(startAngle: number, endAngle: number, t: number): number {
    const twoPi = 2 * Math.PI;

    startAngle = startAngle % twoPi;
    endAngle = endAngle % twoPi;

    if (startAngle < 0) {
      startAngle += twoPi
    }
    if (endAngle < 0) {
      endAngle += twoPi
    }

    let delta = endAngle - startAngle;

    if (delta > Math.PI) {
      delta -= twoPi;
    } else if (delta < -Math.PI) {
      delta += twoPi;
    }

    let interpolatedAngle = startAngle + delta * t;

    interpolatedAngle = interpolatedAngle % twoPi;
    if (interpolatedAngle < 0) {
      interpolatedAngle += twoPi;
    }

    return interpolatedAngle;
  }

}
