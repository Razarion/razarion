import './babylon-side-effects';
import {inject, Injectable, NgZone} from "@angular/core";
import {
  BabylonBaseItem,
  BabylonBoxItem,
  BabylonItem,
  BabylonRenderServiceAccess,
  BabylonResourceItem,
  BabylonTerrainTile,
  BaseItemPlacerPresenter,
  BaseItemType,
  BoxItemType,
  DecimalPosition,
  Diplomacy,
  MarkerConfig,
  PlaceConfig,
  ResourceItemType,
  TerrainTile,
  TerrainType,
} from "src/app/gwtangular/GwtAngularFacade";
import {BabylonTerrainTileImpl} from "./babylon-terrain-tile.impl";
import {GwtAngularService} from "src/app/gwtangular/GwtAngularService";
import {BabylonModelService} from "./babylon-model.service";
import {BabylonWaterRenderService} from "./babylon-water-render.service";
import {VertexBuffer} from "@babylonjs/core/Buffers/buffer";
import {FreeCamera} from "@babylonjs/core/Cameras/freeCamera";
import {Ray} from "@babylonjs/core/Culling/ray.core";
import {Effect} from "@babylonjs/core/Materials/effect";
import {CubeTexture} from "@babylonjs/core/Materials/Textures/cubeTexture";
import {Engine} from "@babylonjs/core/Engines/engine";
import {EngineInstrumentation} from "@babylonjs/core/Instrumentation/engineInstrumentation";
import {SceneInstrumentation} from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import {DirectionalLight} from "@babylonjs/core/Lights/directionalLight";
import {HemisphericLight} from "@babylonjs/core/Lights/hemisphericLight";
import {GroundPaths} from "./ground-paths";
import {MarkerPoint2D, subdivideTriangle} from "./marker-subdivision";
import {GroundZone} from "./ground-zone";
import {prewarmPebbles} from "./bot-ground-gravel-material";
import {ShadowGenerator} from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import {InputBlock} from "@babylonjs/core/Materials/Node/Blocks/Input/inputBlock";
import {NodeMaterial} from "@babylonjs/core/Materials/Node/nodeMaterial";
import {InternalTexture} from "@babylonjs/core/Materials/Textures/internalTexture";
import {Color3} from "@babylonjs/core/Maths/math.color";
import {ImageProcessingPostProcess} from "@babylonjs/core/PostProcesses/imageProcessingPostProcess";
import {ImageProcessingConfiguration} from "@babylonjs/core/Materials/imageProcessingConfiguration";
import {ColorCurves} from "@babylonjs/core/Materials/colorCurves";
// The post process looks its shaders up in the ShaderStore and, finding nothing there, would fetch them
// by URL - which the dev server and the CDN answer with index.html. Registering them up front avoids that.
import "@babylonjs/core/Shaders/imageProcessing.fragment";
import "@babylonjs/core/Shaders/postprocess.vertex";
// Same for the decoder of the .env environment texture: without it the image-based lighting never
// loaded, and the models were lit by the sun alone.
import "@babylonjs/core/Shaders/rgbdDecode.fragment";
// And for the sun's shadow map and the GUI layers. Babylon imports these itself when first needed, but
// that dynamic import broke in a dev-server tab whose prebundled dependencies had been rebuilt (new
// Babylon imports elsewhere): the shaders came back as index.html, the shadow map shader did not
// compile and no shadow was drawn anywhere.
import "@babylonjs/core/Shaders/shadowMap.vertex";
import "@babylonjs/core/Shaders/shadowMap.fragment";
import "@babylonjs/core/Shaders/depthBoxBlur.fragment";
import "@babylonjs/core/Shaders/layer.vertex";
import "@babylonjs/core/Shaders/layer.fragment";
import {Matrix, Vector2, Vector3} from "@babylonjs/core/Maths/math.vector";
import {BuildProgressBubble} from "./build-progress-bubble";
import {AbstractMesh} from "@babylonjs/core/Meshes/abstractMesh";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {VertexData} from "@babylonjs/core/Meshes/mesh.vertexData";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder";
import {PolygonMeshBuilder} from "@babylonjs/core/Meshes/polygonMesh";
import {TransformNode} from "@babylonjs/core/Meshes/transformNode";
import {Node} from "@babylonjs/core/node";
import {ParticleSystemSet} from "@babylonjs/core/Particles/particleSystemSet";
import {BabylonSpawnEffect} from "./babylon-spawn-effect";
import {Scene} from "@babylonjs/core/scene";
import {Nullable} from "@babylonjs/core/types";
import {SimpleMaterial} from "@babylonjs/materials/simple/simpleMaterial";
import {GwtHelper} from "../../gwtangular/GwtHelper";
import {PickingInfo} from "@babylonjs/core/Collisions/pickingInfo";
import {BabylonBaseItemImpl} from "./babylon-base-item.impl";
import {TickPacer} from "./tick-pacer";
import {GwtInstance} from "../../gwtangular/GwtInstance";
import {TickApplyProbe} from "./tick-apply-probe";
import {installFastDeepCopier} from "./fast-deep-copier";
import {BabylonLightning} from "./babylon-lightning";
import {BabylonImpact} from "./babylon-impact";
import {BabylonWreckage} from "./babylon-wreckage";
import {BabylonPerfOverlay} from "./babylon-perf-overlay";
import {RenderTelemetry, RenderTelemetrySceneStats} from "./render-telemetry";
import {AdaptiveResolution} from "./adaptive-resolution";
import {ParkedMeshFilter} from "./parked-mesh-filter";
import {OutOfViewJump, TIP_OVERLAY_ATTRIBUTE} from './out-of-view-jump';
import {GroundDirectionTrail, layoutTrail, TrailLayout} from './ground-direction-trail';
import {whenStartModelsReady} from './boot-gate';
import {ShadowQuality} from "./shadow-quality";
import {TextureMemory} from "./texture-memory";
import {BabylonResourceItemImpl} from "./babylon-resource-item.impl";
import {BabylonDepletedResource} from "./babylon-depleted-resource";
import {DepletedResources} from "./depleted-resources";
import {SelectionFrame} from "./selection-frame";
import {TouchCameraControl} from "./touch-camera-control";
import {TouchSelectionModeService} from "./touch-selection-mode.service";
import {BabylonBoxItemImpl} from "./babylon-box-item.impl";
import {BabylonItemImpl} from "./babylon-item.impl";
import {ActionService} from "../action.service";
import {SelectionService as TsSelectionService} from "../selection.service";
import {FirstInteractionTrackerService, InteractionKind} from "../tracking/first-interaction-tracker.service";
import {PagePointerProbe} from "../tracking/page-pointer-probe";
import {reportClientBuild} from "../tracking/client-build-stamp";
import {BaseItemPlacerPresenterEvent, BaseItemPlacerPresenterImpl} from "./base-item-placer-presenter.impl";
import {UiConfigCollectionService} from "../ui-config-collection.service";
import {UiSettingsService} from "../ui-settings.service";
import {BabylonAudioService} from "./babylon-audio.service";
import {TerrainObjectPosition} from "../../generated/razarion-share";
import earcut from 'earcut';
import {ViewField, ViewFieldListener} from './view-field';
import {isTouchDevice, LONGEST_PROMPT_TEXT, promptAssemblyWidthPx, promptFitsAt} from './prompt-geometry';
import {CombatTracker} from './combat-tracker';
import {DriveDust} from './drive-dust';
import {PlaceConfigComponent} from '../../editor/common/place-config/place-config.component';
import {buildQuestPlaceVisualizationMaterial} from './quest-place-visualization-material';
import {CommandTargetKind, CommandTargetMarker} from './command-target-marker';
import {StartupPayloadProbe} from '../tracking/startup-payload';
import {GroundClumps} from './ground-clumps';


export interface RazarionMetadata {
  type: RazarionMetadataType;
  id: number | undefined;
  configId: number | undefined;
  editorHintTerrainObjectPosition: TerrainObjectPosition | undefined;
  botGroundNorm: Vector3 | undefined;
}

export enum RazarionMetadataType {
  GROUND,
  TERRAIN_OBJECT,
  BOT_GROUND
}

/** A drag asked for by the input handlers, collected until the next frame renders it. */
interface PendingPan {
  fromNdcX: number;
  fromNdcY: number;
  toNdcX: number;
  toNdcY: number;
}

/** The screen point a pending zoom has to keep still. */
interface PendingZoomAnchor {
  ndcX: number;
  ndcY: number;
}

@Injectable({
  providedIn: 'root'
})
export class BabylonRenderServiceAccessImpl implements BabylonRenderServiceAccess {
  private lastSpawn: { at: number, x: number, y: number } | null = null;
  /** How long the own deploy's beam waits for the server's spawn to claim it. */
  private static readonly DEPLOY_BEAM_WAIT_MS = 6000;
  private deployBeam: { at: number, x: number, y: number } | null = null;
  /** See setupViewFieldDirection. 3 degrees: from 20 m up, the view field reaches about 380 m. */
  private static readonly VIEW_FIELD_MIN_DOWN_ANGLE = 3 * Math.PI / 180;
  /** How often a view field ray is cut with the ground height found at the previous cut. */
  private static readonly VIEW_FIELD_HEIGHT_STEPS = 4;
  /** As far as the pick ray it replaces reached. */
  private static readonly VIEW_FIELD_MAX_RAY = 1000;
  /** See getHudBottomPixels. Long enough to survive one tip evaluation, short enough to follow a
   *  panel that opens - the tips re-evaluate twice a second anyway. */
  private static readonly HUD_MEASURE_TTL_MILLIS = 400;
  /** The elements that cover the bottom of the canvas - the rail on a desktop, the panel on a
   *  phone, where the rail itself is display:contents and has no box. */
  private static readonly HUD_BOTTOM_SELECTORS = ['.hud-bottom', '.panel-item'];
  /** See isCoveredByHtml: about half a unit on a phone at the start zoom. */
  private static readonly COVER_PROBE_CSS_PX = 16;
  private static readonly GO_CURSOR = 'url("cursors/go.png") 15 15, auto';
  private static readonly GO_NO_CURSOR = 'url("cursors/go-no.png") 15 15, auto';
  // The same images the items' own ActionManager.hoverCursor uses, so hovering the mesh and
  // hovering the ground it stands on look identical - which they now also behave identically on.
  private static readonly COLLECT_CURSOR = 'url("cursors/collect.png") 15 15, auto';
  private static readonly PICK_CURSOR = 'url("cursors/pick.png") 15 15, auto';
  private static readonly FINALIZE_BUILD_CURSOR = 'url("cursors/finalize-build.png") 15 15, auto';
  private static readonly LOAD_CURSOR = 'url("cursors/load.png") 15 15, auto';
  private static readonly ATTACK_CURSOR = 'url("cursors/attack.png") 15 15, auto';
  /** Upper bound for the ground pick behind the no-go cursor: ~16 evaluations per second. */
  private static readonly TERRAIN_CURSOR_THROTTLE_MS = 60;

  private scene!: Scene;
  private engine!: Engine;
  public shadowGenerator!: ShadowGenerator;
  /** Edge length the shadow map was built with, reported by the telemetry. See ShadowQuality. */
  private shadowMapSize = ShadowQuality.MAX_SIZE;
  public directionalLight!: DirectionalLight
  private camera!: FreeCamera;
  /** Director mode (filming the live world): when active, the render loop hands
   *  full camera control to {@link directorCameraTick} and skips RTS scroll +
   *  auto-height so user input and the height follower don't fight the flight
   *  path. Set by DirectorService once a plan is loaded. */
  public directorActive = false;
  public directorCameraTick: ((deltaMs: number) => void) | null = null;
  private keyPressed: Map<string, number> = new Map();
  private canvas!: HTMLCanvasElement;
  public baseItemContainer!: TransformNode;
  public resourceItemContainer!: TransformNode;
  public boxItemContainer!: TransformNode;
  public projectileMaterial!: SimpleMaterial;
  private selectionFrame!: SelectionFrame;
  /**
   * Touch camera gestures. Public because everything else that reacts to pointers has to know when
   * the fingers currently down belong to the camera - see {@link TouchCameraControl#isGesturing}.
   */
  public touchCameraControl!: TouchCameraControl;
  private viewFieldListeners: ViewFieldListener[] = [];
  private viewField?: ViewField;
  private directionTrail?: GroundDirectionTrail;
  private outOfViewPlane?: Mesh;
  private placeMarkerMesh?: Mesh;
  private placeMarkerMaterial?: NodeMaterial;
  /** Live acknowledgement pulses on attack/harvest targets. They remove themselves when done. */
  private commandTargetMarkers: CommandTargetMarker[] = [];
  baseItemPlacerActive = false;
  /**
   * Where the start placer opened, while it is open: the place the base belongs. Set by the placer
   * presenter. The minimap does not jump while it is set, see RadarComponent.onMapClicke.
   */
  startPlacerHome: { x: number, y: number } | null = null;
  /** Told when the start base has been placed, see StartBuilderSelectService. */
  startBasePlacedListener: (() => void) | null = null;
  // ----- Terrain no-go cursor state (see updateTerrainCursor) -----
  private moveCursorActive = false;
  /** Whether the current selection can harvest at all - no harvester, no collect cursor. */
  private harvesterSelected = false;
  private terrainCursor: string | null = null;
  private lastTerrainCursorCheck = 0;
  private readonly ordinalTilesRequested = new Set<string>();
  private readonly ordinalTilesReady = new Set<string>();
  private editorTerrainTileContainer: BabylonTerrainTileImpl[] = [];
  private editorTerrainTileCreationCallback: ((babylonTerrainTile: BabylonTerrainTileImpl) => undefined) | undefined;
  // Editor water toggle: applied to every existing tile and remembered so tiles streamed in later
  // (createTerrainTile) inherit the current state.
  private waterVisible: boolean = true;
  private interpolationListeners: BabylonBaseItemImpl[] = [];
  /** How far beside an item a finger may land and still mean it: about 7 mm on a phone. */
  private static readonly TOUCH_SLOP_CSS_PX = 28;
  /**
   * Wider for enemies: a tap near one is almost always meant for it, and the ones a beginner has to
   * hit are small - the island Tesla is 2 m across. Phone test 2026-11-19: taps meant for it landed
   * 17-43 px from its axis, most at 30-31, just outside the 28 above.
   */
  private static readonly TOUCH_SLOP_ENEMY_CSS_PX = 40;
  /**
   * The same for the mouse, enemies and boxes only: a click between the bars of a Tesla or a hair beside
   * it hit the ground and sent a move instead of the attack, and units sent to a box - 2 m across -
   * stopped in front of it (playtest 2026-12-29). Narrower than for a finger; the cursor shows how far
   * it reaches.
   */
  private static readonly MOUSE_SLOP_CSS_PX = 36;
  /** Items whose foot is farther from the mouse than this are not measured, see findItemNearTap. */
  private static readonly MOUSE_SLOP_REACH_CSS_PX = 250;
  /** How far outside the picture a spawn may be and still be heard, as a share of its size - see startSpawn. */
  private static readonly SPAWN_SOUND_PICTURE_MARGIN = 0.2;
  private readonly outOfViewJump = new OutOfViewJump(() => this.canvas ?? null);
  private babylonBaseItems: BabylonBaseItemImpl[] = [];
  /** Where the shooting is, for a camera that would rather film a battle than a factory. */
  readonly combatTracker = new CombatTracker();
  /** What a slow tick spends its time on - see TickApplyProbe. */
  readonly tickApplyProbe = new TickApplyProbe();
  /** Whether the faster mesh copy is in place, for the telemetry. */
  private fastCopy = false;
  private babylonResourceItems: BabylonResourceItemImpl[] = [];
  private readonly depletedResources = new DepletedResources({
    inView: (x, y) => this.getCurrentViewField().contains(GwtInstance.newDecimalPosition(x, y)),
    nearestResource: (x, y) => {
      const position = this.gwtAngularService.gwtAngularFacade.resourceUiService?.getNearestResourcePosition(x, y);
      return position ? {x: position.getX(), y: position.getY()} : null;
    },
    createView: (x, y, radius) => BabylonDepletedResource.create(this.scene, x, y, radius, this)
  });
  // Boxes are looked up by footprint for the same reason resources are: a click on the ground a box
  // stands on has to become a pick, not a move onto a spot the box occupies.
  private babylonBoxItems: BabylonBoxItemImpl[] = [];
  // Notified when a resource leaves the scene (harvested empty or streamed out). The harvest tip
  // holds on to one specific resource and must re-target instead of pointing at a dead mesh.
  private resourceRemovedListeners: ((babylonResourceItem: BabylonResourceItemImpl) => void)[] = [];
  // Notified when a base item enters the scene. Scrolling away disposes an item and scrolling
  // back creates a NEW instance for the same id, so anything holding callbacks on the old one
  // (the quest tips do) has to put them on the new instance.
  private baseItemCreatedListeners: ((babylonBaseItem: BabylonBaseItemImpl) => void)[] = [];
  private baseItemPlacerPresenterImpl!: BaseItemPlacerPresenterImpl;
  private baseItemPlacerCallback: ((event: BaseItemPlacerPresenterEvent) => void) | null = null;
  private pendingSetViewFieldCenter: Vector2 | null = null;
  private overviewMode = false;
  private savedCameraState: { position: Vector3, rotation: Vector3 } | null = null;
  // Mouse-wheel zoom expressed as the camera's vertical distance above the terrain at the CENTRE of
  // the view (not an absolute height). updateCameraHeight() converts it into camera.position.y every
  // frame, so panning over a mountain lifts the camera with the terrain and the zoom level stays
  // measured against whatever the camera is looking at.
  private cameraTerrainDistance = 30;
  private savedCameraTerrainDistance: number | null = null;
  // Camera moves asked for by mouse wheel and touch, applied once per frame - see panByNdc(),
  // setCameraTerrainDistanceAt() and applyCameraGestures().
  private pendingPan: PendingPan | null = null;
  private pendingZoomAnchor: PendingZoomAnchor | null = null;
  // Terrain height under the view centre, as of the last updateCameraHeight(). Null until the first
  // frame has run. Shared with the gesture code so it does not pick the same ray a second time.
  private centerTerrainHeight: number | null = null;
  // See getHudBottomPixels.
  private hudBottomPixels: number | null = null;
  private hudBottomPixelsAt = 0;
  private perfDebugActive = false;
  private sceneInstrumentation: SceneInstrumentation | null = null;
  private engineInstrumentation: EngineInstrumentation | null = null;
  private perfStatsLogIntervalId: ReturnType<typeof setInterval> | null = null;
  private perfOverlay: BabylonPerfOverlay | null = null;
  // The overlay's server-side counterpart: same measurements, but summarised and shipped, because
  // the overlay only ever exists on the machine that is not the one reporting the lag.
  private renderTelemetry: RenderTelemetry | null = null;
  private adaptiveResolution: AdaptiveResolution | null = null;
  // Keeps the parked terrain-tile cache out of Babylon's per-frame walks — the fix for the PROD
  // finding that the frame time follows scene.meshes rather than what is drawn.
  private readonly parkedMeshFilter = new ParkedMeshFilter();
  // Enough buckets to see the shape of scene.meshes without turning the log line into a paragraph.
  private static readonly MESH_CENSUS_BUCKETS = 6;
  private static readonly MESH_CENSUS_NAME_CHARS = 24;
  // raw mesh name -> census bucket, so the normalisation regexes run once per distinct name and
  // not once per mesh. Names mostly repeat per model, but a creator that embeds a unique id in
  // every mesh name would grow this forever, so it is dropped wholesale past a cap rather than
  // becoming a leak of its own in the code that exists to find one.
  private readonly meshCensusKeys = new Map<string, string>();
  private static readonly MESH_CENSUS_KEY_CACHE_MAX = 20_000;
  // Terrain objects (trees/rocks) cost ~1500 draw calls in the shadow pass but are core to
  // the visual feel — kept on by default. F11 toggles them off for perf comparisons.
  private loadedTerrainTiles: Set<BabylonTerrainTileImpl> = new Set();
  /** 3D grass clumps and dry ones on bare ground around the camera, rebuilt as it moves. */
  readonly groundClumps = new GroundClumps(this, () => this.loadedTerrainTiles);
  private terrainShadowsEnabled = true;
  public static readonly SCROLL_SPEED = 0.2;
  public static readonly SCROLL_SPEED_CAMERA_HEIGHT_FACTOR = 0.03;
  /** Sky light for models; the ground excludes itself (it has its own, shaded by the relief). */
  public static readonly SKY_LIGHT_NAME = "SkyLight";
  // Place marker draping: subdivide marker triangles down to this edge length (m)
  // so the mesh follows terrain slopes, clamped to a max recursion depth. Kept
  // small so the flat triangles between sampled vertices don't undershoot the
  // curved terrain on hills/mountains (a coarse mesh sinks below ridges).
  // Lift the draped marker slightly above terrain/water to avoid z-fighting.
  private static readonly MARKER_GROUND_OFFSET = 0.15;

  private readonly zone = inject(NgZone);

  /**
   * For the WASM client (TeaVMClientGameEngineControl.pollTick): it looks for a new tick every frame
   * and schedules that check outside Angular, entering Angular only when a tick has arrived - about
   * ten times a second instead of once per frame.
   */
  private static exposeZoneBridges(zone: NgZone): void {
    const w = window as any;
    w.RAZ_outsideAngular = (fn: () => void) => zone.runOutsideAngular(fn);
    w.RAZ_insideAngular = (fn: () => void) => zone.run(fn);
  }

  constructor(private gwtAngularService: GwtAngularService,
              private babylonModelService: BabylonModelService,
              private uiConfigCollectionService: UiConfigCollectionService,
              private threeJsWaterRenderService: BabylonWaterRenderService,
              private actionService: ActionService,
              public babylonAudioService: BabylonAudioService,
              private tsSelectionService: TsSelectionService,
              private firstInteractionTrackerService: FirstInteractionTrackerService,
              private startupPayloadProbe: StartupPayloadProbe,
              public uiSettingsService: UiSettingsService,
              public touchSelectionMode: TouchSelectionModeService) {
    this.babylonModelService.renderer = this;
    // Dispose the quest area marker immediately when the setting is turned off.
    this.uiSettingsService.questVisualizationVisible$.subscribe(visible => {
      if (!visible) {
        this.showPlaceMarker(null, null);
      }
    });
    // Same for the out-of-view direction arrow (a "tip").
    this.uiSettingsService.tipsVisible$.subscribe(visible => {
      if (!visible && this.scene) {
        this.showOutOfViewMarker(null, 0);
      }
    });
  }

  public static color4Diplomacy(diplomacy: Diplomacy): Color3 {
    diplomacy = GwtHelper.gwtIssueStringEnum(diplomacy, Diplomacy);
    switch (diplomacy) {
      case Diplomacy.OWN:
        return Color3.Green()
      case Diplomacy.ENEMY:
        return Color3.Red()
      case Diplomacy.FRIEND:
        return Color3.Yellow()
      case Diplomacy.RESOURCE:
        return Color3.Blue()
      case Diplomacy.BOX:
        return Color3.Purple()
    }
    return Color3.Gray()
  }

  addViewFieldListener(viewFieldListener: ViewFieldListener): void {
    this.viewFieldListeners.push(viewFieldListener);
  }

  removeViewFieldListener(viewFieldListener: ViewFieldListener): void {
    this.viewFieldListeners = this.viewFieldListeners.filter(listener => listener !== viewFieldListener);
  }

  getCurrentViewField(): ViewField {
    if (!this.viewField) {
      this.viewField = this.setupViewField();
    }
    return this.viewField;
  }

  /**
   * Whether a tip prompt anchored at this ground point would actually be read.
   *
   * Being inside the view field is not the same as being seen, and the quest tips used to treat it
   * as the same thing: the view field is built from the NDC corners ±1, so it covers the strip
   * behind the bottom HUD and the very top edge of the picture. A target there got a prompt the
   * player had no way of finding, and the guide went on waiting for a click on it. On PROD that is
   * the second half of the loss on quest 365 - of the stalls where the target was believed to be
   * on screen, 55 % never resolved (22.09.2026, 14 days).
   *
   * Three conditions: the point is in the picture, it is not under the bottom HUD, and the label
   * fits on one side of it or the other - above by preference, below when the anchor sits too high.
   *
   * The ground height is taken as the one under the view centre rather than picked per point: a
   * ray pick each time would cost more than this answer is worth, and the bands are wide.
   */
  isPromptReadable(x: number, y: number, text: string = LONGEST_PROMPT_TEXT): boolean {
    const engine = this.scene.getEngine();
    const projected = this.projectGroundToScreen(x, y);
    // The wording the guide is about to use, because the width of the bubble is most of what
    // decides whether it fits beside an item near an edge. Asking with the longest of the four
    // texts refused prompts the short ones would have fitted, and the player got the direction
    // arrow at a target in plain sight.
    const assembly = promptAssemblyWidthPx(text, !isTouchDevice());
    const hud = this.getHudBottomPixels();
    const covered = projected !== null && this.isCoveredByHtml(projected.x, projected.y);
    const fit = projected === null || covered ? null
      : promptFitsAt(projected.x, projected.y, engine.getRenderWidth(), engine.getRenderHeight(),
        hud, assembly);
    // Turned on with RAZ_promptProbe = 1 in the console. Whether a prompt may go somewhere is a
    // decision with no visible middle ground - either the label is there or the player gets a
    // direction arrow - and every number behind it (the projection, the HUD, the scaling) is
    // invisible from the outside. Guessing at it once was enough.
    if ((window as any).RAZ_promptProbe) {
      console.log('[PromptProbe] ' + JSON.stringify({
        ground: [Math.round(x), Math.round(y)],
        screen: projected ? [Math.round(projected.x), Math.round(projected.y)] : null,
        picture: [engine.getRenderWidth(), engine.getRenderHeight()],
        terrainHeight: this.centerTerrainHeight,
        hud, assembly: Math.round(assembly), covered, fit
      }));
    }
    return fit !== null && fit.readable;
  }

  /**
   * Whether a tap at this point of the picture, or close beside it, would land on the page instead
   * of the canvas - the unit strip on the left edge of a phone, the minimap, the status line, an
   * open panel. The bottom HUD has its own band (getHudBottomPixels); these are not bands.
   * <p>
   * A unit under the strip got a "Tap to select" whose arrow ended on a strip button, and the
   * player who followed it pressed the button instead of the unit (phone, 2026-10-16). Hit-tested
   * rather than listed by selector, because what covers the canvas is exactly what takes the tap.
   *
   * @param x render pixels, as projected
   * @param y render pixels, as projected
   */
  private isCoveredByHtml(x: number, y: number): boolean {
    try {
      const engine = this.scene.getEngine();
      const canvas = engine.getRenderingCanvas();
      if (!canvas) {
        return false;
      }
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return false;
      }
      const cssX = rect.left + x * rect.width / engine.getRenderWidth();
      const cssY = rect.top + y * rect.height / engine.getRenderHeight();
      const reach = BabylonRenderServiceAccessImpl.COVER_PROBE_CSS_PX;
      // The anchor is the unit's centre; a unit half under a button invites the same wrong tap.
      for (const [dx, dy] of [[0, 0], [-reach, 0], [reach, 0], [0, -reach], [0, reach]]) {
        // Through the tips' own hints: the "go there" button sits in the middle of the picture,
        // exactly where its jump puts the target, and counted as cover it kept the arrow up forever.
        const hit = document.elementsFromPoint(cssX + dx, cssY + dy)
          .find(element => !element.closest('[' + TIP_OVERLAY_ATTRIBUTE + ']'));
        if (hit && hit !== canvas) {
          return true;
        }
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  /**
   * Where a ground point lands in the picture, in render pixels, or null when it is behind the
   * camera or outside the canvas.
   */
  projectGroundToScreen(x: number, y: number): { x: number, y: number } | null {
    const engine = this.scene.getEngine();
    const width = engine.getRenderWidth();
    const height = engine.getRenderHeight();
    const camera = this.scene.activeCamera;
    if (!camera || width <= 0 || height <= 0) {
      return null;
    }
    const projected = Vector3.Project(
      new Vector3(x, this.centerTerrainHeight ?? 0, y),
      Matrix.Identity(),
      this.scene.getTransformMatrix(),
      camera.viewport.toGlobal(width, height));
    if (projected.z <= 0 || projected.z >= 1
      || projected.x < 0 || projected.x > width || projected.y < 0 || projected.y > height) {
      return null;
    }
    return {x: projected.x, y: projected.y};
  }

  /**
   * The strip along the bottom of the canvas that the HUD covers, in render pixels.
   *
   * Measured rather than configured: the bottom rail is one row on a desktop and an overlay panel
   * on a phone - where `.hud-bottom` is `display: contents` and has no box at all - and it opens
   * and closes while the game runs. Cached briefly because it is asked once per item per tip
   * evaluation.
   */
  getHudBottomPixels(): number {
    const now = Date.now();
    if (this.hudBottomPixels !== null && now - this.hudBottomPixelsAt < BabylonRenderServiceAccessImpl.HUD_MEASURE_TTL_MILLIS) {
      return this.hudBottomPixels;
    }
    this.hudBottomPixelsAt = now;
    this.hudBottomPixels = this.measureHudBottom();
    return this.hudBottomPixels;
  }

  private measureHudBottom(): number {
    try {
      const canvas = this.scene.getEngine().getRenderingCanvas();
      if (!canvas) {
        return 0;
      }
      const canvasRect = canvas.getBoundingClientRect();
      if (canvasRect.height <= 0) {
        return 0;
      }
      const toRenderPixels = this.scene.getEngine().getRenderHeight() / canvasRect.height;
      let covered = 0;
      for (const selector of BabylonRenderServiceAccessImpl.HUD_BOTTOM_SELECTORS) {
        for (const element of Array.from(document.querySelectorAll(selector))) {
          const rect = element.getBoundingClientRect();
          // display:contents and hidden panels have no box; an element that does not reach the
          // bottom of the canvas is not covering the ground near the player.
          if (rect.height <= 0 || rect.bottom < canvasRect.bottom - rect.height) {
            continue;
          }
          // A closed item panel is only made invisible and keeps its box - on a phone the lower
          // quarter of the picture. Counted, it put everything in that quarter
          // "under the HUD" and the tips sent the player off with an arrow to a resource field
          // or a factory in plain sight (phone, 2026-10-18).
          const style = getComputedStyle(element);
          if (style.visibility === 'hidden' || style.display === 'none') {
            continue;
          }
          covered = Math.max(covered, (canvasRect.bottom - rect.top) * toRenderPixels);
        }
      }
      return Math.min(covered, this.scene.getEngine().getRenderHeight());
    } catch (error) {
      // Nothing here may break the render loop; without a measurement the old behaviour applies.
      return 0;
    }
  }

  runRenderer(): void {
    this.internalSetup();
  }

  internalSetup() {
    // Before any unit is built: every unit is a clone of its model's meshes - see fast-deep-copier.
    this.fastCopy = installFastDeepCopier();
    // Perf overlay (F8) is on by default: create it eagerly here (runs once, just before the
    // render loop starts) so it records from the first frame. F8 only toggles it off/on now.
    if (!this.perfOverlay) {
      this.perfOverlay = new BabylonPerfOverlay();
    }
    if (RenderTelemetry.ENABLED && !this.renderTelemetry) {
      this.renderTelemetry = new RenderTelemetry(() => this.collectSceneStats());
    }
    if (!this.adaptiveResolution) {
      this.adaptiveResolution = new AdaptiveResolution(this.engine.getHardwareScalingLevel());
    }

    // ----- Keyboard -----
    const self = this;
    // Console fallback in case F9 is intercepted by the browser/IDE.
    (window as any).togglePerfDebug = () => self.togglePerfDebug();
    (window as any).togglePerfOverlay = () => self.togglePerfOverlay();
    // Sets the hardware scaling by hand and switches the automatic one off for this session, to
    // compare the frame rate at two levels under the same load.
    (window as any).razScaling = (level: number) => {
      if (!(level >= 0.5 && level <= 4)) {
        console.warn("razScaling(level): level between 0.5 and 4, e.g. 1 or 1.5");
        return;
      }
      self.adaptiveResolution?.stop();
      self.engine.setHardwareScalingLevel(level);
      console.warn(`[AdaptiveResolution] scaling=${level} manual`);
    };
    // The scene, for measuring what a part of it costs on a device (remote debugging)
    (window as any).razScene = () => self.scene;
    // The normal a unit stands on, the way it is found now and the old way by a ray through the
    // ground mesh, to check the two agree on a device (remote debugging)
    (window as any).razTerrainNormal = (x: number, z: number) => {
      const t0 = performance.now();
      const now = self.terrainNormalAt(x, z);
      const t1 = performance.now();
      const pick = self.setupTerrainPickPointFromPosition(GwtInstance.newDecimalPosition(x, z));
      const t2 = performance.now();
      let old: Vector3 | null = null;
      if (pick?.hit) {
        const metadata = pick.pickedMesh && BabylonRenderServiceAccessImpl.getRazarionMetadata(pick.pickedMesh);
        old = (metadata?.type == RazarionMetadataType.BOT_GROUND ? metadata.botGroundNorm : undefined) ?? pick.getNormal(true);
      }
      return {now: now?.asArray(), old: old?.asArray(), nowMs: t1 - t0, oldMs: t2 - t1};
    };
    // Where the camera looks, for reporting a spot on the map (x, height, z)
    (window as any).razWhere = () => {
      const camera = self.scene.activeCamera as any;
      const t = camera?.target ?? camera?.getTarget?.();
      return t ? {x: Math.round(t.x), y: Math.round(t.y), z: Math.round(t.z)} : null;
    };
    window.addEventListener("keydown", e => {
      if (!self.keyPressed.has(e.key)) {
        self.keyPressed.set(e.key, Date.now());
      }
      if (e.key === "F7") {
        e.preventDefault();
        const enabled = !self.parkedMeshFilter.isEnabled();
        self.parkedMeshFilter.setEnabled(enabled);
        console.log(`[PerfDebug] parked-mesh filter ${enabled ? "ON" : "OFF"} — off = the old behaviour, `
          + `same picture, Babylon walks the cached terrain tiles again. Compare renderP50 in the telemetry line.`);
      }
      if (e.key === "F8") {
        e.preventDefault();
        self.togglePerfOverlay();
      }
      if (e.key === "F9") {
        e.preventDefault();
        console.log("[PerfDebug] F9 pressed");
        self.togglePerfDebug();
      }
      if (e.key === "F10") {
        e.preventDefault();
        const enabled = !self.directionalLight.shadowEnabled;
        self.directionalLight.shadowEnabled = enabled;
        console.log(`[PerfDebug] shadows ${enabled ? "ON" : "OFF"}`);
      }
      if (e.key === "F11") {
        e.preventDefault();
        self.toggleTerrainObjectShadows();
      }
    }, true);
    window.addEventListener("keyup", e => {
      self.keyPressed.delete(e.key);
    }, true);
    window.addEventListener('wheel', e => {
      // The minimap zooms itself under the wheel (RadarComponent.onWheel) since 2026-12-11.
      if ((e.target as Element | null)?.closest?.('.radar-map')) {
        return;
      }
      const delta = e.deltaY * 0.08;
      // Zoom adjusts the DISTANCE to the terrain at the view centre, not an absolute height;
      // updateCameraHeight() turns it into camera.position.y each frame. Scroll down (deltaY > 0)
      // increases the distance (zoom out), matching the previous direction.
      // Anchored on the centre of the screen (0,0), so the map no longer slides away under the
      // cursor while wheeling - see setCameraTerrainDistanceAt().
      self.setCameraTerrainDistanceAt(self.cameraTerrainDistance + delta, 0, 0);
      self.reportFirstInteraction('CAMERA_WHEEL');
    }, true);

    // -----  Camera -----
    //this.camera = new Camera("Main Cam", new Vector3(0, -10, 20), this.scene);
    this.camera = new FreeCamera("Camera", new Vector3(0, 30, -35), this.scene);
    this.camera.maxZ = 800;
    this.camera.setTarget(new Vector3(0, 0, 0));
    this.babylonAudioService.attachListenerTo(this.camera);
    this.babylonAudioService.setRendererService(this);

    // ----- Light -----
    // Sun from the right and a little behind the camera, about 40 degrees high. It stood at 67 degrees
    // before, almost overhead, and lit every slope the same - the land read as flat however it was
    // shaped. Lower and from the side, slopes facing it brighten, the others fall into the sky light
    // (ground-material.ts) and shadows get long enough to show what casts them.
    const lightDirection = new Vector3(-1, -0.85, 0.3);
    this.directionalLight = new DirectionalLight("DirectionalLight", lightDirection, this.scene);
    this.directionalLight.intensity = 0.95;
    this.directionalLight.shadowMinZ = -100;
    this.directionalLight.shadowMaxZ = 200;
    this.directionalLight.autoUpdateExtends = false;
    this.directionalLight.shadowFrustumSize = 150;
    this.directionalLight.diffuse = new Color3(1.0, 0.95, 0.86); // warm sun against the cool sky light
    this.directionalLight.specular = new Color3(1, 1, 1);
    this.directionalLight.shadowEnabled = true;

    // Sky light for units, buildings and plants. With the sun lower they lit only from one side and
    // their shaded half went nearly black. The ground opts out (BabylonTerrainTileImpl): its shader
    // has a sky term of its own, held back in hollows by the relief.
    const skyLight = new HemisphericLight(BabylonRenderServiceAccessImpl.SKY_LIGHT_NAME, new Vector3(0, 1, 0), this.scene);
    skyLight.diffuse = new Color3(0.70, 0.76, 0.86);
    skyLight.groundColor = new Color3(0.38, 0.33, 0.26);
    skyLight.specular = new Color3(0, 0, 0);
    skyLight.intensity = 0.8;

    // Sized for the screen instead of a hardcoded 4096. See ShadowQuality for the three arms that
    // ran against this and all came back null: the size buys no frame time, and neither did
    // shortening the caster list or halving the refresh rate. It stayed for the memory — 4 MB on a
    // phone against 64 MB — which is the one axis still open. Both were reverted to what shipped.
    this.shadowMapSize = ShadowQuality.size(this.engine.getRenderWidth(), this.engine.getRenderHeight());
    // The fifth argument is useRedTextureType, and it is worth four times its length in memory.
    //
    // A shadow map is one number per texel - how far away the nearest caster is - and an
    // exponential shadow map stores exactly that one number. Babylon nevertheless allocates RGBA
    // by default, so three of the four channels held nothing. Counted in the running game on a
    // 2533x1232 screen: 4096x4096 half float RGBA is 128 MB, and a single red channel is 32.
    //
    // That is not a corner of the budget. A census of every loaded texture there came to 787 MB,
    // of which the shadow map was 128 and the whole glb, after yesterday's resize, was about 148.
    // In the field a third of all reported periods run a 4096 map.
    //
    // The third argument asks for 32-bit float. An exponential shadow map stores exp(depthScale *
    // depth) over the whole depth range, and half float ends at exp(11): with the sun at 40 degrees
    // (bde8a8c9a) the ground spans most of that range, and everything farther from the sun than a
    // narrow band overflowed and lost its shadow - the player saw none at all. Twice the memory of
    // the half float red channel, still half of the RGBA it replaced.
    this.shadowGenerator = new ShadowGenerator(this.shadowMapSize, this.directionalLight, true,
      null, true);
    this.shadowGenerator.useExponentialShadowMap = true;
    // darkness is how much sun a shadow lets through. 0.6 was set when the sun was the only light;
    // since the ground, the bot plates and the models got a sky and ambient term on top of the sun
    // (bde8a8c9a), 60 % of the sun plus that term left shadows a barely visible tint; 10 % read too black.
    this.shadowGenerator.darkness = 0.4;
    console.log(`[Razarion] Schattenkarte: ${this.shadowMapSize}x${this.shadowMapSize} `
      + `(Backbuffer ${this.engine.getRenderWidth()}x${this.engine.getRenderHeight()})`);

    // One tone mapping for everything: ground and water are node materials, which skip the scene's
    // image processing, so it runs as a post process over the whole frame instead (and the PBR
    // models stop doing their own). ACES keeps the brighter sun from burning out and gives the
    // midtones some contrast.
    const imageProcessing = new ImageProcessingPostProcess("Image processing", 1.0, this.camera);
    imageProcessing.toneMappingEnabled = true;
    imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    imageProcessing.exposure = 0.95;
    imageProcessing.contrast = 1.2;
    // ACES pulls saturation out of the midtones and left the ground looking washed out; give it back.
    imageProcessing.colorCurvesEnabled = true;
    imageProcessing.colorCurves = new ColorCurves();
    imageProcessing.colorCurves.globalSaturation = 25;

    // Must come after the shadow generator: the filter hooks both per-frame walks over the mesh
    // array, and the second one is the shadow map's render list. F7 bypasses it for an A/B.
    this.parkedMeshFilter.install(this.scene, this.shadowGenerator.getShadowMap());


    // Pre-fire hidden warmup VFX at Y=-1000 so the first user-visible Tesla shot's bolt and
    // impact don't render blank while Babylon compiles shaders / uploads textures on demand.
    BabylonLightning.preWarm(this.scene);
    BabylonImpact.preWarm(this.scene);
    BabylonSpawnEffect.preWarm(this.scene);
    // A wreck keeps the spot of a dropped box clear (BabylonWreckage.boxPositions).
    BabylonWreckage.boxPositions = () => this.babylonBoxItems
      .map(box => box.getPosition())
      .filter(position => !!position)
      .map(position => ({x: position!.getX(), y: position!.getY()}));

    // ----- Resize listener -----
    new ResizeObserver(entries => {
      for (let entry of entries) {
        if (this.canvas == entry.target) {
          this.engine.resize();
          this.ensureCameraViewOnMap();
          this.onViewFieldChanged();
        }
      }
    }).observe(this.canvas);

    this.selectionFrame = new SelectionFrame(this.scene, this, this.actionService, this.touchSelectionMode);
    this.touchCameraControl = new TouchCameraControl(this.canvas, this, this.touchSelectionMode);

    // ----- Terrain click handler (short delay to distinguish click from drag) -----
    let terrainDownPos: { x: number, y: number } | null = null;
    // What was under the mouse when it went down. A click is decided on that, not on the release:
    // an attack on the press starts the camera along with the order (OrderFollowService), and
    // within the few ms of a fast click the release pick already lands on the ground beside the
    // target - a move to there overrode the attack and the units stopped short of it (quest 379,
    // local, 2026-10-21: ORDER attack and ORDER move in the same second, the move marker showing).
    let terrainDownPick: any = null;
    // The item the cursor was showing as hovered when the mouse went down - see fireTerrainClick.
    let terrainDownHoveredItem: BabylonItemImpl | null = null;
    // The enemy or box right beside the mouse when it went down, for a press that hit the ground.
    let terrainDownNearbyItem: BabylonItemImpl | null = null;
    let terrainClickTimer: ReturnType<typeof setTimeout> | null = null;
    let terrainDragDetected = false;
    const DRAG_THRESHOLD = 5; // pixels
    const CLICK_DELAY = 150; // ms

    const fireTerrainClick = (pickResult: any, touch = false, hoveredItem: BabylonItemImpl | null = null,
                              nearbyItem: BabylonItemImpl | null = null) => {
      if (!pickResult?.hit || !pickResult.pickedMesh || !pickResult.pickedPoint) return;
      const metadataNode = BabylonRenderServiceAccessImpl.findRazarionMetadataNode(pickResult.pickedMesh);
      const metadata = metadataNode ? BabylonRenderServiceAccessImpl.getRazarionMetadata(metadataNode) : null;
      // A mesh with neither metadata nor an item's ActionManager is decoration lying on the ground -
      // the gravel of a bot's ground plate. It used to swallow the tap whole: a phone tap right at
      // the Tesla of quest 379 landed on it and did nothing (2026-11-19).
      const decoration = !metadata && !pickResult.pickedMesh.actionManager;
      if (!metadata && !decoration) return;
      if (decoration || metadata!.type === RazarionMetadataType.GROUND || metadata!.type === RazarionMetadataType.BOT_GROUND) {
        /*
         * The cursor promised an item, the click ray found the ground: give the click to the item.
         *
         * Babylon resolves the hover cursor with a pick that only looks at meshes carrying an
         * ActionManager, so it sees an item straight through the ground or the water in front of it.
         * The click ray stops at whatever is nearest. The dockyard's fence posts reach 1.44 m below
         * its origin, under the water surface - which is GROUND too: the pointing hand came up
         * around the dockyard, a click there selected nothing, and with a unit selected it sent the
         * unit into the water instead (2026-11-13). What the player was shown wins.
         */
        if (hoveredItem && !touch && this.isItemInScene(hoveredItem)) {
          hoveredItem.triggerClick();
          return;
        }
        // The ground inside a resource's or box's footprint belongs to that item. Routing the click
        // there sends harvest or pick, the same as hitting the mesh - and matches the cursor the
        // player was just shown.
        const actionable = this.findActionableItemUnderGroundPoint(pickResult.pickedPoint.x, pickResult.pickedPoint.z);
        if (actionable && this.actionCursorFor(actionable)) {
          actionable.triggerClick();
          return;
        }
        const nearby = touch ? this.findItemNearTap(this.scene.pointerX, this.scene.pointerY) : nearbyItem;
        if (nearby && this.isItemInScene(nearby)) {
          nearby.triggerClick();
          return;
        }
        this.actionService.onTerrainClicked(pickResult.pickedPoint.x, pickResult.pickedPoint.z);
      }
    };

    const isTouchEvent = (evt: any) => (evt as PointerEvent)?.pointerType === 'touch';

    this.scene.onPointerDown = (evt, pickResult) => {
      if (this.baseItemPlacerActive) return;
      terrainDownPos = { x: this.scene.pointerX, y: this.scene.pointerY };
      terrainDragDetected = false;

      // A finger is slower off the mark than a mouse and commonly rests for longer than CLICK_DELAY
      // before the pan gets going. On the timer that reads as a click, so the selected units would
      // be sent marching to the spot the player only meant to take hold of. On touch the command
      // waits for the release instead, the same rule the item placer follows.
      if (isTouchEvent(evt)) return;

      // Pressed on an item: its own ActionManager has just handled the click. That has to be decided
      // here, not when the click fires: the order may start the camera (OrderFollowService), and an
      // item out of view 100 ms later is disposed, its mesh without ActionManager - which then read
      // as decoration on the ground. A move followed the pick or the attack and overrode it: a group
      // sent to a box from afar stopped in front of it (playtest 2026-12-29).
      if (pickResult?.pickedMesh?.actionManager) {
        terrainDownPick = null;
        return;
      }

      // Fire after short delay if no drag detected
      const savedPickResult = pickResult;
      terrainDownPick = pickResult;
      const savedHoveredItem = this.findItemOwningMesh(this.scene.meshUnderPointer);
      terrainDownHoveredItem = savedHoveredItem;
      const savedNearbyItem = this.findItemNearTap(this.scene.pointerX, this.scene.pointerY, true);
      terrainDownNearbyItem = savedNearbyItem;
      terrainClickTimer = setTimeout(() => {
        terrainClickTimer = null;
        if (!terrainDragDetected) {
          fireTerrainClick(savedPickResult, false, savedHoveredItem, savedNearbyItem);
        }
      }, CLICK_DELAY);
    };

    this.scene.onPointerMove = () => {
      this.updateTerrainCursor();
      if (!terrainDownPos) return;
      const dx = Math.abs(this.scene.pointerX - terrainDownPos.x);
      const dy = Math.abs(this.scene.pointerY - terrainDownPos.y);
      if (dx > DRAG_THRESHOLD || dy > DRAG_THRESHOLD) {
        terrainDragDetected = true;
        if (terrainClickTimer) {
          clearTimeout(terrainClickTimer);
          terrainClickTimer = null;
        }
      }
    };

    this.scene.onPointerUp = (evt, pickResult) => {
      if (this.baseItemPlacerActive) return;
      // Babylon reaches this callback from events that are not a release - it was measured being
      // called with a pointermove while the finger was still down. Such a call is neither a click
      // nor the end of one, and clearing terrainDownPos on it would make the real release look
      // like a press that never happened.
      if ((evt as PointerEvent)?.type !== 'pointerup') return;

      const wasDown = terrainDownPos !== null;
      terrainDownPos = null;

      if (isTouchEvent(evt)) {
        // No timer was ever started for this press, so the tap is decided here: it counts only if
        // the finger stayed put and moved no camera.
        if (wasDown && !terrainDragDetected && !this.touchCameraControl?.isGesturing()) {
          fireTerrainClick(pickResult, true);
        }
        return;
      }

      // If timer still pending and no drag → fire immediately (fast click)
      if (terrainClickTimer && !terrainDragDetected) {
        clearTimeout(terrainClickTimer);
        terrainClickTimer = null;
        fireTerrainClick(terrainDownPick, false, terrainDownHoveredItem, terrainDownNearbyItem);
      }
    };

    // ----- Terrain cursor (centralized) -----
    this.actionService.addCursorHandler((selectionInfo) => {
      this.moveCursorActive = selectionInfo.hasOwnMovable;
      this.harvesterSelected = selectionInfo.hasHarvesters;
      this.terrainCursor = null;
      if (this.moveCursorActive) {
        this.applyTerrainCursor(BabylonRenderServiceAccessImpl.GO_CURSOR);
        this.lastTerrainCursorCheck = 0;
        this.updateTerrainCursor();
      } else {
        this.scene.defaultCursor = 'default';
        if (!this.scene.meshUnderPointer) {
          this.canvas.style.cursor = 'default';
        }
      }
    });

    // ----- Render loop -----
    this.scene.onBeforeRenderObservable.add(() => {
      const date = Date.now();
      this.interpolateItemPositions(date);
      this.depletedResources.update(date);
      if (this.directorActive && this.directorCameraTick) {
        // Director drives the camera fully along the flight path.
        this.directorCameraTick(this.engine.getDeltaTime());
      } else {
        this.scrollCamera();
        if (this.pendingSetViewFieldCenter) {
          this.setViewFieldCenter(this.pendingSetViewFieldCenter.x, this.pendingSetViewFieldCenter.y)
        }
        this.applyCameraGestures();
      }
      // Move shadow frustum to follow camera
      const groundTarget = this.setupCenterGroundPosition();
      this.directionalLight.position.set(
        groundTarget.x,
        0,
        groundTarget.z
      );
      this.groundClumps.update(date);
    });

    // Outside Angular: inside, every frame ended in a change detection run over the whole cockpit -
    // a fifth of the main thread on a Pixel 7 (2026-10-11 CPU profile). Nothing the frame changes is
    // shown by an Angular template: the scene, the GUI and the radar draw themselves. The game state
    // the cockpit shows arrives with the ticks, which enter Angular for it (RAZ_insideAngular).
    BabylonRenderServiceAccessImpl.exposeZoneBridges(this.zone);
    this.zone.runOutsideAngular(() => this.engine.runRenderLoop(() => {
      try {
        if (!this.scene.activeCamera) {
          return;
        }
        const perfActive = this.perfOverlay?.isActive() === true;
        // Telemetry needs the same two timestamps the overlay needs, so take them once for both.
        const measure = perfActive || this.renderTelemetry !== null;
        // Babylon counts every draw call into this PerfCounter unconditionally (_reportDrawCall),
        // so reading it is free — but nothing resets it unless somebody asks for a new frame.
        const drawCounter = measure ? this.engine._drawCalls : null;
        drawCounter?.fetchNewFrame();
        const renderStart = measure ? performance.now() : 0;
        this.scene.render();
        this.adaptResolution();
        if (measure) {
          const renderEnd = performance.now();
          const renderMs = renderEnd - renderStart;
          this.renderTelemetry?.recordFrame(renderEnd, renderMs, drawCounter?.current ?? -1,
            this.cameraTerrainDistance);
          if (perfActive) {
            this.perfOverlay!.record(renderEnd, renderMs, this.engine.getFps());
            this.perfOverlay!.draw();
          }
        }
      } catch (e) {
        console.error("Render Engine crashed")
        console.log(e);
        throw e;
      }
    }));

    // The rest of the audio configuration still has to reach the service; only the two terrain
    // loops are gone. Same delay as before, because what is being waited for is the cold
    // context, and that has not changed.
    setTimeout(() => {
      try {
        const audioConfig = this.gwtAngularService.gwtAngularFacade.gameUiControl?.getColdGameUiContext()?.getAudioConfig?.();
        if (audioConfig) {
          this.babylonAudioService.configureFromAudioConfig(audioConfig);
        }
      } catch (e) {
        console.error("BabylonRenderServiceAccessImpl: Failed to configure audio", e);
      }
    }, 2000);
  }

  /**
   * Whether a new terrain tile must have its ground mesh the moment it exists. The editor reads the
   * mesh's positions as soon as it is handed the tile; the game waits for the terrain helper.
   */
  needsGroundMeshAtOnce(): boolean {
    return !!this.editorTerrainTileCreationCallback;
  }

  /** The size of the planet on screen in metres, null while the game does not know it. */
  getPlanetSize(): { x: number, y: number } | null {
    const size = this.gwtAngularService.gwtAngularFacade.gameUiControl?.getPlanetConfig()?.getSize?.();
    return size ? {x: size.getX(), y: size.getY()} : null;
  }

  createTerrainTile(terrainTile: TerrainTile): BabylonTerrainTile {
    try {
      const planetConfig = this.gwtAngularService.gwtAngularFacade.gameUiControl?.getPlanetConfig();
      GroundPaths.setPlanet(planetConfig?.getId?.(), !!planetConfig?.isPvp?.());
      // Built outside Angular. A tile goes up in dozens of small tasks - idle callbacks, a timer
      // every 16 ms for its objects and sprites, the terrain helper's answers - and inside the zone
      // every one of them ended in a change detection run over the whole cockpit: 40 % of the main
      // thread on a Pixel 7 while an area loaded (2026-10-12). Nothing a tile builds is shown by an
      // Angular template; whoever waits for it (whenBuildsSettled) resumes in their own zone.
      let babylonTerrainTileImpl = this.zone.runOutsideAngular(() => new BabylonTerrainTileImpl(terrainTile,
        this.gwtAngularService,
        this,
        this.babylonModelService,
        this.threeJsWaterRenderService));
      if (this.editorTerrainTileCreationCallback) {
        this.editorTerrainTileCreationCallback(babylonTerrainTileImpl);
      }
      if (!this.waterVisible) {
        babylonTerrainTileImpl.setWaterVisible(false);
      }
      this.editorTerrainTileContainer.push(babylonTerrainTileImpl);
      return babylonTerrainTileImpl;
    } catch (e) {
      console.error(`Error createTerrainTile() with index ${terrainTile.getIndex()}`)
      console.error(e);
      throw e;
    }
  }


  createBabylonBaseItem(id: number, baseItemType: BaseItemType, baseId: number, diplomacy: Diplomacy, userName: string): BabylonBaseItem {
    const createStart = performance.now();
    try {
      return this.createBabylonBaseItemTimed(id, baseItemType, baseId, diplomacy, userName);
    } finally {
      this.tickApplyProbe.recordCreate(performance.now() - createStart, baseItemType.getName());
    }
  }

  private createBabylonBaseItemTimed(id: number, baseItemType: BaseItemType, baseId: number, diplomacy: Diplomacy, userName: string): BabylonBaseItem {
    try {
      let item = new BabylonBaseItemImpl(id,
        baseItemType,
        baseId,
        GwtHelper.gwtIssueStringEnum(diplomacy, Diplomacy),
        userName,
        this,
        this.actionService,
        this.tsSelectionService,
        this.babylonModelService,
        this.uiConfigCollectionService,
        (permanent: boolean) => {
          this.babylonBaseItems = this.babylonBaseItems.filter(i => i !== item);
          if (permanent) {
            this.tsSelectionService.disposeItem(item.getId());
            this.tsSelectionService.disposeOther(item.getId());
          } else {
            this.tsSelectionService.removeItem(item.getId());
            this.tsSelectionService.removeOther(item.getId());
          }
        });
      this.babylonBaseItems.push(item);
      const statusIcon = this.statusIconOf(item.getId());
      if (statusIcon) {
        item.setStatusIcon(statusIcon);
      }
      this.tsSelectionService.tryReattachItem(item);
      // After the reattach, so a listener sees the item in the state the player sees it in.
      for (const listener of this.baseItemCreatedListeners) {
        listener(item);
      }
      return item;
    } catch (error) {
      console.error(error);
      return BabylonBaseItemImpl.createDummy(id);
    }
  }

  setViewFieldCenter(x: number, y: number): void {
    this.cancelCameraFlight();
    // Reference the screen-centre ground point at the TARGET's terrain height, not at zero level.
    // The camera is tilted forward-down, so a unit standing on elevated terrain projects higher on
    // screen than its zero-level footprint. Centering on the zero-level point would push such a unit
    // toward the top edge. Using the terrain height at (x, y) centres the unit where it's drawn.
    const terrainHeight = this.getTerrainHeightAt(x, y) ?? 0;
    this.camera.getViewMatrix();
    const invertCameraViewProj = Matrix.Invert(this.camera.getTransformationMatrix());
    let currentViewFieldCenter = this.setupTerrainLevelPosition(0, 0, invertCameraViewProj, terrainHeight);
    if (!this.isValidVector3(currentViewFieldCenter)) {
      this.pendingSetViewFieldCenter = new Vector2(x, y);
      return;
    }
    this.pendingSetViewFieldCenter = null;
    let newFieldCenter = new Vector2(x, y);
    let delta = newFieldCenter.subtract(new Vector2(currentViewFieldCenter.x, currentViewFieldCenter.z));
    this.camera.position.x += delta.x;
    this.camera.position.z += delta.y;
    this.ensureCameraViewOnMap();
    this.onViewFieldChanged();
  }

  /** The camera flight under way, see {@link flyViewFieldCenter}; cancelled by any other camera move. */
  private cameraFlight: { frame: number, finish: () => void } | null = null;

  /**
   * Takes the camera to (x, y) the way a player would scroll there, not in a cut: the ground passes
   * under the picture, so they see where they went and can find the way back. Asked for when the
   * build tip sends the camera to the coast for the Dockyard (quest 386, 2026-10-02) - "the player
   * does not understand the navigation", so a jump would lose them altogether.
   * <p>
   * Resolves when the camera is there, or at once when it cannot fly (no terrain under the picture
   * yet) - then it is put there as setViewFieldCenter would. A move of the player's own ends the
   * flight where it is and resolves too: they took over.
   */
  flyViewFieldCenter(x: number, y: number): Promise<void> {
    this.cancelCameraFlight();
    const terrainHeight = this.getTerrainHeightAt(x, y) ?? 0;
    this.camera.getViewMatrix();
    const invertCameraViewProj = Matrix.Invert(this.camera.getTransformationMatrix());
    const center = this.setupTerrainLevelPosition(0, 0, invertCameraViewProj, terrainHeight);
    if (!this.isValidVector3(center)) {
      this.setViewFieldCenter(x, y);
      return Promise.resolve();
    }
    const startX = this.camera.position.x;
    const startZ = this.camera.position.z;
    const deltaX = x - center.x;
    const deltaZ = y - center.z;
    const distance = Math.hypot(deltaX, deltaZ);
    // Long enough to follow, short enough not to wait for: half a second across the screen, two
    // seconds across the island.
    const durationMs = Math.min(2000, Math.max(500, 300 + distance * 5));
    const startTime = performance.now();
    return new Promise<void>(resolve => {
      let expectedX = startX;
      let expectedZ = startZ;
      const finish = () => {
        if (this.cameraFlight) {
          cancelAnimationFrame(this.cameraFlight.frame);
          this.cameraFlight = null;
        }
        resolve();
      };
      const step = () => {
        if (Math.abs(this.camera.position.x - expectedX) > 0.01 || Math.abs(this.camera.position.z - expectedZ) > 0.01) {
          finish(); // the player moved the camera
          return;
        }
        const t = Math.min(1, (performance.now() - startTime) / durationMs);
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // ease in and out
        this.camera.position.x = startX + deltaX * eased;
        this.camera.position.z = startZ + deltaZ * eased;
        this.ensureCameraViewOnMap();
        expectedX = this.camera.position.x;
        expectedZ = this.camera.position.z;
        this.onViewFieldChanged();
        if (t >= 1) {
          finish();
        } else if (this.cameraFlight) {
          this.cameraFlight.frame = requestAnimationFrame(step);
        }
      };
      // Outside Angular like the render loop: it moves the camera, nothing in a template
      this.cameraFlight = {frame: this.zone.runOutsideAngular(() => requestAnimationFrame(step)), finish};
    });
  }

  private cancelCameraFlight(): void {
    this.cameraFlight?.finish();
  }

  /** See {@link showBuildProgress}. */
  private buildProgressBubble: BuildProgressBubble | null = null;

  /**
   * The label over a builder on its way or a site going up (see BuildProgressBubble); null takes it
   * down. An item out of view has no instance to hang it on, and then there is none.
   */
  showBuildProgress(itemId: number | null, text: string): void {
    const item = itemId !== null ? this.getBabylonBaseItemById(itemId) : null;
    if (!item && !this.buildProgressBubble) {
      return;
    }
    if (!this.buildProgressBubble) {
      this.buildProgressBubble = new BuildProgressBubble(this.scene);
    }
    this.buildProgressBubble.show(item ? item.getContainer() : null, text);
  }

  /** The follow under way, see {@link followViewFieldCenter}. */
  private cameraFollow: { frame: number, stop: () => void } | null = null;
  /** Where the arrow's "go there" chip puts the camera for a target, see OrderFollowService. */
  private arrowJumpFraming: ((x: number, y: number) => { x: number, y: number }) | null = null;

  setArrowJumpFraming(framing: ((x: number, y: number) => { x: number, y: number }) | null): void {
    this.arrowJumpFraming = framing;
  }

  /** A follow moves the camera every frame; listeners that redo work on each view change can wait. */
  isCameraFollowing(): boolean {
    return this.cameraFollow !== null;
  }

  /**
   * Keeps the camera on a point that moves - the builder driving to the spot it was sent to - until
   * the point is gone or the player moves the camera themselves. Eases toward it rather than locking
   * on, so the ground glides and the half-second steps the point arrives in do not show.
   * <p>
   * The player always wins: any camera move that is not this one ends the follow and calls
   * onTakeOver, the same test the flight above uses. Returns the function that ends it.
   */
  followViewFieldCenter(target: () => { x: number, y: number } | null, onTakeOver: () => void): () => void {
    this.stopCameraFollow();
    this.cancelCameraFlight();
    let expectedX = this.camera.position.x;
    let expectedZ = this.camera.position.z;
    let last = performance.now();
    const stop = () => {
      if (this.cameraFollow) {
        cancelAnimationFrame(this.cameraFollow.frame);
        this.cameraFollow = null;
      }
    };
    const step = () => {
      if (!this.cameraFollow) {
        return;
      }
      if (Math.abs(this.camera.position.x - expectedX) > 0.01 || Math.abs(this.camera.position.z - expectedZ) > 0.01) {
        stop();
        onTakeOver();
        return;
      }
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const point = target();
      if (point) {
        const terrainHeight = this.getCameraTerrainHeightAt(point.x, point.y) ?? 0;
        this.camera.getViewMatrix();
        const center = this.setupTerrainLevelPosition(0, 0, Matrix.Invert(this.camera.getTransformationMatrix()), terrainHeight);
        if (this.isValidVector3(center)) {
          // About two thirds of the way in half a second, whatever the frame rate.
          const share = 1 - Math.exp(-dt / 0.45);
          const moveX = (point.x - center.x) * share;
          const moveZ = (point.y - center.z) * share;
          // Arrived and the point stands still - a site going up: no view field change every frame.
          if (Math.abs(moveX) > 0.005 || Math.abs(moveZ) > 0.005) {
            this.camera.position.x += moveX;
            this.camera.position.z += moveZ;
            this.ensureCameraViewOnMap();
            this.onViewFieldChanged();
          }
        }
      }
      expectedX = this.camera.position.x;
      expectedZ = this.camera.position.z;
      if (this.cameraFollow) {
        this.cameraFollow.frame = requestAnimationFrame(step);
      }
    };
    // Outside Angular like the render loop: it moves the camera, nothing in a template
    this.cameraFollow = {frame: this.zone.runOutsideAngular(() => requestAnimationFrame(step)), stop};
    return () => {
      if (this.cameraFollow?.stop === stop) {
        stop();
      }
    };
  }

  private stopCameraFollow(): void {
    this.cameraFollow?.stop();
  }

  hasPendingSetViewFieldCenter(): boolean {
    return !!this.pendingSetViewFieldCenter;
  }

  private isValidVector3(v: Vector3 | undefined | null) {
    return (
      typeof v === "object" &&
      v !== null &&
      isFinite(v.x) &&
      isFinite(v.y) &&
      isFinite(v.z)
    );
  }

  setup(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // Before the engine: the question it answers is whether a touch ever reaches the page, and a
    // session that dies during setup is one of the sessions worth hearing from.
    new PagePointerProbe(canvas, this.firstInteractionTrackerService).install();
    // Which bundle this browser actually got. A deploy is not proof that anybody is running it.
    reportClientBuild(this.firstInteractionTrackerService);
    // The WASM client traps into this. It is a global rather than a facade method because the
    // catch that needs it is an inline @JSBody in TeaVMClientGameEngineControl, which has no Java
    // object to call back into at that point.
    (window as any).RAZ_engineError = (reason: string) => this.reportEngineError(reason);
    // A compiled shader stays compiled. Units scrolled out of view are disposed, and with the last
    // mesh using it Babylon threw the shader program away: scrolling back to a bot base on the noob
    // island compiled the same 9 programs (PBR and node materials of its units) every time, with
    // draw phases of 10-20 ms instead of 2 (2026-11-08). The programs are keyed by shader and
    // defines, not by mesh, so there are a few dozen of them - nothing worth freeing.
    Effect.PersistentMode = true;
    this.engine = new Engine(this.canvas)
    this.scene = new Scene(this.engine);
    // 1 MB the start does not wait for, fetched once the start models are in (boot-gate.ts); until
    // then the scene has no image-based lighting, for a few seconds after the first frame.
    // Handed to the scene only once it has loaded: a scene environment texture that is still on the
    // wire keeps every PBR material from being ready, so nothing with one is drawn. Measured on a
    // Pixel 7 at 5 Mbit/s (2026-11-15): the builder ghost loaded at 11 s and appeared at 19-20 s,
    // when the .env had arrived. Darker for a moment beats invisible.
    const scene = this.scene;
    whenStartModelsReady().then(() => this.loadEnvironment(scene, 1));
    this.scene.environmentIntensity = 1.2;   // units read dark against the brighter, tone-mapped ground
    // A few kB, long arrived by the time the first tile wants it (tiles wait for it otherwise)
    GroundPaths.load();
    GroundZone.load();
    prewarmPebbles();
    this.babylonModelService.setScene(this.scene);
    this.baseItemContainer = new TransformNode("Base items");
    this.resourceItemContainer = new TransformNode("Resource items");
    this.boxItemContainer = new TransformNode("Box items");
    this.projectileMaterial = new SimpleMaterial("Projectile", this.scene);
    this.projectileMaterial.diffuseColor = new Color3(0, 0, 0);
  }

  scrollCamera() {
    let hasChanged = false;
    const deltaFactor = this.engine.getDeltaTime() / 16.667; // Normalize to 60fps
    const speed = (BabylonRenderServiceAccessImpl.SCROLL_SPEED + this.camera.position.y * BabylonRenderServiceAccessImpl.SCROLL_SPEED_CAMERA_HEIGHT_FACTOR) * deltaFactor;

    let newX = null;
    if (this.checkKeyDown("a", "A", "ArrowLeft")) {
      newX = this.camera.position.x - speed;
      hasChanged = true;
    }
    if (this.checkKeyDown("d", "D", "ArrowRight")) {
      newX = this.camera.position.x + speed;
      hasChanged = true;
    }

    let newZ = null;
    if (this.checkKeyDown("s", "S", "ArrowDown")) {
      newZ = this.camera.position.z - speed;
      hasChanged = true;
    }
    if (this.checkKeyDown("w", "W", "ArrowUp")) {
      newZ = this.camera.position.z + speed;
      hasChanged = true;
    }

    if (newZ == null && newX == null) {
      return;
    }

    if (newX || newX === 0) {
      this.camera.position.x = newX;
    }

    if (newZ || newZ === 0) {
      this.camera.position.z = newZ;
    }

    if (hasChanged) {
      this.ensureCameraViewOnMap();
      this.onViewFieldChanged();
      this.reportFirstInteraction('CAMERA_KEYBOARD');
    }
  }

  /**
   * Records that the player used one of the controls for the first time. Lives here because the
   * renderer is what {@link TouchCameraControl} already holds; the service behind it reports each
   * kind once per session - and once per detail where one is given.
   */
  public reportFirstInteraction(kind: InteractionKind, detail?: string): void {
    this.firstInteractionTrackerService.report(kind, detail);
  }

  private checkKeyDown(key1: string, key2: string, key3: string): boolean {
    return !!this.keyPressed.get(key1) || !!this.keyPressed.get(key2) || !!this.keyPressed.get(key3);
  }

  /**
   * Ask for the ground under the first point to end up under the second. Both points are normalized
   * device coordinates. Used by {@link TouchCameraControl} to drag the world under a finger; the
   * keyboard scroll above moves at a fixed speed instead and needs none of this.
   * <p>
   * The move is not performed here but once in the next frame - see {@link applyCameraGestures}. A
   * finger produces pointermove events far faster than frames, and the work behind a camera move
   * (terrain ray picks and a view-field update across the WASM bridge) costs about ten milliseconds.
   * Several requests inside one frame collapse into one: the first point of the frame is kept and
   * only the destination is extended, which is exactly the same move.
   */
  public panByNdc(fromNdcX: number, fromNdcY: number, toNdcX: number, toNdcY: number): void {
    if (this.pendingPan) {
      this.pendingPan.toNdcX = toNdcX;
      this.pendingPan.toNdcY = toNdcY;
    } else {
      this.pendingPan = {fromNdcX, fromNdcY, toNdcX, toNdcY};
    }
  }

  /**
   * The horizontal plane every screen-to-world projection in this class works on: the terrain height
   * under the view centre. One plane for all points, because giving each point the height beneath it
   * changes distances across a slope and makes the ground slide under the finger.
   * <p>
   * Answers from what {@link updateCameraHeight} measured for this frame - the same quantity, and it
   * has to look it up anyway. Picking a ray against the terrain again here cost another 1.7ms per
   * gesture event. Only before the first frame is there nothing to reuse.
   */
  private groundPlaneHeight(): number {
    if (this.centerTerrainHeight !== null) {
      return this.centerTerrainHeight;
    }
    const viewCentre = this.setupCenterGroundPosition();
    return this.isValidVector3(viewCentre)
      ? (this.getTerrainHeightAt(viewCentre.x, viewCentre.z) ?? 0)
      : 0;
  }

  /**
   * Performs the camera gestures asked for since the last frame, and keeps the camera at its zoom
   * height. Runs once per frame from the render loop.
   * <p>
   * Everything that costs real time is in here rather than in the input handlers, and runs at most
   * once per frame however many events arrived: the terrain ray picks and, above all,
   * {@link onViewFieldChanged}, which projects five screen corners onto the terrain and hands the
   * result to the game engine over the WASM bridge - about eight milliseconds, half a frame.
   */
  private applyCameraGestures(): void {
    const pan = this.pendingPan;
    const zoom = this.pendingZoomAnchor;
    this.pendingPan = null;
    this.pendingZoomAnchor = null;
    if (!pan && !zoom) {
      this.updateCameraHeight();
      return;
    }
    const terrainHeight = this.groundPlaneHeight();
    if (pan) {
      this.applyPan(pan, terrainHeight);
    }
    if (zoom) {
      this.applyZoomAnchor(zoom, terrainHeight);
    } else {
      this.updateCameraHeight();
    }
    this.ensureCameraViewOnMap();
    this.onViewFieldChanged();
  }

  private applyPan(pan: PendingPan, terrainHeight: number): void {
    // Forces the view matrix to be recalculated, so the projection below sees where the camera
    // actually is rather than where it was at the start of the frame.
    this.camera.getViewMatrix();
    const invertCameraViewProj = Matrix.Invert(this.camera.getTransformationMatrix());
    // Both points are projected onto ONE horizontal plane, the one under the view centre. Giving
    // each point the terrain height beneath it would change the pan distance as the finger crosses
    // a slope, and the ground would slide out from under the finger on any hill.
    const from = this.setupTerrainLevelPosition(pan.fromNdcX, pan.fromNdcY, invertCameraViewProj, terrainHeight);
    const to = this.setupTerrainLevelPosition(pan.toNdcX, pan.toNdcY, invertCameraViewProj, terrainHeight);
    if (!this.isValidVector3(from) || !this.isValidVector3(to)) {
      return;
    }
    this.camera.position.x += from.x - to.x;
    this.camera.position.z += from.z - to.z;
  }

  /** The zoom distance a pinch measures against, so the gesture stays absolute instead of drifting. */
  public getCameraTerrainDistance(): number {
    return this.cameraTerrainDistance;
  }

  /** Zoom, clamped exactly as the mouse wheel clamps it. */
  public setCameraTerrainDistance(cameraTerrainDistance: number): void {
    this.cameraTerrainDistance = this.clampCameraTerrainDistance(cameraTerrainDistance);
    this.onViewFieldChanged();
  }

  private clampCameraTerrainDistance(cameraTerrainDistance: number): number {
    const maxHeight = this.overviewMode ? 1500 : 200;
    return Math.min(maxHeight, Math.max(5, cameraTerrainDistance));
  }

  /**
   * Ask to zoom while the ground under one screen point stays where it is. Applied in the next frame
   * by {@link applyCameraGestures}; the new distance itself takes effect at once, so several notches
   * inside one frame add up.
   */
  public setCameraTerrainDistanceAt(cameraTerrainDistance: number, ndcX: number, ndcY: number): void {
    this.cameraTerrainDistance = this.clampCameraTerrainDistance(cameraTerrainDistance);
    this.pendingZoomAnchor = {ndcX, ndcY};
  }

  /**
   * Moves the camera so the ground under the anchor stays where it is while the zoom changes.
   *
   * The camera keeps a fixed pitch and only its height follows the zoom, so changing the distance
   * alone slides the whole world across the screen: the view centre sits where the forward ray meets
   * the ground, and that intersection walks forward by height/|forward.y| as the camera rises. On a
   * phone that made a pinch feel like it dragged the map away - the terrain under the fingers ran off
   * while they were still holding it. Here the world point under the anchor is measured before and
   * after the zoom and the camera is shifted horizontally by the difference, so it stays put. Measured
   * on the live map, one wheel notch moved the ground under the cursor by about 17 world units before
   * and by less than a hundredth of one after.
   */
  private applyZoomAnchor(zoom: PendingZoomAnchor, terrainHeight: number): void {
    // Every measurement uses the plane from before the zoom. Re-deriving it in between would compare
    // two different planes and the difference would no longer be the drift alone.
    const anchor = this.anchorAtNdc(zoom.ndcX, zoom.ndcY, terrainHeight);
    if (!this.isValidVector3(anchor)) {
      this.updateCameraHeight();
      return;
    }
    // Two passes. The first cancels the drift the new distance introduces (~17 world units for one
    // wheel notch). Correcting leaves the camera over different ground, so its height re-derives to
    // something slightly different and the anchor drifts again - an order of magnitude less, but
    // still visible while pinching. The second pass takes that out too; a third changes nothing.
    for (let pass = 0; pass < 2; pass++) {
      this.updateCameraHeight();
      const current = this.anchorAtNdc(zoom.ndcX, zoom.ndcY, terrainHeight);
      if (!this.isValidVector3(current)) {
        break;
      }
      this.camera.position.x += anchor.x - current.x;
      this.camera.position.z += anchor.z - current.z;
    }
  }

  private anchorAtNdc(ndcX: number, ndcY: number, terrainHeight: number): Vector3 {
    this.camera.getViewMatrix();
    return this.setupTerrainLevelPosition(
      ndcX, ndcY, Matrix.Invert(this.camera.getTransformationMatrix()), terrainHeight);
  }

  private ensureCameraViewOnMap() {
    // From the height map, not a pick: this runs in every frame the camera moves (1.3 ms as a pick)
    let height = this.getCameraTerrainHeightAt(0, 0) ?? 0;
    // make sure the transformation matrix we get when calling 'getTransformationMatrix()' is calculated with an up to date view matrix
    // getViewMatrix() forces recalculation of the camera view matrix
    this.camera.getViewMatrix();
    let invertCameraViewProj = Matrix.Invert(this.camera.getTransformationMatrix());
    let bottomLeft = this.setupTerrainLevelPosition(-1, -1, invertCameraViewProj, height);
    if (bottomLeft.x < 0) {
      this.camera.position.x -= bottomLeft.x;
    }
    if (bottomLeft.z < 0) {
      this.camera.position.z -= bottomLeft.z;
    }
  }

  public setupCenterGroundPosition(): Vector3 {
    return this.setupZeroLevelPosition(0, 0, Matrix.Invert(this.camera.getTransformationMatrix()));
  }

  /**
   * The ground point in the middle of the screen, computed from the camera instead of picked off
   * the terrain.
   * <p>
   * A ray pick needs the terrain tile under the screen centre to already exist. The game starts
   * before the tiles are built, so there is a window in which it does not - and on a phone that
   * window is seconds long, because the build queue takes one heavy tile per frame. This needs only
   * the camera matrix and the height map, and both are there from the first frame.
   * <p>
   * Null only when the camera cannot be inverted into a ground intersection at all, which is the
   * same guard {@link setViewFieldCenter} applies before it moves anything.
   */
  public setupCenterTerrainPosition(): Vector3 | null {
    const centre = this.setupCenterGroundPosition();
    if (!this.isValidVector3(centre)) {
      return null;
    }
    return new Vector3(centre.x, this.getTerrainHeightAt(centre.x, centre.z) ?? 0, centre.z);
  }

  addTerrainTileToScene(terrainTile: BabylonTerrainTileImpl): void {
    this.scene.addTransformNode(terrainTile.container);
    this.loadedTerrainTiles.add(terrainTile);
    // Shadow registration for TerrainObjects now happens once per model3DId on the
    // BabylonModelService template — instances are auto-included by the ShadowGenerator.
  }

  removeTerrainTileFromScene(terrainTile: BabylonTerrainTileImpl): void {
    this.scene.removeTransformNode(terrainTile.container);
    this.loadedTerrainTiles.delete(terrainTile);
  }

  /**
   * Bookkeeping cleanup when a terrain tile is disposed (evicted from the terrain cache or on
   * teardown). Removes it from the two accumulators that otherwise grew unbounded for the lifetime
   * of the session: the loaded-tiles set and the editor tile container.
   */
  onTerrainTileDisposed(terrainTile: BabylonTerrainTileImpl): void {
    this.loadedTerrainTiles.delete(terrainTile);
    const idx = this.editorTerrainTileContainer.indexOf(terrainTile);
    if (idx !== -1) {
      this.editorTerrainTileContainer.splice(idx, 1);
    }
    // The TerrainType ordinals live on the UiTerrainTile the worker answered for. Once that tile is
    // evicted a later reload arrives without them, so the no-go cursor has to ask again instead of
    // trusting a stale "ready" and reading the object-blind client-side fallback.
    const tileIndex = terrainTile.terrainTile.getIndex();
    const tileKey = `${GwtHelper.gwtIssueNumber(tileIndex.getX())}_${GwtHelper.gwtIssueNumber(tileIndex.getY())}`;
    this.ordinalTilesRequested.delete(tileKey);
    this.ordinalTilesReady.delete(tileKey);
  }

  getScene(): Scene {
    return this.scene;
  }

  /** The live game camera (FreeCamera). Used by DirectorService to fly it
   *  along a planned path. May be undefined until runRenderer() has run. */
  getCamera(): FreeCamera {
    return this.camera;
  }

  getEngine(): Engine {
    return this.engine;
  }

  /**
   * @param target where the arrow points, on the ground. With one, a "go there" chip sits by the
   *               arrow and takes the camera to it in one tap (see OutOfViewJump).
   */
  showOutOfViewMarker(markerConfig: MarkerConfig | null, angle: number, target?: { x: number, y: number }): void {
    // Out-of-view direction arrows are a "tip" — some tip tasks call this
    // directly (bypassing TipService), so gate it here for clean footage.
    if (!this.uiSettingsService.tipsVisible) {
      markerConfig = null;
    }
    if (!markerConfig) {
      this.hideOutOfViewArrow();
    } else {
      this.showOutOfViewArrow(markerConfig, angle);
    }
    if (!markerConfig || !target) {
      this.directionTrail?.dispose();
      this.outOfViewJump.hide();
      return;
    }
    // Chevrons on the ground leading toward the target. Too close to the view centre for a trail
    // (a target hidden under the HUD, say) there are none, and the chip alone is left.
    const layout = this.layoutDirectionTrail(target);
    if (layout) {
      if (!this.directionTrail) {
        this.directionTrail = new GroundDirectionTrail(this.scene);
      }
      this.directionTrail.show(layout, (x, y) => this.getTerrainHeightAt(x, y), this.centerTerrainHeight ?? 0);
    } else {
      this.directionTrail?.dispose();
    }
    this.outOfViewJump.show(target, angle, (x, y) => {
      this.firstInteractionTrackerService.report('ARROW_JUMP');
      const center = this.arrowJumpFraming ? this.arrowJumpFraming(x, y) : {x, y};
      this.setViewFieldCenter(center.x, center.y);
    }, layout ? this.groundToCanvasCss(layout.end.x, layout.end.y) : null);
  }

  /**
   * The arrow in the middle of the picture, on a plane in front of the camera, next to the chevrons.
   * Dropped for the chevrons alone in b1de25d9f (22.12.2026), after which twice as many players left
   * at quest 365, the first target out of view (10 -> 20 %): back until the trail alone does as well.
   */
  private showOutOfViewArrow(markerConfig: MarkerConfig, angle: number): void {
    if (!markerConfig.outOfViewNodesMaterialId) {
      console.warn("No outOfViewNodesMaterialId set");
      return;
    }
    if (!this.outOfViewPlane) {
      this.outOfViewPlane = MeshBuilder.CreatePlane("Out of view plane", {size: markerConfig.outOfViewSize}, this.scene);
      this.outOfViewPlane.parent = this.camera;
      this.outOfViewPlane.position.z = markerConfig.outOfViewDistanceFromCamera;
      this.outOfViewPlane.rotation.x = this.camera.rotation.x;
      this.outOfViewPlane.isPickable = false;
      const nodeMaterial = <NodeMaterial>this.babylonModelService.getBabylonMaterial(markerConfig.outOfViewNodesMaterialId!);
      nodeMaterial.ignoreAlpha = false; // Can not be saved in the NodeEditor
      this.outOfViewPlane.material = nodeMaterial;
    }
    const angleBlock = <InputBlock>(<NodeMaterial>this.outOfViewPlane.material).getBlockByName("angle");
    if (!angleBlock) {
      console.warn(`No angle block found in outOfViewNodesMaterialId: ${markerConfig.outOfViewNodesMaterialId}`);
    } else {
      angleBlock.value = angle;
    }
  }

  private hideOutOfViewArrow(): void {
    this.outOfViewPlane?.dispose();
    this.outOfViewPlane = undefined;
  }

  /** The chevrons from the view centre toward the target, inside the view field. */
  private layoutDirectionTrail(target: { x: number, y: number }): TrailLayout | null {
    const viewField = this.getCurrentViewField();
    if (!viewField) {
      return null;
    }
    const corners = [viewField.getBottomLeft(), viewField.getBottomRight(), viewField.getTopRight(), viewField.getTopLeft()]
      .map(corner => ({x: corner.getX(), y: corner.getY()}));
    const center = viewField.getScreenCenter();
    return layoutTrail({x: center.getX(), y: center.getY()}, target, corners);
  }

  /** A ground point in CSS pixels relative to the canvas, unclamped; null behind the camera. */
  private groundToCanvasCss(x: number, y: number): { x: number, y: number } | null {
    const engine = this.scene.getEngine();
    const canvas = engine.getRenderingCanvas();
    const camera = this.scene.activeCamera;
    const width = engine.getRenderWidth();
    const height = engine.getRenderHeight();
    if (!canvas || !camera || width <= 0 || height <= 0) {
      return null;
    }
    const projected = Vector3.Project(
      new Vector3(x, this.centerTerrainHeight ?? 0, y),
      Matrix.Identity(),
      this.scene.getTransformMatrix(),
      camera.viewport.toGlobal(width, height));
    if (projected.z <= 0 || projected.z >= 1) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    return {x: projected.x * rect.width / width, y: projected.y * rect.height / height};
  }

  /**
   * Acknowledge an attack or harvest order on the thing it was aimed at. Which of the units under
   * the cursor got the order is otherwise only visible once it starts moving, which can be
   * seconds later.
   */
  showCommandTargetMarker(target: BabylonItem, kind: CommandTargetKind): void {
    // Dummy items (the placer's stand-ins) are not real render objects and have nothing to mark.
    if (!(target instanceof BabylonItemImpl)) {
      return;
    }
    this.commandTargetMarkers = this.commandTargetMarkers.filter(marker => {
      // Clicking the same target again restarts its pulse instead of stacking a second one on it.
      if (marker.isDisposed() || marker.getTarget() === target.getContainer()) {
        marker.dispose();
        return false;
      }
      return true;
    });
    this.commandTargetMarkers.push(
      new CommandTargetMarker(this.scene, target.getContainer(), target.getRadius(), kind));
  }

  /**
   * The same acknowledgement for an order aimed at a spot on the ground: where a move goes, or
   * where a new building was placed. There is no item to hang the rings off yet, so they get a
   * node of their own at the ground height.
   */
  showGroundCommandMarker(x: number, z: number, radius: number, kind: CommandTargetKind, y?: number): void {
    const groundY = y ?? this.getTerrainHeightAt(x, z) ?? 0;
    this.commandTargetMarkers = this.commandTargetMarkers.filter(marker => {
      // A move replaces the previous move ring, so a burst of clicks shows only the last one.
      if (marker.isDisposed() || (kind === 'move' && marker.getKind() === 'move' && marker.isGround())) {
        marker.dispose();
        return false;
      }
      return true;
    });
    const node = new TransformNode(`Command ground marker ${kind}`, this.scene);
    node.position.set(x, groundY, z);
    this.commandTargetMarkers.push(new CommandTargetMarker(this.scene, node, radius, kind, true));
  }

  showPlaceMarker(placeConfig: PlaceConfig | null, markerConfig: MarkerConfig | null): void {
    // Quest area visualization can be turned off (e.g. for clean director footage).
    if (!this.uiSettingsService.questVisualizationVisible) {
      placeConfig = null;
      markerConfig = null;
    }
    if (!placeConfig || !markerConfig) {
      if (this.placeMarkerMesh) {
        this.placeMarkerMesh.dispose();
        this.placeMarkerMesh = undefined;
      }
      if (this.placeMarkerMaterial) {
        this.placeMarkerMaterial.dispose();
        this.placeMarkerMaterial = undefined;
      }
    } else {
      if (this.placeMarkerMesh) {
        return;
      }
      if (placeConfig.getPolygon2D()) {
        this.placeMarkerMesh = this.createPlacePolygonMarker(placeConfig);
      } else if (placeConfig.getPosition()) {
        this.placeMarkerMesh = this.createPlaceDiscMarker(placeConfig);
      } else {
        console.warn("Place marker has invalid place config");
        return;
      }
      this.placeMarkerMaterial = buildQuestPlaceVisualizationMaterial(this.scene);
      this.placeMarkerMesh.material = this.placeMarkerMaterial;
    }
  }

  private createPlacePolygonMarker(placeConfig: PlaceConfig): Mesh {
    const positions2d = placeConfig.getPolygon2D()?.toCornersAngular()!;
    const polygon = PlaceConfigComponent.toVertex2ArrayAngular(positions2d);
    return this.createDrapedMarkerMesh(polygon);
  }

  private createPlaceDiscMarker(placeConfig: PlaceConfig): Mesh {
    const radius = placeConfig.toRadiusAngular() || 1;
    const centerX = placeConfig.getPosition()?.getX()!;
    const centerZ = placeConfig.getPosition()?.getY()!;
    // Approximate the disc by a regular polygon so it runs through the same
    // terrain-draping path as the polygon marker.
    const segments = 48;
    const polygon: Vector2[] = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * 2 * Math.PI;
      polygon.push(new Vector2(centerX + radius * Math.cos(a), centerZ + radius * Math.sin(a)));
    }
    return this.createDrapedMarkerMesh(polygon);
  }

  // O(1) ground-height lookup across the loaded terrain tiles, reading their
  // cached heightmaps directly. Replaces the per-vertex scene.pickWithRay the
  // marker draping used to do — a large region subdivides into tens of thousands
  // of vertices, and one full-scene ray pick each froze the whole browser for
  // seconds. Returns null when no loaded tile covers the point (off-screen area),
  // letting the caller fall back to water level.
  private resolveLoadedTerrainHeight(x: number, z: number): number | null {
    for (const tile of this.loadedTerrainTiles) {
      const h = tile.tryGetGroundHeight(x, z);
      if (h !== null) {
        return h;
      }
    }
    return null;
  }

  // Builds a place-marker mesh that drapes over the terrain: the polygon is
  // triangulated, subdivided (marker-subdivision.ts) so it follows slopes,
  // and every vertex is lifted onto the terrain surface (clamped to water
  // level). A flat plane at a single height would otherwise clip into hills
  // and beaches inside the region — visible as the marker sitting "under" the
  // terrain even though it floats correctly over the water.
  private createDrapedMarkerMesh(contour: Vector2[]): Mesh {
    const builder = new PolygonMeshBuilder("Place marker", contour, this.scene, earcut);
    const base = builder.build();
    const basePositions = base.getVerticesData(VertexBuffer.PositionKind)!;
    const baseIndices = base.getIndices()!;
    base.dispose();

    // Cache terrain heights per quantized position — subdivision shares many
    // midpoints. The lookup itself is now an O(1) heightmap read per point.
    const heightCache = new Map<string, number>();
    const drapeHeight = (x: number, z: number): number => {
      const key = `${x.toFixed(2)}_${z.toFixed(2)}`;
      let h = heightCache.get(key);
      if (h === undefined) {
        const terrainHeight = this.resolveLoadedTerrainHeight(x, z) ?? BabylonTerrainTileImpl.WATER_LEVEL;
        h = Math.max(terrainHeight, BabylonTerrainTileImpl.WATER_LEVEL)
          + BabylonRenderServiceAccessImpl.MARKER_GROUND_OFFSET;
        heightCache.set(key, h);
      }
      return h;
    };

    // PolygonMeshBuilder lays the mesh out in the XZ plane (Vector2.x -> x,
    // Vector2.y -> z), so local x/z already equal world x/z.
    const tris: MarkerPoint2D[][] = [];
    for (let i = 0; i < baseIndices.length; i += 3) {
      const p = (k: number) => new Vector2(basePositions[baseIndices[i + k] * 3], basePositions[baseIndices[i + k] * 3 + 2]);
      subdivideTriangle(p(0), p(1), p(2), tris, drapeHeight);
    }

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    tris.forEach(tri => tri.forEach(point => {
      indices.push(positions.length / 3);
      positions.push(point.x, drapeHeight(point.x, point.y), point.y);
      // World-meter UVs: the hex/foam material expects vUv in meters.
      uvs.push(point.x, point.y);
    }));

    const mesh = new Mesh("Place marker", this.scene);
    const vertexData = new VertexData();
    vertexData.positions = positions;
    vertexData.indices = indices;
    vertexData.uvs = uvs;
    vertexData.applyToMesh(mesh);
    mesh.isPickable = false;
    return mesh;
  }

  public onViewFieldChanged() {
    if (this.gwtAngularService.gwtAngularFacade.inputService === undefined) {
      return;
    }
    try {

      this.viewField = this.setupViewField()
      this.gwtAngularService.gwtAngularFacade.inputService.onViewFieldChanged(
        this.viewField.getBottomLeft().getX(), this.viewField.getBottomLeft().getY(),
        this.viewField.getBottomRight().getX(), this.viewField.getBottomRight().getY(),
        this.viewField.getTopRight().getX(), this.viewField.getTopRight().getY(),
        this.viewField.getTopLeft().getX(), this.viewField.getTopLeft().getY(),
      );

      // One listener at a time. The catch below would otherwise swallow the whole round: a
      // listener that throws ends the forEach, and every listener registered after it is skipped -
      // on every camera move, for as long as the throwing one keeps throwing. That is how a tip
      // task holding a dead actor stopped the quest markers from updating on PROD.
      this.viewFieldListeners.forEach(viewFieldListener => {
        try {
          viewFieldListener.onViewFieldChanged(this.viewField!);
        } catch (error) {
          console.error('View field listener failed', error);
        }
      });
    } catch (error) {
      console.error(error);
    }
  }

  private setupZeroLevelPosition(
    ndcX: number,
    ndcY: number,
    invertCameraViewProj:
    Matrix): Vector3 {
    let worldNearPosition = Vector3.TransformCoordinates(new Vector3(ndcX, ndcY, -1), invertCameraViewProj);
    let direction = worldNearPosition.subtract(this.camera.position).normalize();
    const distanceToNullLevel = -this.camera.position.y / direction.y;
    return this.camera.position.add(direction.multiplyByFloats(distanceToNullLevel, distanceToNullLevel, distanceToNullLevel));
  }

  private setupTerrainLevelPosition(
    ndcX: number,
    ndcY: number,
    invertCameraViewProj: Matrix,
    terrainHeight: number
  ): Vector3 {
    const worldNearPosition = Vector3.TransformCoordinates(new Vector3(ndcX, ndcY, -1), invertCameraViewProj);
    const direction = worldNearPosition.subtract(this.camera.position).normalize();
    const distanceToTerrainLevel = (terrainHeight - this.camera.position.y) / direction.y;
    return this.camera.position.add(
      direction.multiplyByFloats(distanceToTerrainLevel, distanceToTerrainLevel, distanceToTerrainLevel)
    );
  }

  /**
   * Where a ray from the camera meets the ground, read off the height maps of the loaded tiles.
   * <p>
   * This was five scene.pickWithRay per view field - one per corner and the centre - and the view
   * field is set up in every frame the camera moves. Measured while scrolling with the arrow keys
   * (2026-11-08, RTX 4070 desktop): 9.8 ms of a 17 ms frame, against 2.4 ms for the whole rendering;
   * the frame rate fell from 240 to an uneven 30-60. On integrated graphics with a slower CPU that
   * is the "extremely jerky" scrolling. The height map gives the same surface the camera height
   * already follows (getCameraTerrainHeightAt) for the cost of a few array reads.
   * <p>
   * The ray is cut with the plane at the ground height found at the previous cut, a few times over:
   * the RTS camera looks down steeply enough for that to settle within a few steps, and the view
   * field is a culling area, not a click - a metre off at a cliff edge changes nothing. Undefined,
   * like a pick that missed, where no built tile lies under the ray; the caller then falls back to
   * zero level.
   */
  private setupTerrainPosition(direction: Vector3): Vector3 | undefined {
    const origin = this.camera.position;
    if (!(direction.y < 0)) {
      return undefined;
    }
    let height = this.centerTerrainHeight ?? 0;
    for (let step = 0; step < BabylonRenderServiceAccessImpl.VIEW_FIELD_HEIGHT_STEPS; step++) {
      const distance = (height - origin.y) / direction.y;
      if (!(distance > 0 && distance <= BabylonRenderServiceAccessImpl.VIEW_FIELD_MAX_RAY)) {
        return undefined;
      }
      const x = origin.x + direction.x * distance;
      const z = origin.z + direction.z * distance;
      const ground = this.getCameraTerrainHeightAt(x, z);
      if (ground === null) {
        return undefined;
      }
      if (Math.abs(ground - height) < 0.05 || step === BabylonRenderServiceAccessImpl.VIEW_FIELD_HEIGHT_STEPS - 1) {
        return new Vector3(x, ground, z);
      }
      height = ground;
    }
    return undefined;
  }

  /**
   * The ray through a screen point, as the view field may use it.
   *
   * A corner ray that is nearly level meets the ground arbitrarily far away, and one that points
   * above the horizon meets it behind the camera. The RTS camera never looks that flat, but a
   * Director shot does: an orbit lowering towards the water pushed the top corners out by
   * kilometres, the terrain streamed hundreds of tiles and the page froze; a portrait take, whose
   * top edge looks above the horizon from the first frame, folded the view field back behind the
   * camera and left the upper half of the picture without ground. So the ray is treated as
   * looking at least VIEW_FIELD_MIN_DOWN_ANGLE down.
   */
  private setupViewFieldDirection(ndcX: number, ndcY: number, invertCameraViewProj: Matrix): Vector3 {
    const worldNearPosition = Vector3.TransformCoordinates(new Vector3(ndcX, ndcY, -1), invertCameraViewProj);
    const direction = worldNearPosition.subtract(this.camera.position).normalize();
    const horizontal = Math.hypot(direction.x, direction.z);
    const minDown = horizontal * Math.tan(BabylonRenderServiceAccessImpl.VIEW_FIELD_MIN_DOWN_ANGLE);
    if (direction.y > -minDown) {
      direction.y = -minDown;
      direction.normalize();
    }
    return direction;
  }

  /** Where the ray meets the plane at the given height, but never farther than the camera draws. */
  private setupViewFieldPlanePosition(direction: Vector3, height: number): Vector3 {
    let distance = (height - this.camera.position.y) / direction.y;
    if (!(distance > 0)) {
      // The camera is below that plane (it never is above ground it follows); take zero level.
      distance = -this.camera.position.y / direction.y;
    }
    return this.camera.position.add(direction.scale(Math.min(distance, this.camera.maxZ)));
  }

  private setupViewField(): ViewField {
    // make sure the transformation matrix we get when calling 'getTransformationMatrix()' is calculated with an up to date view matrix
    // getViewMatrix() forces recalculation of the camera view matrix
    this.camera.getViewMatrix();

    let invertCameraViewProj = Matrix.Invert(this.camera.getTransformationMatrix());

    const directions = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]
      .map(([ndcX, ndcY]) => this.setupViewFieldDirection(ndcX, ndcY, invertCameraViewProj));

    // Each corner on its own: a ray that finds no loaded tile (off the map edge, or a tile not built
    // yet) falls back alone, the others keep the ground they found. It used to drop all five to zero
    // level together, and on high ground that pushes the whole field away from the camera: on the
    // Badger's hill (50 m, 100 m from the west edge of the map) the left corners looked past the edge
    // at a certain zoom, the field slid off the near half of the screen, the server stopped sending
    // the units standing there and they vanished until the zoom changed again (2026-11-17).
    // The fallback plane: the ground at the view centre for the near (bottom) corners, so they stay
    // close; whichever of that and zero level lies farther for the far (top) corners, so the field
    // covers at least what is shown. A field a little too large only costs a few more items.
    const centreHeight = this.centerTerrainHeight ?? 0;
    const [bottomLeft, bottomRight, topRight, topLeft, screenCenter] = directions.map((direction, index) => {
      const onTerrain = this.setupTerrainPosition(direction);
      if (onTerrain) {
        return onTerrain;
      }
      const far = index === 2 || index === 3;
      return this.setupViewFieldPlanePosition(direction, far ? Math.min(centreHeight, 0) : centreHeight);
    });

    if (![bottomLeft, bottomRight, topRight, topLeft, screenCenter].every(corner => this.isValidVector3(corner))) {
      // A corner ray diverges when zooming out far enough that the top screen edge looks past the
      // horizon: setupTerrainPosition misses the terrain and the zero-level fallback runs off to
      // infinity/NaN. The old code answered with a 1x1 view field at the map origin, whose AABB
      // culled every unit server-side -> all units briefly vanished while zooming. Keep the last
      // good view field instead so a single bad frame never nukes visibility.
      console.warn("setupViewField() produced a non-finite corner; keeping previous view field");
      if (this.viewField) {
        return this.viewField;
      }
      return new ViewField(
        new Vector3(0, 0, 0),
        new Vector3(1, 0, 0),
        new Vector3(1, 0, 1),
        new Vector3(0, 0, 1),
        new Vector3(0.5, 0, 0.5));
    }
    this.gwtAngularService.gwtAngularFacade.inputService.onViewFieldChanged(
      bottomLeft.x, bottomLeft.z,
      bottomRight.x, bottomRight.z,
      topRight.x, topRight.z,
      topLeft.x, topLeft.z
    );

    return new ViewField(bottomLeft, bottomRight, topRight, topLeft, screenCenter);
  }

  public setupMeshPickPoint(): PickingInfo {
    return this.scene.pick(this.scene.pointerX, this.scene.pointerY);
  }

  /**
   * The normal of what a unit stands on at (x, z), as setupTerrainPickPointFromPosition and
   * PickingInfo.getNormal(true) found it, null where it found nothing: a bot-ground plate's own
   * normal on a plate, the ground's otherwise. The ground is read from the tile's heights and vertex
   * normals (BabylonTerrainTileImpl.groundAt) instead of a ray through every triangle of its mesh,
   * which cost a Pixel 7 25-45 ms of every tick while units drove. Only where a plate may lie is
   * there still a ray, and it is tested against the plates alone - a few boxes, not a whole ground.
   */
  public terrainNormalAt(x: number, z: number): Vector3 | null {
    let ground: { height: number, normal: Vector3 } | null = null;
    let botGround = false;
    for (const tile of this.loadedTerrainTiles) {
      if (!ground) {
        ground = tile.groundAt(x, z);
      }
      if (!botGround && tile.mayHaveBotGroundAt(x, z)) {
        botGround = true;
      }
    }
    if (botGround) {
      const ray = new Ray(new Vector3(x, 100, z), new Vector3(0, -1, 0), 1000);
      const plate = this.scene.pickWithRay(ray, (mesh: AbstractMesh) =>
        BabylonRenderServiceAccessImpl.getRazarionMetadata(mesh)?.type == RazarionMetadataType.BOT_GROUND);
      // The nearer of the two is what the ray through both found first.
      if (plate?.hit && plate.pickedPoint && (!ground || plate.pickedPoint.y >= ground.height)) {
        const metadata = plate.pickedMesh && BabylonRenderServiceAccessImpl.getRazarionMetadata(plate.pickedMesh);
        return metadata?.botGroundNorm ?? plate.getNormal(true);
      }
    }
    return ground ? ground.normal : null;
  }

  public setupTerrainPickPointFromPosition(position: DecimalPosition): Nullable<PickingInfo> {
    let ray = new Ray(new Vector3(position.getX(), 100, position.getY()), new Vector3(0, -1, 0), 1000);

    return this.scene.pickWithRay(ray,
      (mesh: AbstractMesh) => {
        let razarionMetadata = BabylonRenderServiceAccessImpl.getRazarionMetadata(mesh);
        if (!razarionMetadata) {
          return false;
        }
        return razarionMetadata.type == RazarionMetadataType.GROUND || razarionMetadata.type == RazarionMetadataType.BOT_GROUND;
      }
    );
  }

  /**
   * Drives the camera height so the mouse-wheel zoom (`cameraTerrainDistance`) is the vertical
   * distance to the terrain at the CENTRE of the view. Run every frame.
   *
   * The view-centre ground point is found by projecting the camera's forward ray onto the ground
   * using the FIXED camera pitch — deliberately NOT via the current camera.y. Deriving the centre
   * from camera.y would create positive feedback on slopes (higher camera looks further uphill →
   * higher target → higher camera → runaway); projecting with the fixed pitch makes the reference
   * depend only on the panned x/z, so it's stable on any slope.
   *
   * A secondary clamp keeps the camera from clipping a peak sitting directly beneath it (which can
   * be higher than the view-centre terrain), independent of zoom.
   */
  private updateCameraHeight(): void {
    const MIN_CLEARANCE = 5;
    const forward = this.camera.getDirection(Vector3.Forward());
    let targetY: number;
    if (forward.y < -0.05) {
      // Horizontal distance from camera to where a ray at the fixed pitch, dropped cameraTerrainDistance
      // in height, meets the ground: (distance / |forward.y|) along the forward direction.
      const horizScale = this.cameraTerrainDistance / -forward.y;
      const centerX = this.camera.position.x + forward.x * horizScale;
      const centerZ = this.camera.position.z + forward.z * horizScale;
      const centerTerrain = this.getCameraTerrainHeightAt(centerX, centerZ);
      this.centerTerrainHeight = centerTerrain ?? 0;
      targetY = this.centerTerrainHeight + this.cameraTerrainDistance;
    } else {
      // Camera looking (near-)horizontal — no meaningful view-centre ground point.
      targetY = this.cameraTerrainDistance;
    }
    const underCamera = this.getCameraTerrainHeightAt(this.camera.position.x, this.camera.position.z);
    if (underCamera !== null) {
      targetY = Math.max(targetY, underCamera + MIN_CLEARANCE);
    }
    this.camera.position.y = targetY;
  }

  /**
   * Ground and water height for the camera, read off the tiles instead of picked: updateCameraHeight
   * asks twice a frame, and the pick runs a ray through every triangle of the tile's ground mesh -
   * 21 % of the main thread on a Pixel 7 once the mesh came in two sub meshes instead of hundreds
   * (2026-10-12). Same surface as the pick, but bot-ground plates do not count: the camera keeps its
   * height over a base instead of stepping up onto the plates.
   */
  private getCameraTerrainHeightAt(x: number, z: number): number | null {
    for (const tile of this.loadedTerrainTiles) {
      const height = tile.surfaceHeightAt(x, z);
      if (height !== null) {
        return height;
      }
    }
    return null;
  }

  public getTerrainHeightAt(x: number, z: number): number | null {
    const ray = new Ray(new Vector3(x, 100, z), new Vector3(0, -1, 0), 1000);
    const pickInfo = this.scene.pickWithRay(ray,
      (mesh: AbstractMesh) => {
        const razarionMetadata = BabylonRenderServiceAccessImpl.getRazarionMetadata(mesh);
        if (!razarionMetadata) {
          return false;
        }
        return razarionMetadata.type == RazarionMetadataType.GROUND || razarionMetadata.type == RazarionMetadataType.BOT_GROUND;
      }
    );
    if (pickInfo?.pickedPoint) {
      return pickInfo.pickedPoint.y;
    }
    return null;
  }

  public pickGroundMeshOnly(position: DecimalPosition): Nullable<PickingInfo> {
    const ray = new Ray(new Vector3(position.getX(), 100, position.getY()), new Vector3(0, -1, 0), 1000);
    return this.scene.pickWithRay(ray,
      (mesh: AbstractMesh) => {
        if (mesh.name === "Water" || mesh.name === "Whitecaps") {
          return false;
        }
        const razarionMetadata = BabylonRenderServiceAccessImpl.getRazarionMetadata(mesh);
        if (!razarionMetadata) {
          return false;
        }
        return razarionMetadata.type == RazarionMetadataType.GROUND || razarionMetadata.type == RazarionMetadataType.BOT_GROUND;
      }
    );
  }

  /**
   * The ground under a canvas point, by default the one the pointer is on. The item placer asks for
   * another point while a building is being dragged: what has to stay under the finger is the
   * building, and the finger may be holding it by its hint bubble a hundred pixels away.
   */
  public setupTerrainPickPoint(canvasX: number = this.scene.pointerX,
                               canvasY: number = this.scene.pointerY): PickingInfo {
    return this.scene.pick(canvasX, canvasY, (mesh: AbstractMesh) => {
      let razarionMetadata = BabylonRenderServiceAccessImpl.getRazarionMetadata(mesh);
      if (!razarionMetadata) {
        return false;
      }
      return razarionMetadata.type == RazarionMetadataType.GROUND || razarionMetadata.type == RazarionMetadataType.BOT_GROUND;
    });
  }

  /**
   * Switches the move cursor to its no-go variant while the pointer sits over terrain the selected
   * units cannot enter - blocking terrain objects (trees, rocks) and walls/steep slopes.
   *
   * Deliberately NOT built on per-mesh ActionManagers: TerrainObjects are hardware instances, and
   * Babylon's pointerMovePredicate admits every mesh carrying an ActionManager to the pick it runs
   * on EVERY pointer move - with ~1500 tree instances that collapses the framerate on mouse motion,
   * which is why the old hover cursor was dropped. Here the pick is throttled to
   * {@link TERRAIN_CURSOR_THROTTLE_MS} instead of running per event, and the terrain verdict comes
   * from the worker-computed TerrainType ordinals rather than from mesh geometry.
   */
  /**
   * The resource, box or base item whose footprint covers this ground point, nearest first, or null.
   * <p>
   * Items and terrain are picked by two independent mechanisms - an item reacts through its own
   * ActionManager, the ground through the scene handler - and nothing arbitrates between them. A
   * ray that slips past a resource's silhouette lands on the ground underneath it, which is ground
   * the resource occupies. Asking geometrically instead of relying on the ray is what lets the
   * ground inside a footprint behave like the item standing on it.
   * <p>
   * Linear scans are deliberate: both lists hold only what is streamed into the scene, tens of
   * entries, and this runs once per click and at most once per cursor throttle window.
   */
  /**
   * The item a finger meant when it landed on the ground next to it: the nearest own unit, or the
   * nearest item the selection can act on, within {@link TOUCH_SLOP_CSS_PX} on screen.
   * <p>
   * A unit on a phone is a few millimetres across, and a tap that misses its mesh by one used to
   * go to the ground - a move order for the selection, or nothing. Units standing close together
   * were hard to select at all (phone test, 2026-09-25). Nearest on screen, not on the ground, so
   * the camera's tilt does not make units at the far edge easier to hit than the near ones.
   * <p>
   * For the mouse only the enemies the selection can attack and the boxes it can pick up count, within
   * {@link MOUSE_SLOP_CSS_PX}: a mouse hits everything else well enough, and the ground beside
   * the own units has to stay ground.
   */
  private findItemNearTap(pointerX: number, pointerY: number, mouse = false): BabylonItemImpl | null {
    const canvas = this.scene.getEngine().getRenderingCanvas();
    const renderPerCss = canvas && canvas.clientWidth > 0 ? this.scene.getEngine().getRenderWidth() / canvas.clientWidth : 1;
    const tapX = pointerX * renderPerCss;
    const tapY = pointerY * renderPerCss;
    const slop = (mouse ? BabylonRenderServiceAccessImpl.MOUSE_SLOP_CSS_PX
      : BabylonRenderServiceAccessImpl.TOUCH_SLOP_CSS_PX) * renderPerCss;
    const enemySlop = (mouse ? BabylonRenderServiceAccessImpl.MOUSE_SLOP_CSS_PX
      : BabylonRenderServiceAccessImpl.TOUCH_SLOP_ENEMY_CSS_PX) * renderPerCss;
    const mouseReach = BabylonRenderServiceAccessImpl.MOUSE_SLOP_REACH_CSS_PX * renderPerCss;
    let best: BabylonItemImpl | null = null;
    // Distance relative to the item's own slop, so an enemy and an own unit compete fairly.
    let bestScore = 1;
    // With nothing of one's own selected a tap can only select, so anything may be meant - also
    // the Tesla a player wants to look at before sending units (phone test, 2026-11-19).
    const onlySelecting = !this.tsSelectionService.hasOwnSelection();
    const consider = (item: BabylonItemImpl) => {
      const position = item.getPosition();
      if (!position) {
        return;
      }
      const diplomacy = GwtHelper.gwtIssueStringEnum(item.diplomacy, Diplomacy);
      const own = diplomacy === Diplomacy.OWN;
      if (mouse) {
        // Asked on every cursor check too, so the far ones go before their model is measured.
        const foot = diplomacy === Diplomacy.ENEMY || diplomacy === Diplomacy.BOX
          ? this.projectWorldToScreen(new Vector3(position.getX(), position.getZ(), position.getY())) : null;
        if (!foot || Math.hypot(foot.x - tapX, foot.y - tapY) > mouseReach || !this.actionCursorFor(item)) {
          return;
        }
      } else if (!own && !onlySelecting && !this.actionCursorFor(item)) {
        return;
      }
      const distanceSq = this.tapDistanceSq(item, tapX, tapY);
      if (distanceSq === null) {
        return;
      }
      const itemSlop = diplomacy === Diplomacy.ENEMY ? enemySlop : slop;
      const score = distanceSq / (itemSlop * itemSlop);
      if (score <= bestScore) {
        bestScore = score;
        best = item;
      }
    };
    this.babylonBaseItems.forEach(consider);
    if (!mouse) {
      this.babylonResourceItems.forEach(consider);
    }
    this.babylonBoxItems.forEach(consider);
    return best;
  }

  /**
   * Squared screen distance, in render pixels, from a tap to the item's upright axis - the line
   * from its foot to the top of its model - or null when the item is not on screen.
   * <p>
   * Measured to the foot alone, a tall thin item could only be hit near the ground: a tap on the
   * upper half of a Tesla that slipped between the bars reached the ground far behind it, well
   * beyond the slop of the foot. The foot also stands at the item's own height now rather than at
   * the height of the screen centre, which put items on a hill off by the difference.
   */
  private tapDistanceSq(item: BabylonItemImpl, tapX: number, tapY: number): number | null {
    const position = item.getPosition();
    if (!position) {
      return null;
    }
    let footY = position.getZ();
    let topY = footY;
    try {
      const bounds = item.getContainer().getHierarchyBoundingVectors(true);
      if (Number.isFinite(bounds.min.y) && Number.isFinite(bounds.max.y) && bounds.max.y > bounds.min.y) {
        footY = bounds.min.y;
        topY = bounds.max.y;
      }
    } catch (e) {
      // No model yet: the foot alone, as before.
    }
    const foot = this.projectWorldToScreen(new Vector3(position.getX(), footY, position.getY()));
    const top = topY > footY ? this.projectWorldToScreen(new Vector3(position.getX(), topY, position.getY())) : null;
    if (!foot && !top) {
      return null;
    }
    if (!foot || !top) {
      const point = (foot ?? top)!;
      return (point.x - tapX) ** 2 + (point.y - tapY) ** 2;
    }
    const sx = top.x - foot.x;
    const sy = top.y - foot.y;
    const lengthSq = sx * sx + sy * sy;
    const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((tapX - foot.x) * sx + (tapY - foot.y) * sy) / lengthSq)) : 0;
    const px = foot.x + t * sx;
    const py = foot.y + t * sy;
    // From the item's edge, not its middle: "next to it" is next to what the player sees. A phone
    // test (2026-11-19) logged half of the taps meant for a harvester or a factory at 28-38 px from
    // the axis - outside the slop, though right beside a model that is itself 30-40 px wide.
    // Only half of it, though: measured from the full edge the slop swallowed the ground around a
    // unit, and a move next to one needed a tap far away (same test, second round).
    const axisDistance = Math.max(0, Math.sqrt((px - tapX) ** 2 + (py - tapY) ** 2) - 0.5 * this.screenRadius(item, position, footY, foot));
    return axisDistance * axisDistance;
  }

  /** The item's radius as it appears on screen at its foot, in render pixels; 0 if unknown. */
  private screenRadius(item: BabylonItemImpl, position: { getX(): number, getY(): number }, footY: number, foot: { x: number, y: number }): number {
    let radius = 0;
    try {
      radius = item.getRadius() ?? 0;
    } catch (e) {
      return 0;
    }
    if (!(radius > 0)) {
      return 0;
    }
    // Sideways on screen: the camera looks along z, so a step along x is not foreshortened.
    const side = this.projectWorldToScreen(new Vector3(position.getX() + radius, footY, position.getY()));
    return side ? Math.hypot(side.x - foot.x, side.y - foot.y) : 0;
  }

  /** A world point in render pixels, or null when it is behind the camera or off the canvas. */
  private projectWorldToScreen(point: Vector3): { x: number, y: number } | null {
    const engine = this.scene.getEngine();
    const width = engine.getRenderWidth();
    const height = engine.getRenderHeight();
    const camera = this.scene.activeCamera;
    if (!camera || width <= 0 || height <= 0) {
      return null;
    }
    const projected = Vector3.Project(point, Matrix.Identity(), this.scene.getTransformMatrix(),
      camera.viewport.toGlobal(width, height));
    if (projected.z <= 0 || projected.z >= 1
      || projected.x < 0 || projected.x > width || projected.y < 0 || projected.y > height) {
      return null;
    }
    return {x: projected.x, y: projected.y};
  }

  /** The item one of whose meshes this is, or null - see fireTerrainClick for why that is asked. */
  private findItemOwningMesh(mesh: AbstractMesh | null | undefined): BabylonItemImpl | null {
    if (!mesh || !mesh.actionManager) {
      return null;
    }
    return this.babylonBaseItems.find(item => item.ownsMesh(mesh))
      ?? this.babylonResourceItems.find(item => item.ownsMesh(mesh))
      ?? this.babylonBoxItems.find(item => item.ownsMesh(mesh))
      ?? null;
  }

  /** Still streamed in: between the press and the delayed click the item may have died or scrolled away. */
  private isItemInScene(item: BabylonItemImpl): boolean {
    return this.babylonBaseItems.includes(item as BabylonBaseItemImpl)
      || this.babylonResourceItems.includes(item as BabylonResourceItemImpl)
      || this.babylonBoxItems.includes(item as BabylonBoxItemImpl);
  }

  private findActionableItemUnderGroundPoint(x: number, z: number): BabylonItemImpl | null {
    let best: BabylonItemImpl | null = null;
    let bestDistanceSq = Number.POSITIVE_INFINITY;
    const consider = (item: BabylonItemImpl) => {
      const position = item.getPosition();
      if (!position) {
        return;
      }
      const radius = item.getRadius();
      const dx = position.getX() - x;
      const dz = position.getY() - z;
      const distanceSq = dx * dx + dz * dz;
      // Nearest wins, so overlapping footprints resolve to the one actually clicked rather than to
      // whichever happens to sit earlier in the list.
      if (distanceSq <= radius * radius && distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        best = item;
      }
    };
    this.babylonResourceItems.forEach(consider);
    this.babylonBoxItems.forEach(consider);
    this.babylonBaseItems.forEach(consider);
    return best;
  }

  /**
   * The cursor this item deserves given the current selection, or null when the selection cannot
   * act on it. Deliberately the same questions, in the same order, that the item's own
   * itemCursorTypeHandler asks when setting ActionManager.hoverCursor - the ground inside a
   * footprint has to promise exactly what the mesh promises, or the OR would be a lie.
   * <p>
   * Selecting is not an action. An own item the selection can neither load nor finalize returns
   * null, so clicking the ground beside your own buildings still moves there instead of quietly
   * re-selecting the building.
   */
  private actionCursorFor(item: BabylonItemImpl): string | null {
    const diplomacy = GwtHelper.gwtIssueStringEnum(item.diplomacy, Diplomacy);
    if (diplomacy === Diplomacy.OWN) {
      if (this.tsSelectionService.canContain(item as any)) {
        return BabylonRenderServiceAccessImpl.LOAD_CURSOR;
      }
      if (this.tsSelectionService.canBeFinalizeBuild(item as any)) {
        return BabylonRenderServiceAccessImpl.FINALIZE_BUILD_CURSOR;
      }
      return null;
    }
    if (diplomacy === Diplomacy.RESOURCE) {
      return this.harvesterSelected ? BabylonRenderServiceAccessImpl.COLLECT_CURSOR : null;
    }
    if (diplomacy === Diplomacy.BOX) {
      return this.moveCursorActive ? BabylonRenderServiceAccessImpl.PICK_CURSOR : null;
    }
    if (diplomacy === Diplomacy.ENEMY) {
      // Left out until 2026-11-19, so a finger that missed an enemy by a hair - or hit the ground
      // between the bars of a Tesla - sent a move instead of the attack: phone test, quest 379
      // "Destroy 1 Tower", four Vipers, ORDER kind=move, and the attack tip stayed up.
      const typeId = (item as BabylonBaseItemImpl).getBaseItemType?.()?.getId();
      return typeId != null && this.tsSelectionService.getAttackerIds(typeId).length > 0
        ? BabylonRenderServiceAccessImpl.ATTACK_CURSOR : null;
    }
    return null;
  }

  private updateTerrainCursor(): void {
    if (!this.moveCursorActive) {
      return;
    }
    const now = Date.now();
    if (now - this.lastTerrainCursorCheck < BabylonRenderServiceAccessImpl.TERRAIN_CURSOR_THROTTLE_MS) {
      return;
    }
    this.lastTerrainCursorCheck = now;
    const cursor = this.terrainCursorUnderPointer();
    if (cursor === null) {
      // An item mesh is hovered and its own ActionManager.hoverCursor owns the cursor. Writing
      // anything here - even the value it already has - can land on top of it, because
      // applyTerrainCursor's meshUnderPointer guard only holds once Babylon has resolved the new
      // mesh, and on a 60 ms throttle this check regularly fires inside that gap.
      return;
    }
    this.applyTerrainCursor(cursor);
  }

  /**
   * Which cursor the ground under the pointer deserves, or null for "not mine - an item owns it".
   * <p>
   * The two halves are an OR, not a replacement. Hovering an item's mesh keeps that item's own
   * hoverCursor; hovering the ground inside its footprint shows the same action here. Both then
   * mean the same thing to the player, and both do the same thing on click.
   * <p>
   * One pick for the whole decision. This path already costs a scene pick plus Babylon's own hover
   * resolution on every pointer move; a second pick for the footprint test would raise that by half
   * for nothing, since the same PickingInfo answers both questions.
   */
  private terrainCursorUnderPointer(): string | null {
    // Exactly the pick the click uses (scene.onPointerDown), so cursor and click can never
    // disagree: picking the ground alone would report the terrain BEHIND a tree - free ground, on
    // which the click is nevertheless swallowed because the topmost mesh is the tree.
    const pickInfo = this.setupMeshPickPoint();
    if (!pickInfo.hit || !pickInfo.pickedMesh || !pickInfo.pickedPoint) {
      return BabylonRenderServiceAccessImpl.GO_CURSOR;
    }
    const metadataNode = BabylonRenderServiceAccessImpl.findRazarionMetadataNode(pickInfo.pickedMesh);
    const metadata = metadataNode ? BabylonRenderServiceAccessImpl.getRazarionMetadata(metadataNode) : undefined;
    if (!metadata) {
      // Items carry no Razarion metadata - only the ground and terrain objects do. Measured: the
      // meshes of a unit or building all report NONE. So "no metadata" IS the item case, and the
      // item's own ActionManager.hoverCursor (finalize-build, load, attack, collect) owns the
      // cursor. Hands off entirely; see the null branch in updateTerrainCursor.
      //
      // The type check below used to carry this, which made it dead code: it can only be reached
      // with a metadata object in hand, and an item never has one.
      return null;
    }
    if (metadata.type === RazarionMetadataType.TERRAIN_OBJECT) {
      return BabylonRenderServiceAccessImpl.GO_NO_CURSOR;
    }
    if (metadata.type !== RazarionMetadataType.GROUND && metadata.type !== RazarionMetadataType.BOT_GROUND) {
      return null;
    }
    const actionable = this.findActionableItemUnderGroundPoint(pickInfo.pickedPoint.x, pickInfo.pickedPoint.z);
    const actionCursor = actionable ? this.actionCursorFor(actionable) : null;
    if (actionCursor) {
      return actionCursor;
    }
    const nearby = this.findItemNearTap(this.scene.pointerX, this.scene.pointerY, true);
    if (nearby) {
      return this.actionCursorFor(nearby);
    }
    return this.isGroundPointBlocked(pickInfo.pickedPoint.x, pickInfo.pickedPoint.z)
      ? BabylonRenderServiceAccessImpl.GO_NO_CURSOR
      : BabylonRenderServiceAccessImpl.GO_CURSOR;
  }

  /** Whether the terrain itself refuses this ground point. The caller has already resolved the pick. */
  private isGroundPointBlocked(pickedX: number, pickedZ: number): boolean {
    // Absent in the mock facade (gwtMock / studio), which drives this same renderer.
    if (!this.gwtAngularService.gwtAngularFacade.terrainUiService) {
      return false;
    }
    const x = pickedX;
    const y = pickedZ;
    const tileX = Math.floor(x / BabylonTerrainTileImpl.NODE_X_COUNT);
    const tileY = Math.floor(y / BabylonTerrainTileImpl.NODE_Y_COUNT);
    const tileKey = `${tileX}_${tileY}`;
    if (!this.ordinalTilesReady.has(tileKey)) {
      this.requestTerrainTypeOrdinals(tileX, tileY, tileKey);
      // Until the worker ordinals arrive, getTerrainType() falls back to the client-side analyzer,
      // which knows nothing about terrain objects and reports BLOCKED along tile borders. Never
      // claim a no-go from that - show the plain go cursor instead.
      return false;
    }
    const terrainType = GwtHelper.gwtIssueStringEnum(
      this.gwtAngularService.gwtAngularFacade.terrainUiService.getTerrainType(x, y),
      TerrainType);
    // BLOCKED only. WATER is not a no-go by itself - whether it is depends on the locomotion of the
    // selected units, which SelectionInfo does not carry.
    return terrainType === TerrainType.BLOCKED;
  }

  /**
   * Pulls the TerrainType ordinals of one tile from the worker, once. The pointer is only ever over
   * a single tile, so this stays a handful of tiles per session instead of one request per loaded
   * tile.
   */
  private requestTerrainTypeOrdinals(tileX: number, tileY: number, tileKey: string): void {
    if (this.ordinalTilesRequested.has(tileKey)) {
      return;
    }
    this.ordinalTilesRequested.add(tileKey);
    this.gwtAngularService.gwtAngularFacade.terrainUiService.requestTerrainTypeOrdinals(tileX, tileY, () => {
      this.ordinalTilesReady.add(tileKey);
      // The pointer is most likely still over this tile - re-evaluate without waiting for the
      // throttle window.
      this.lastTerrainCursorCheck = 0;
      this.updateTerrainCursor();
    });
  }

  private applyTerrainCursor(cursor: string): void {
    if (this.terrainCursor === cursor) {
      return;
    }
    this.terrainCursor = cursor;
    this.scene.defaultCursor = cursor;
    // Babylon writes the canvas cursor BEFORE it invokes scene.onPointerMove, so updating only
    // scene.defaultCursor would apply one pointer event late. Write the canvas too - but not while
    // an item is hovered, where its own ActionManager.hoverCursor (attack, collect, ...) owns it.
    if (!this.scene.meshUnderPointer) {
      this.canvas.style.cursor = cursor;
    }
  }

  public setupPointerZeroLevelPosition(): Vector3 {
    // Convert pointer position to NDC. The pointer counts CSS pixels, so it is measured against the
    // canvas, not the back buffer - the two differ as soon as the hardware scaling is not 1.
    const ndcX = (this.scene.pointerX / this.cssWidth()) * 2 - 1;
    const ndcY = 1 - (this.scene.pointerY / this.cssHeight()) * 2;
    this.camera.getViewMatrix();
    const invertCameraViewProj = Matrix.Invert(this.camera.getTransformationMatrix());
    return this.setupZeroLevelPosition(ndcX, ndcY, invertCameraViewProj);
  }

  public setupPickInfoFromNDC(ndcX: number, ndcY: number): PickingInfo {
    // scene.pick takes CSS pixels and applies the hardware scaling itself
    const x = (ndcX + 1) / 2 * this.cssWidth();
    const y = (1 - ndcY) / 2 * this.cssHeight();

    return this.scene.pick(x, y);
  }

  private cssWidth(): number {
    return this.engine.getRenderWidth() * this.engine.getHardwareScalingLevel();
  }

  private cssHeight(): number {
    return this.engine.getRenderHeight() * this.engine.getHardwareScalingLevel();
  }

  /**
   * Fewer pixels while the frames are too slow - see {@link AdaptiveResolution}. The director films
   * at the size it set itself and gets the start level back while it does.
   */
  private adaptResolution(): void {
    const adaptive = this.adaptiveResolution;
    if (!adaptive) {
      return;
    }
    try {
      if (this.directorActive) {
        if (adaptive.getLevel() !== adaptive.getBaseLevel()) {
          this.engine.setHardwareScalingLevel(adaptive.getBaseLevel());
          this.adaptiveResolution = new AdaptiveResolution(adaptive.getBaseLevel());
        }
        return;
      }
      const level = adaptive.onFrame(performance.now());
      // Below 40 fps the shadows go on their own, long before a resolution step would take them
      // (AdaptiveResolution.SHADOW_FRAME_MS). The step-up branch below stays for a session that
      // drops from fast to below 20 fps within two windows.
      const shadowsTooSlow = adaptive.takeShadowsOff();
      if ((shadowsTooSlow || (level !== null && level > adaptive.getBaseLevel())) && this.scene.shadowsEnabled) {
        // The first step up turns the shadows off instead of taking pixels away, and the frames are
        // judged afresh from there: only if they are still too slow does the resolution go down.
        // Not at the start and not on one bad window - see AdaptiveResolution.
        //
        // Measured on a Pixel 7 (2026-11-11, scene.render CPU time after placing the base): shadows
        // off 12.5 -> 8 ms, and at native resolution, where the GPU is the limit, 77 -> 90 fps. The
        // resolution step this replaces made the frames 22 % slower in the field, because it fires
        // when the base appears and the scene grows - fewer pixels do not help against that, a
        // missing shadow pass does (it walks every caster, all scenery included). Off for the rest
        // of the session: a picture that changes back and forth is worse than one without shadows.
        this.scene.shadowsEnabled = false;
        this.adaptiveResolution = new AdaptiveResolution(adaptive.getBaseLevel());
        console.warn(`[AdaptiveResolution] session=${(window as any).RAZ_gameSessionUuid ?? "-"} shadows=off`);
        return;
      }
      if (level !== null) {
        this.engine.setHardwareScalingLevel(level);
        // One line per change, beside the telemetry: which sessions it touched and how far
        console.warn(`[AdaptiveResolution] session=${(window as any).RAZ_gameSessionUuid ?? "-"} scaling=${level}`
          + (adaptive.isStopped() ? " reverted=no-gain" : ""));
      }
    } catch (e) {
      // Picture quality is never a reason for the render loop to stop
      this.adaptiveResolution = null;
    }
  }

  /**
   * Project a ground (game) position to screen pixel coordinates using the live camera transform.
   * Returns null if the point is behind the camera. Used by marquee selection so the picked set
   * matches the on-screen rectangle exactly: a world-space box built from the two drag corners
   * drifts under the tilted perspective camera (a screen rectangle maps to a ground trapezoid), so
   * units near the view edges fall outside it even though they look inside the drawn box.
   *
   * @param gameX game X (= Babylon world X)
   * @param gameY game Y (= Babylon world Z, ground plane)
   * @param gameZ game Z (= Babylon world Y, height)
   */
  public projectGroundPositionToScreen(gameX: number, gameY: number, gameZ: number): Vector2 | null {
    const world = new Vector3(gameX, gameZ, gameY);
    // getViewMatrix() also refreshes the cached transformation matrix used just below.
    const viewPosition = Vector3.TransformCoordinates(world, this.camera.getViewMatrix());
    if (viewPosition.z <= 0) {
      return null; // behind the camera — the perspective divide below would mirror it on-screen
    }
    const ndc = Vector3.TransformCoordinates(world, this.camera.getTransformationMatrix());
    const screenX = (ndc.x + 1) / 2 * this.engine.getRenderWidth();
    const screenY = (1 - ndc.y) / 2 * this.engine.getRenderHeight();
    return new Vector2(screenX, screenY);
  }

  showInspector() {
    void Promise.all([
      import("@babylonjs/core/Debug/debugLayer"),
      import("@babylonjs/inspector"),
      import("@babylonjs/node-editor"),
      import("@babylonjs/node-particle-editor")
    ]).then((_values) => {
      this.scene.debugLayer.show({enableClose: true, embedMode: true});
    });
  }

  /** A Razarion field is gone, in the picture or not. */
  onResourceDepleted(x: number, y: number, radius: number): void {
    this.depletedResources.add(x, y, radius, Date.now());
  }

  createBabylonResourceItem(id: number, resourceItemType: ResourceItemType): BabylonResourceItem {
    try {
      const item = new BabylonResourceItemImpl(id,
        resourceItemType,
        this,
        this.actionService,
        this.tsSelectionService,
        this.babylonModelService,
        this.uiConfigCollectionService,
        (permanent: boolean) => {
          this.babylonResourceItems = this.babylonResourceItems.filter(i => i !== item);
          if (permanent) {
            this.tsSelectionService.disposeOther(item.getId());
          } else {
            this.tsSelectionService.removeOther(item.getId());
          }
          // After the filter above, so a listener picking a replacement cannot pick this one again
          for (const listener of this.resourceRemovedListeners) {
            listener(item);
          }
        });
      this.babylonResourceItems.push(item);
      return item;
    } catch (error) {
      console.error(error);
      return BabylonResourceItemImpl.createDummy(id);
    }
  }

  /**
   * The beam of the start base, sent off when the deploy button is pressed. Waiting for the
   * server's spawn left the tap without an answer for a round trip (phone test 2026-12-24: "sobald
   * der Deploy-Knopf gedrückt wird, sollte etwas da sein"). The spawn that follows is not shown
   * again; if none follows (the server refused the spot) the beam goes out after MAX_HOLD_MS.
   */
  /**
   * The player's own deploy: beam and sound the moment the button is pressed. The sound came with the
   * server's spawn, a round trip later - and on the first deploy only after its download had started
   * then too (phone test 2026-12-28). startSpawn leaves both out for this spawn.
   */
  startDeployBeam(x: number, y: number, height: number, baseItemTypeId: number): void {
    this.deployBeam = {at: performance.now(), x, y};
    this.playSpawnEffect(x, y, height);
    const spawnAudioId = this.spawnAudioIdOf(baseItemTypeId);
    if (spawnAudioId != null) {
      this.babylonAudioService.playAudioAtPosition(spawnAudioId, new Vector3(x, height, y));
    }
  }

  /** Fetches the spawn sound of the unit the start placer deploys while the player still places it. */
  preloadSpawnAudio(baseItemTypeId: number): void {
    const spawnAudioId = this.spawnAudioIdOf(baseItemTypeId);
    if (spawnAudioId != null) {
      this.babylonAudioService.preloadAudio(spawnAudioId).catch(() => {
        // Played without the preload then, as before
      });
    }
  }

  private spawnAudioIdOf(baseItemTypeId: number): number | null {
    try {
      return this.gwtAngularService.gwtAngularFacade.itemTypeService?.getBaseItemTypeAngular(baseItemTypeId)?.getSpawnAudioId() ?? null;
    } catch (e) {
      return null;
    }
  }

  private playSpawnEffect(x: number, y: number, height: number): void {
    // The unit is there once an item that was not there before stands on the spot
    const before = new Set(this.babylonBaseItems.map(item => item.getId()));
    BabylonSpawnEffect.play(this.scene, new Vector3(x, height, y), () => this.babylonBaseItems.some(item => {
      if (before.has(item.getId())) {
        return false;
      }
      const position = item.getPosition();
      return !!position && Math.abs(position.getX() - x) < 3 && Math.abs(position.getY() - y) < 3;
    }), 0);
  }

  startSpawn(particleSystemId: number | null, spawnAudioId: number | null, x: number, y: number, z: number): void {
    // One spawn arrived twice on the phone (two startSpawn calls in the same millisecond, phone
    // test 2026-12-23) - the second one would only lay the same light over itself.
    const now = performance.now();
    if (this.lastSpawn && now - this.lastSpawn.at < 500
      && Math.abs(this.lastSpawn.x - x) < 0.5 && Math.abs(this.lastSpawn.y - y) < 0.5) {
      return;
    }
    this.lastSpawn = {at: now, x, y};
    // The player's own deploy has its beam since the button was pressed (startDeployBeam)
    const deployBeam = this.deployBeam;
    const ownDeploy = !!deployBeam && now - deployBeam.at < BabylonRenderServiceAccessImpl.DEPLOY_BEAM_WAIT_MS
      && Math.abs(deployBeam.x - x) < 8 && Math.abs(deployBeam.y - y) < 8;
    if (ownDeploy) {
      this.deployBeam = null;
    }
    if (particleSystemId != null && !ownDeploy) {
      // The item type's particle system only says THAT a spawn is shown; how it looks is
      // BabylonSpawnEffect, which replaced the node particle set "Spawn" (see there).
      this.playSpawnEffect(x, y, z);
    }
    if (spawnAudioId != null && !ownDeploy && this.isNearPicture(x, y, z)) {
      // Spatial: the server broadcasts every spawn on the planet (bot respawns, other players), so
      // a flat playAudio() rang out for spawns nobody could see.
      //
      // And only where the player can see it. Spatial alone still carried up to
      // SPATIAL_MAX_DISTANCE: a player whose Vipers stood next to a bot extractor kept hearing the
      // spawn of the bot's rage Tesla while looking elsewhere - the extractor bot steps up to a
      // Tesla after 5 kills and back down once nobody is in its realm, over and over (2026-11-13).
      // A spawn is something to watch; the sound belongs to the picture.
      this.babylonAudioService.playAudioAtPosition(spawnAudioId, new Vector3(x, z, y));
    }
  }

  /**
   * Whether this world point is in the picture or just outside it - a fifth of the picture on every
   * side, so a spawn at the edge, half of whose effect is on screen, is not cut off.
   */
  private isNearPicture(x: number, y: number, height: number): boolean {
    const engine = this.scene.getEngine();
    const width = engine.getRenderWidth();
    const pictureHeight = engine.getRenderHeight();
    const camera = this.scene.activeCamera;
    if (!camera || width <= 0 || pictureHeight <= 0) {
      return false;
    }
    const projected = Vector3.Project(new Vector3(x, height, y), Matrix.Identity(),
      this.scene.getTransformMatrix(), camera.viewport.toGlobal(width, pictureHeight));
    const marginX = width * BabylonRenderServiceAccessImpl.SPAWN_SOUND_PICTURE_MARGIN;
    const marginY = pictureHeight * BabylonRenderServiceAccessImpl.SPAWN_SOUND_PICTURE_MARGIN;
    return projected.z > 0 && projected.z < 1
      && projected.x >= -marginX && projected.x <= width + marginX
      && projected.y >= -marginY && projected.y <= pictureHeight + marginY;
  }

  createBabylonBoxItem(id: number, boxItemType: BoxItemType): BabylonBoxItem {
    try {
      const item = new BabylonBoxItemImpl(id,
        boxItemType,
        this,
        this.actionService,
        this.tsSelectionService,
        this.babylonModelService,
        this.uiConfigCollectionService,
        (permanent: boolean) => {
          this.babylonBoxItems = this.babylonBoxItems.filter(i => i !== item);
          if (permanent) {
            this.tsSelectionService.disposeOther(id);
          } else {
            this.tsSelectionService.removeOther(id);
          }
        });
      this.babylonBoxItems.push(item);
      return item;
    } catch (error) {
      console.error(error);
      return BabylonBoxItemImpl.createDummy(id);
    }
  }

  disposeOutOfViewItem(id: number): void {
    this.tsSelectionService.disposeItem(id);
    this.tsSelectionService.disposeOther(id);
  }

  createBaseItemPlacerPresenter(): BaseItemPlacerPresenter {
    this.baseItemPlacerPresenterImpl = new BaseItemPlacerPresenterImpl(this, this.babylonModelService, this.babylonAudioService);
    if (this.baseItemPlacerCallback) {
      this.baseItemPlacerPresenterImpl.setBaseItemPlacerCallback(this.baseItemPlacerCallback);
    }
    return this.baseItemPlacerPresenterImpl;
  }

  setBaseItemPlacerCallback(callback: ((event: BaseItemPlacerPresenterEvent) => void) | null) {
    this.baseItemPlacerCallback = callback;
    this.baseItemPlacerPresenterImpl.setBaseItemPlacerCallback(callback);
  }

  setEditorTerrainTileCreationCallback(callback: ((babylonTerrainTile: BabylonTerrainTileImpl) => undefined) | undefined) {
    this.editorTerrainTileCreationCallback = callback;
  }

  public static setRazarionMetadata(node: Node, razarionMetadata: RazarionMetadata) {
    if (!node.metadata) {
      node.metadata = {};
    }
    node.metadata.razarionMetadata = razarionMetadata;
  }

  public static setRazarionMetadataSimple(node: Node, razarionMetadataType: RazarionMetadataType, id: any, configId: any) {
    BabylonRenderServiceAccessImpl.setRazarionMetadata(node, new class implements RazarionMetadata {
      type = razarionMetadataType;
      id = GwtHelper.gwtIssueNumber(id);
      configId = GwtHelper.gwtIssueNumber(configId);
      editorHintTerrainObjectPosition = undefined;
      botGroundNorm = undefined;
    });
  }

  public static getRazarionMetadata(node: Node): RazarionMetadata | undefined {
    return node.metadata?.razarionMetadata;
  }

  public static findRazarionMetadataNode(node: Node): Node | null {
    if (node.metadata && node.metadata.razarionMetadata) {
      return node;
    }
    if (node.parent) {
      return BabylonRenderServiceAccessImpl.findRazarionMetadataNode(node.parent);
    } else {
      return null;
    }
  }

  addInterpolationListener(interpolationListener: BabylonBaseItemImpl) {
    this.interpolationListeners.push(interpolationListener);
  }

  removeInterpolationListener(interpolationListener: BabylonBaseItemImpl) {
    const index = this.interpolationListeners.indexOf(interpolationListener);
    if (index !== -1) {
      this.interpolationListeners.splice(index, 1);
    }
  }

  private interpolateItemPositions(date: number) {
    DriveDust.beginFrame();
    this.interpolationListeners.forEach(interpolationListener => interpolationListener.interpolate(date));
  }

  private togglePerfOverlay(): void {
    if (!this.perfOverlay) {
      this.perfOverlay = new BabylonPerfOverlay();
    }
    this.perfOverlay.toggle();
  }

  /**
   * Called by the game engine (Java) once per simulation tick. Authoritative tick signal for the
   * perf overlay — fires every tick regardless of whether anything moved.
   */
  /**
   * The image-based lighting (.env, 1 MB). Without it a metal unit has nothing to reflect and is
   * drawn black (see {@link rebuildNodeMaterialsWithoutReflection}). It used to be fetched once
   * with no error path, so a failed or stuck download left every unit black until the page was
   * reloaded.
   * <p>
   * Retried after a failure or after 30 s without an answer, with a growing pause. Each retry
   * carries a query of its own so it cannot pick the broken texture up from Babylon's cache.
   * ENV_FAILED tells whether this happens out there (the tracker keeps each detail once per
   * session), ENV_RECOVERED that a retry brought the light back.
   */
  private loadEnvironment(scene: Scene, attempt: number): void {
    if (scene.isDisposed) {
      return;
    }
    const MAX_ATTEMPTS = 5;
    const TIMEOUT_MILLIS = 30000;
    const startMillis = Date.now();
    let settled = false;
    let texture: CubeTexture | null = null;
    const fail = (reason: string) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      texture?.dispose();
      this.firstInteractionTrackerService.report('ENV_FAILED',
        `attempt=${attempt} ${reason}`.slice(0, 200));
      if (attempt < MAX_ATTEMPTS && !scene.isDisposed) {
        setTimeout(() => this.loadEnvironment(scene, attempt + 1), 2000 * attempt);
      }
    };
    const timeout = setTimeout(() => fail(`timeout=${TIMEOUT_MILLIS / 1000}s`), TIMEOUT_MILLIS);
    const onLoad = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      if (scene.isDisposed) {
        return;
      }
      scene.createDefaultEnvironment({createSkybox: false, createGround: false, environmentTexture: texture!});
      this.rebuildNodeMaterialsWithoutReflection(scene);
      if (attempt > 1) {
        this.firstInteractionTrackerService.report('ENV_RECOVERED', `attempt=${attempt} ms=${Date.now() - startMillis}`);
      }
    };
    const url = "renderer/env/sanGiuseppeBridge.env" + (attempt > 1 ? `?retry=${attempt}` : '');
    // What CubeTexture.CreateFromPrefilteredData does, with the error callback it does not offer
    const delayed = scene.useDelayedTextureLoading;
    scene.useDelayedTextureLoading = false;
    try {
      texture = new CubeTexture(url, scene, null, false, null, onLoad,
        (message?: string) => fail('error=' + (message || 'unknown')), undefined, true, ".env", true);
    } catch (e) {
      fail('throw=' + e);
    } finally {
      scene.useDelayedTextureLoading = delayed;
    }
  }

  /**
   * A NodeMaterial writes the reflection code into its shader only if its ReflectionBlock has a
   * texture at build() - the scene's environment, when the block has none of its own. Marking it
   * dirty later does not add it. Since the .env waits for the start models (d740dc375), the unit
   * materials (the diplomacy clones of gltf-helper) are built before it arrives and stayed without
   * image-based light for the whole session: the metal Builder pitch black (2026-11-17, locally,
   * on prod and in the reels since 15.11.). So build them again once the environment is there.
   */
  private rebuildNodeMaterialsWithoutReflection(scene: Scene): void {
    let rebuilt = 0;
    scene.materials.forEach(material => {
      if (!(material instanceof NodeMaterial)) {
        return;
      }
      const usesSceneEnvironment = material.attachedBlocks.some(block =>
        block.getClassName() === 'ReflectionBlock' && !(<any>block).texture);
      if (usesSceneEnvironment) {
        try {
          material.build();
          rebuilt++;
        } catch (e) {
          console.warn(`Rebuild of ${material.name} after the environment failed`, e);
        }
      }
    });
    if (rebuilt > 0) {
      console.info(`Rebuilt ${rebuilt} node materials for the environment`);
    }
  }

  /**
   * A failure inside the running engine, sent to the server rather than to a console.
   * <p>
   * The tracker reports each kind once per session, which is what makes this safe to call from a
   * per-tick failure path: a broken tick repeats every tick, and a beacon per tick would be a
   * firehose. The first one carries the reason, and the reason is what is missing today.
   */
  reportEngineError(reason: string): void {
    try {
      this.firstInteractionTrackerService.report('ENGINE_ERROR', (reason || 'unknown').slice(0, 300));
    } catch (ignored) {
      // Never at the expense of the game.
    }
  }

  /**
   * A point the start passed through. Absence is the signal, which is why it is reported at all:
   * a session that never runs a scene and a session whose scene chain held no placer look
   * identical today - both report nothing after RUN_GAME.
   *
   * The stage is the kind rather than the detail, because the tracker keeps one record per kind
   * per session: as a detail, only whichever stage came first would ever be stored, and the whole
   * question is which of them is missing.
   */
  reportStartupStage(stage: string, detail: string | null): void {
    try {
      this.firstInteractionTrackerService.report(stage as InteractionKind,
        detail ? detail.slice(0, 300) : undefined);
    } catch (ignored) {
      // Never at the expense of the game.
    }
  }

  onGameEngineTick(clientTickMs: number): void {
    BabylonBaseItemImpl.tickPacer.onTick(Date.now());
    // The first tick is the moment the game is playable, and everything downloaded up to here was
    // blocking. The probe keeps that apart from what streams in afterwards; it ignores every tick
    // but the first.
    this.startupPayloadProbe.onGamePlayable();
    this.renderTelemetry?.recordTick(clientTickMs);
    const slowTick = this.tickApplyProbe.onTick(clientTickMs, (window as any).RAZ_gameSessionUuid ?? "-");
    if (slowTick) {
      console.warn(slowTick);
    }
    if (this.perfOverlay?.isActive()) {
      this.perfOverlay.onTickArrived(clientTickMs);
    }
  }

  /**
   * Scene size as the telemetry period sees it. All of these are counters Babylon already keeps
   * for the frame just rendered, so reading them costs nothing. Draw calls are the same kind of
   * free — the engine counts them whether or not anyone looks — and are taken per frame in the
   * render loop instead of here, because they vary within a period the way frame time does.
   * Anything that would have to *hook* the engine to be measured (GPU time, shader compilation)
   * still belongs to F9, because turning it on for every player would change what is measured.
   */
  private collectSceneStats(): RenderTelemetrySceneStats {
    const glInfo = this.engine.getGlInfo();
    const census = this.censusMeshes();
    return {
      meshes: this.scene.meshes.length,
      activeMeshes: this.scene.getActiveMeshes().length,
      activeIndices: this.scene.getActiveIndices(),
      materials: this.scene.materials.length,
      disabledMeshes: census.disabled,
      instancedMeshes: census.instanced,
      shadowCasters: this.shadowGenerator?.getShadowMap()?.renderList?.length ?? -1,
      shadowMapSize: this.shadowMapSize,
      shadowsEnabled: this.scene.shadowsEnabled,
      meshTop: census.top,
      indexTop: census.indexTop,
      parkedMeshes: this.parkedMeshFilter.getParkedCount(),
      parkingFilter: this.parkedMeshFilter.isEnabled(),
      ...this.collectMemoryStats(),
      renderWidth: this.engine.getRenderWidth(),
      renderHeight: this.engine.getRenderHeight(),
      hardwareScaling: this.engine.getHardwareScalingLevel(),
      gpu: glInfo?.renderer ?? null,
      ...this.groundClumps.takeStats(),
      ...this.collectGlideStats(),
      ...this.tickApplyProbe.takePeriodCreates(),
      fastCopy: this.fastCopy
    };
  }

  private collectGlideStats(): { glideMs: number, glideFixed: boolean, unitFrames: number, unitWaitFrames: number } {
    const pacer = BabylonBaseItemImpl.tickPacer;
    const unitFrames = pacer.takeUnitFrames();
    return {
      glideMs: pacer.glideMillis(),
      glideFixed: TickPacer.FIXED_GLIDE,
      unitFrames: unitFrames.frames,
      unitWaitFrames: unitFrames.waiting
    };
  }

  /**
   * What the session is holding in memory, once per telemetry period.
   *
   * <p>Walking the texture cache is O(textures) — tens of entries, once every ten seconds. That is
   * affordable where a per-frame walk would not be, which is why it lives here and not in the
   * render loop.
   *
   * <p>Best effort throughout: a browser that refuses {@code performance.memory}, or a Babylon
   * version that renames the cache, must cost the period its memory numbers and nothing else.
   */
  private collectMemoryStats(): Pick<RenderTelemetrySceneStats,
    "heapUsedMb" | "heapLimitMb" | "textureCount" | "textureMb" | "geometries"> {
    const [used, limit] = TextureMemory.jsHeap();
    let textures: InternalTexture[] | null = null;
    try {
      textures = this.engine.getLoadedTexturesCache();
    } catch (e) {
      textures = null;
    }
    return {
      heapUsedMb: TextureMemory.toMb(used),
      heapLimitMb: TextureMemory.toMb(limit),
      textureCount: textures ? textures.length : -1,
      textureMb: TextureMemory.toMb(TextureMemory.totalBytes(textures)),
      geometries: this.scene.geometries ? this.scene.geometries.length : -1
    };
  }

  /**
   * Who the entries in scene.meshes actually belong to, once per telemetry period.
   *
   * The PROD numbers say the frame time follows scene.meshes.length and ignores what is drawn,
   * so the open question is no longer "how many" but "which" — the fix for tens of thousands of
   * cached terrain-object instances is a different fix from tens of thousands of leaked item
   * models. One pass over the array every 10 s answers it; it is deliberately not done per frame.
   *
   * The pass still runs inside the render loop, so the name normalisation is memoised: thousands
   * of placements share a handful of distinct raw names, and the regexes must not be paid per mesh.
   */
  private censusMeshes(): { disabled: number, instanced: number, top: string, indexTop: string } {
    const meshes = this.scene.meshes;
    const counts = new Map<string, number>();
    let disabled = 0;
    let instanced = 0;
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i];
      if (!mesh.isEnabled()) {
        disabled++;
      }
      if (mesh.isAnInstance) {
        instanced++;
      }
      let key = this.meshCensusKeys.get(mesh.name);
      if (key === undefined) {
        key = BabylonRenderServiceAccessImpl.meshCensusKey(mesh.name);
        if (this.meshCensusKeys.size >= BabylonRenderServiceAccessImpl.MESH_CENSUS_KEY_CACHE_MAX) {
          this.meshCensusKeys.clear();
        }
        this.meshCensusKeys.set(mesh.name, key);
      }
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, BabylonRenderServiceAccessImpl.MESH_CENSUS_BUCKETS)
      .map(([name, count]) => `${name}:${count}`)
      .join(",");
    return {disabled, instanced, top, indexTop: this.censusIndices()};
  }

  /**
   * Who owns the triangles actually being drawn, once per telemetry period.
   *
   * activeIndices says how many there are and nothing about whose they are, and on PROD that is
   * now the open question. Two phones measured on 2026-09-16 drew the same ~1.97 M triangles a
   * frame; the Mali-G710 spent 15.7 us per thousand of them and the Mali-G72 62.2, which is 45 fps
   * against 7. Neither meshes, nor shadows, nor pixels separate those two sessions - the backbuffer
   * is 411x780 at scaling 1.00 in both - so the only lever left is drawing fewer triangles on a
   * weak device, and that cannot be aimed without knowing which model is carrying them.
   *
   * Counted over the active meshes rather than the whole array, because those are the ones whose
   * triangles reach the GPU. {@link #censusMeshes} answers the other question and keeps counting
   * everything.
   *
   * The three shadow arms are the warning this is built against: each was a reasonable guess about
   * where the time went, each cost two days, and all three came back null. Measure whose triangles
   * they are before removing any.
   */
  private censusIndices(): string {
    const active = this.scene.getActiveMeshes();
    const indices = new Map<string, number>();
    for (let i = 0; i < active.length; i++) {
      const mesh = active.data[i];
      if (!mesh) {
        continue;
      }
      let count: number;
      try {
        // An instance carries no geometry of its own; the source's triangles are what it submits.
        count = mesh.getTotalIndices();
      } catch (ignored) {
        continue;
      }
      // Thin instances (the grass clumps) draw the mesh's triangles once per instance
      const thinInstances = (mesh as Mesh).thinInstanceCount;
      if (thinInstances > 0) {
        count *= thinInstances;
      }
      if (!count) {
        continue;
      }
      let key = this.meshCensusKeys.get(mesh.name);
      if (key === undefined) {
        key = BabylonRenderServiceAccessImpl.meshCensusKey(mesh.name);
        if (this.meshCensusKeys.size >= BabylonRenderServiceAccessImpl.MESH_CENSUS_KEY_CACHE_MAX) {
          this.meshCensusKeys.clear();
        }
        this.meshCensusKeys.set(mesh.name, key);
      }
      indices.set(key, (indices.get(key) ?? 0) + count);
    }
    return [...indices.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, BabylonRenderServiceAccessImpl.MESH_CENSUS_BUCKETS)
      // In thousands: the interesting numbers are millions, and the line has to stay one line.
      .map(([name, count]) => `${name}:${Math.round(count / 1000)}k`)
      .join(",");
  }

  /**
   * Collapses a mesh name to the model it came from: one bucket per model rather than one per
   * placement. "Rock_03#inst" and "Rock_11#inst" are the same answer to the question being asked.
   */
  private static meshCensusKey(name: string): string {
    const key = name
      .replace(/#inst$/, "")
      .replace(/\(.*?\)|'.*?'|\[.*?]/g, "")   // ids the creators embed: "TerrainObject 'palm (7)'"
      .replace(/[_.\-]?\d+$/, "")             // trailing placement index: "Rock_03"
      .trim();
    return key.length === 0 ? "unnamed" : key.substring(0, BabylonRenderServiceAccessImpl.MESH_CENSUS_NAME_CHARS);
  }

  onTerrainTileBuilt(workerMs: number, clientMs: number): void {
    if (this.perfOverlay?.isActive()) {
      this.perfOverlay.onTerrainTileBuilt(workerMs, clientMs);
    }
  }

  public createParticleSystem(particleSystemEntityId: number | null, imageId: number | null): Promise<ParticleSystemSet> | null {
    if (!particleSystemEntityId && particleSystemEntityId !== 0) {
      console.warn("createParticleSystem: particleSystemEntityId not set");
      return null;
    }
    const nodeParticleSystemSet = this.babylonModelService.getNodeParticleSystemSet(particleSystemEntityId);
    if (!nodeParticleSystemSet) {
      console.warn(`createParticleSystem: No NodeParticleSystemSet for '${particleSystemEntityId}'`);
      return null;
    }
    return nodeParticleSystemSet.buildAsync(this.scene);
  }

  getAllBabylonTerrainTile(): BabylonTerrainTileImpl[] {
    return this.editorTerrainTileContainer;
  }

  setWaterVisible(visible: boolean): void {
    this.waterVisible = visible;
    this.threeJsWaterRenderService.setSurroundingSeaVisible(visible);
    this.editorTerrainTileContainer.forEach(tile => tile.setWaterVisible(visible));
  }

  isWaterVisible(): boolean {
    return this.waterVisible;
  }

  /** Ids of the player's own items selected right now, of those in view. */
  public getSelectedOwnItemIds(): number[] {
    return this.babylonBaseItems
      .filter(item => item.isSelected() && GwtHelper.gwtIssueStringEnum(item.diplomacy, Diplomacy) === Diplomacy.OWN)
      .map(item => item.getId());
  }

  /**
   * The own factories and building sites that stand still for lack of Razarion, as the worker last reported them. Kept
   * here and not only on the items: a factory scrolled out of view and back is a new instance.
   */
  private factoriesWaitingForRazarion = new Set<number>();

  /** The own radars while the base lacks power for them, as GameUiControl last reported them. */
  private radarsWithoutPower = new Set<number>();

  setFactoriesWaitingForRazarion(factoryIds: number[]): void {
    this.factoriesWaitingForRazarion = new Set(factoryIds);
    this.updateStatusIcons();
  }

  /** Whether this own factory or building site stands still for lack of Razarion. */
  isWaitingForRazarion(itemId: number): boolean {
    return this.factoriesWaitingForRazarion.has(itemId);
  }

  setRadarsWithoutPower(radarIds: number[]): void {
    this.radarsWithoutPower = new Set(radarIds);
    this.updateStatusIcons();
  }

  private updateStatusIcons(): void {
    for (const item of this.babylonBaseItems) {
      item.setStatusIcon(this.statusIconOf(item.getId()));
    }
  }

  /** Which icon an own building stands under, see BabylonBaseItemImpl.setStatusIcon. */
  private statusIconOf(itemId: number): string | null {
    if (this.factoriesWaitingForRazarion.has(itemId)) {
      return 'babylon-gui/factory-waits-razarion.svg';
    }
    if (this.radarsWithoutPower.has(itemId)) {
      return 'babylon-gui/radar-no-power.svg';
    }
    return null;
  }

  /** The live instance for an id, or null while the item is out of view and not rendered. */
  public getBabylonBaseItemById(syncBaseItemTypeId: number): BabylonBaseItemImpl | null {
    return this.babylonBaseItems.find(item => {
      return item.getId() === syncBaseItemTypeId;
    }) || null;
  }

  /** The transporter a unit goes into or comes out of: the nearest one in reach that takes it, null if none is in view. */
  public findContainerOf(unit: BabylonBaseItemImpl): BabylonBaseItemImpl | null {
    const position = unit.getPosition();
    if (!position) {
      return null;
    }
    let nearest: BabylonBaseItemImpl | null = null;
    let nearestDistance = Infinity;
    for (const item of this.babylonBaseItems) {
      const containerType = item.getBaseItemType().getItemContainerType();
      const itemPosition = item.getPosition();
      if (!containerType || !itemPosition || item.getBaseId() !== unit.getBaseId()
        || !containerType.isAbleToContain(unit.getBaseItemType().getId())) {
        continue;
      }
      const distance = Math.hypot(itemPosition.getX() - position.getX(), itemPosition.getY() - position.getY());
      // The range counts from edge to edge, and the unit may have been drawn a few metres behind
      if (distance < nearestDistance && distance < containerType.getRange() + item.getRadius() + unit.getRadius() + 5) {
        nearest = item;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  public getBabylonBaseItemByDiplomacyItemType(diplomacy: Diplomacy, itemTypeId: number): BabylonBaseItemImpl | null {
    return this.babylonBaseItems.find(item => {
      return item.diplomacy === diplomacy && item.itemType.getId() === itemTypeId;
    }) || null;
  }

  public getBabylonResourceItemImpls(): BabylonResourceItemImpl[] {
    return this.babylonResourceItems;
  }

  public getBabylonBoxItemImpls(): BabylonBoxItemImpl[] {
    return this.babylonBoxItems;
  }

  public addBaseItemCreatedListener(listener: (babylonBaseItem: BabylonBaseItemImpl) => void): void {
    this.baseItemCreatedListeners.push(listener);
  }

  public removeBaseItemCreatedListener(listener: (babylonBaseItem: BabylonBaseItemImpl) => void): void {
    this.baseItemCreatedListeners = this.baseItemCreatedListeners.filter(l => l !== listener);
  }

  public addResourceRemovedListener(listener: (babylonResourceItem: BabylonResourceItemImpl) => void): void {
    this.resourceRemovedListeners.push(listener);
  }

  public removeResourceRemovedListener(listener: (babylonResourceItem: BabylonResourceItemImpl) => void): void {
    this.resourceRemovedListeners = this.resourceRemovedListeners.filter(l => l !== listener);
  }

  /** Where the buildings (base items that cannot move) stand and how wide they are: the bot-ground props clear them. */
  public getBuildingFootprints(): { x: number, z: number, radius: number }[] {
    const footprints: { x: number, z: number, radius: number }[] = [];
    for (const item of this.babylonBaseItems) {
      const area = item.getBaseItemType().getPhysicalAreaConfig();
      if (area.fulfilledMovable()) {
        continue;
      }
      const position = item.getPosition();
      if (position) {
        footprints.push({x: position.getX(), z: position.getY(), radius: area.getRadius()});
      }
    }
    return footprints;
  }

  public getBabylonBaseItemsByDiplomacy(diplomacy: Diplomacy): BabylonBaseItemImpl[] {
    return this.babylonBaseItems.filter(item => item.diplomacy === diplomacy);
  }

  /**
   * Where a base is, and how wide the part of it that is actually there.
   * Used by the director's follow camera to frame a base without being told a distance.
   * <p>
   * Both numbers are medians and percentiles rather than means and maxima, and that is the whole
   * point: one unit can be anywhere. A transporter crossing the map belongs to the base and says
   * nothing about where the base is - on production one base of fifteen units measured a spread of
   * 796 while the median base measured 23, and a camera framed on that filmed the planet from
   * orbit. The 80th percentile leaves the stragglers out of shot, which is the right trade: a
   * viewer who cannot see the harvester loses nothing, a viewer who cannot see the base loses
   * everything.
   */
  public baseExtent(baseId: number): { centre: Vector3, radius: number } | null {
    const items = this.babylonBaseItems.filter(item => item.getBaseId() === baseId);
    if (!items.length) {
      return null;
    }
    const positions = items.map(item => item.getContainer().position);
    // A unit whose ground has not streamed in yet stands at the stand-in height, 200 m under the
    // map. Where it is counts; how high does not: framed on that height the camera looked at the
    // base from below the terrain, and the ground there never streamed in (replay, 2026-11-03).
    const grounded = positions.filter(p => p.y > BabylonTerrainTileImpl.HEIGHT_MIN + 1);
    const centre = new Vector3(
      median(positions.map(p => p.x)),
      grounded.length ? median(grounded.map(p => p.y)) : 0,
      median(positions.map(p => p.z)),
    );
    const distances = positions.map(p => Math.hypot(p.x - centre.x, p.z - centre.z));
    return {centre, radius: percentile(distances, 0.8)};
  }

  public findBabylonBaseItemAtPosition(worldPos: Vector3): BabylonBaseItemImpl | null {
    let closest: BabylonBaseItemImpl | null = null;
    let closestDist = Infinity;
    for (const item of this.babylonBaseItems) {
      const pos = item.getContainer().position;
      const dx = pos.x - worldPos.x;
      const dz = pos.z - worldPos.z;
      const dist = dx * dx + dz * dz;
      if (dist < closestDist) {
        closestDist = dist;
        closest = item;
      }
    }
    return closestDist < 4 ? closest : null;
  }


  setOverviewMode(enabled: boolean): void {
    if (enabled === this.overviewMode) {
      return;
    }
    this.overviewMode = enabled;
    if (enabled) {
      this.savedCameraState = {
        position: this.camera.position.clone(),
        rotation: this.camera.rotation.clone()
      };
      this.savedCameraTerrainDistance = this.cameraTerrainDistance;
      this.camera.rotation.x = Math.PI / 2;
      this.camera.rotation.y = 0;
      this.camera.rotation.z = 0;
      this.camera.maxZ = 2000;
    } else {
      if (this.savedCameraState) {
        this.camera.position.copyFrom(this.savedCameraState.position);
        this.camera.rotation.copyFrom(this.savedCameraState.rotation);
        this.savedCameraState = null;
      }
      if (this.savedCameraTerrainDistance !== null) {
        this.cameraTerrainDistance = this.savedCameraTerrainDistance;
        this.savedCameraTerrainDistance = null;
      }
      this.camera.maxZ = 800;
    }
    this.onViewFieldChanged();
  }

  isOverviewMode(): boolean {
    return this.overviewMode;
  }

  disableSelectionFrame() {
    this.selectionFrame.disable();
  }

  private toggleTerrainObjectShadows(): void {
    this.terrainShadowsEnabled = !this.terrainShadowsEnabled;
    this.babylonModelService.setStaticModelsShadowCasting(this.terrainShadowsEnabled);
    console.log(`[PerfDebug] terrain object shadows ${this.terrainShadowsEnabled ? "ON" : "OFF"} (${this.babylonModelService.getStaticTemplateCount()} templates affected)`);
  }

  private async togglePerfDebug(): Promise<void> {
    if (this.perfDebugActive) {
      this.perfDebugActive = false;
      this.scene.debugLayer.hide();
      if (this.perfStatsLogIntervalId !== null) {
        clearInterval(this.perfStatsLogIntervalId);
        this.perfStatsLogIntervalId = null;
      }
      this.sceneInstrumentation?.dispose();
      this.sceneInstrumentation = null;
      this.engineInstrumentation?.dispose();
      this.engineInstrumentation = null;
      console.log("[PerfDebug] disabled");
      return;
    }
    this.perfDebugActive = true;
    // Dynamic import keeps the inspector out of the main bundle until needed.
    await import("@babylonjs/inspector");
    this.scene.debugLayer.show({embedMode: true, overlay: true});

    this.sceneInstrumentation = new SceneInstrumentation(this.scene);
    this.sceneInstrumentation.captureActiveMeshesEvaluationTime = true;
    this.sceneInstrumentation.captureRenderTargetsRenderTime = true;
    this.sceneInstrumentation.captureFrameTime = true;
    this.sceneInstrumentation.captureRenderTime = true;
    this.sceneInstrumentation.captureInterFrameTime = true;
    this.sceneInstrumentation.captureParticlesRenderTime = true;
    this.sceneInstrumentation.captureSpritesRenderTime = true;
    this.sceneInstrumentation.capturePhysicsTime = true;
    this.sceneInstrumentation.captureAnimationsTime = true;
    this.sceneInstrumentation.captureCameraRenderTime = true;

    this.engineInstrumentation = new EngineInstrumentation(this.engine);
    this.engineInstrumentation.captureGPUFrameTime = true;
    this.engineInstrumentation.captureShaderCompilationTime = true;

    this.perfStatsLogIntervalId = setInterval(() => {
      const si = this.sceneInstrumentation!;
      const ei = this.engineInstrumentation!;
      const fmt = (counter: { current: number, average: number }) =>
        `${counter.current.toFixed(2)}ms (avg ${counter.average.toFixed(2)})`;
      const gpuMs = ei.gpuFrameTimeCounter.lastSecAverage / 1_000_000;
      console.log(
        `[PerfDebug] FPS=${this.engine.getFps().toFixed(1)} ` +
        `frame=${fmt(si.frameTimeCounter)} ` +
        `render=${fmt(si.renderTimeCounter)} ` +
        `meshEval=${fmt(si.activeMeshesEvaluationTimeCounter)} ` +
        `particles=${fmt(si.particlesRenderTimeCounter)} ` +
        `renderTargets=${fmt(si.renderTargetsRenderTimeCounter)} ` +
        `gpu=${gpuMs.toFixed(2)}ms ` +
        `meshes=${this.scene.meshes.length} ` +
        `materials=${this.scene.materials.length} ` +
        `activeMeshes=${this.scene.getActiveMeshes().length} ` +
        `drawCalls=${si.drawCallsCounter.current}`
      );
    }, 1000);

    console.log("[PerfDebug] enabled — F9 again to disable. Inspector → Statistics tab for live numbers.");
  }
}

/** Nearest-rank percentile of an unsorted list; 0 for an empty one. */
function percentile(values: number[], p: number): number {
  if (!values.length) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.round(p * (sorted.length - 1));
  return sorted[Math.max(0, Math.min(sorted.length - 1, index))];
}

function median(values: number[]): number {
  return percentile(values, 0.5);
}
