import {
  BabylonDecal,
  BabylonTerrainTile,
  GroundConfig,
  BotGround,
  TerrainObjectConfig,
  TerrainObjectModel,
  TerrainTile,
  TerrainTileObjectList,
  TerrainType
} from "src/app/gwtangular/GwtAngularFacade";
import {GwtAngularService} from "src/app/gwtangular/GwtAngularService";
import {BabylonModelService} from "./babylon-model.service";
import {BabylonWaterRenderService, WaterTileResources} from "./babylon-water-render.service";
import {VertexBuffer} from "@babylonjs/core/Buffers/buffer";
import {Ray} from "@babylonjs/core/Culling/ray.core";
import {MultiMaterial} from "@babylonjs/core/Materials/multiMaterial";
import type {Material} from "@babylonjs/core/Materials/material";
import {TextureBlock} from "@babylonjs/core/Materials/Node/Blocks/Dual/textureBlock";
import {NodeMaterial} from "@babylonjs/core/Materials/Node/nodeMaterial";
import {StandardMaterial} from "@babylonjs/core/Materials/standardMaterial";
import {Color3, Color4} from "@babylonjs/core/Maths/math.color";
import {Scalar} from "@babylonjs/core/Maths/math.scalar";
import {Vector3} from "@babylonjs/core/Maths/math.vector";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {VertexData} from "@babylonjs/core/Meshes/mesh.vertexData";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder";
import {SubMesh} from "@babylonjs/core/Meshes/subMesh";
import {TransformNode} from "@babylonjs/core/Meshes/transformNode";
import {Node} from "@babylonjs/core/node";
import {Sprite} from "@babylonjs/core/Sprites/sprite";
import {SpriteManager} from "@babylonjs/core/Sprites/spriteManager";
import {receiveSunShadow} from "./sprite-shadow";
import {buildGroundMaterial, inlandGroundMaterial} from "./ground-material";
import {buildBotGroundTopMaterial} from "./bot-ground-top-material";
import {buildBotGroundSideMaterial} from "./bot-ground-side-material";
import {BotGroundFootprint, botGroundMarkingsTextures, GRAVEL_FULL, GRAVEL_REACH} from "./bot-ground-markings";
import {buildBotGroundGravelMaterial} from "./bot-ground-gravel-material";
import {createPropMeshes, planBotGroundProps, PropClearance} from "./bot-ground-props";
import {addCloudShadow} from "./cloud-shadow-node";
import {Showcase} from "./showcase";
import {initPerm, scatterNoise, SEED} from "./procedural-textures";
import {bareShare, shoreLand} from "./ground-rules";
import {BabylonRenderServiceAccessImpl, RazarionMetadataType} from "./babylon-render-service-access-impl.service";
import {FloatArray, Nullable} from "@babylonjs/core/types";
import type {Scene} from "@babylonjs/core/scene";
import {GwtHelper} from "src/app/gwtangular/GwtHelper";
import {GroundUtil} from './ground-util';
import {ParkedMeshFilter} from "./parked-mesh-filter";
import {GroundPaths} from "./ground-paths";
import {GroundZone} from "./ground-zone";
import {computeShoreDirections, computeTileMesh, TerrainKind, terrainKind, TileMesh, WALL_HEIGHT_DIFF, WATER_LEVEL} from "./tile-ground-compute";
import {TerrainHelper} from "./terrain-helper";
import {cloudSunShade, cloudTime} from "./cloud-shadow";

enum MaterialIndex {
  GROUND = 0,
  ASPHALT = 1,
  INLAND = 2,
}

enum TerrainZone {
  UPPER = 0,
  UNDER = 1,
  BEACH = 2,
  UNDERWATER = 3,
}

export class BabylonTerrainTileImpl implements BabylonTerrainTile {
  // See: GWT Java Code TerrainUtil
  static readonly NODE_X_COUNT = 160;
  static readonly NODE_Y_COUNT = 160;
  static readonly NODE_SIZE = 1;
  static readonly TILE_NODE_SIZE = this.NODE_X_COUNT * this.NODE_Y_COUNT;
  static readonly HEIGHT_PRECISION = 0.01;
  static readonly HEIGHT_MIN = -200;
  static readonly WATER_LEVEL = WATER_LEVEL;
  static readonly BEACH_HEIGHT = 0.3;
  static readonly WALL_HEIGHT_DIFF = WALL_HEIGHT_DIFF;
  static readonly HEIGHT_DEFAULT = 0.5;
  static readonly BOT_BOX_LENGTH = 8;
  static readonly BOT_BOX_Z_ROTATION = 22;
  // The gravel bed around the bot grounds: its cells (m) and how far it floats over the terrain
  private static readonly GRAVEL_CELL = 0.5;
  private static readonly GRAVEL_LIFT = 0.05;
  public readonly container: TransformNode;
  private readonly groundMesh: Mesh;
  private waterMesh: Mesh | null = null;
  private whitecapMesh: Mesh | null = null;
  private waterResources: WaterTileResources | null = null;
  /**
   * Whether any node of this tile lies below the water level (with a margin for the whitecaps), and so
   * whether it needs a water and a whitecap mesh at all.
   * <p>
   * Every tile used to get both, each with exactly as many indices as the ground - so two thirds of
   * the terrain's triangles were water, most of it under dry land where the depth test throws it
   * away after the GPU has paid for it. Measured on a Pixel 7 on 2026-09-18: 8.9 M active indices
   * and 12-20 fps looking at four inland tiles, Ground 614k / Water 614k / Whitecaps 614k. The start
   * region lies inland, so this is the view every new player has.
   * <p>
   * Any node rather than the average: the average of a tile with a bit of coast is dry, and its
   * water would vanish at the tile edge.
   */
  private hasWater = true;
  /**
   * The water is a flat plane at WATER_LEVEL and the whitecaps sit 0.02 above it - nothing is displaced.
   * A tile whose every node is above that hides its water under the ground completely. Not 0.5: that
   * is HEIGHT_DEFAULT, the height of flat land, and would have given water back to every flat tile.
   */
  private static readonly WATER_MARGIN = 0.05;
  // Editor toggle: when false the water + whitecap meshes are hidden so the terrain relief under the
  // sea is visible. Stored on the tile because water is built lazily in phase 4 — tiles streamed in
  // after the toggle was flipped must adopt the current state (applied in buildPhase4_WaterAndObjects).
  private waterVisible: boolean = true;
  private groundMaterial: NodeMaterial | null = null;
  // The 4 per-zone sprite managers (each up to ~2500 sprites). Stored so removeFromScene can pull
  // them out of scene.spriteManagers (they are scene-level, NOT children of the container) and
  // dispose() can release them. Without this they rendered forever after scrolling out of view.
  private spriteManagers: SpriteManager[] = [];
  // Mirrors the Java-side active flag (addToScene/removeFromScene). Cached-but-hidden tiles are set
  // inactive so their meshes and sprites cost nothing per frame while staying ready for fast re-show.
  private active: boolean = false;
  private disposed: boolean = false;
  /**
   * Cancel handles for terrain-object models still on the wire. A tile that is scrolled away and
   * disposed must drop them, or its callback would plant rocks into a container that is gone.
   */
  private readonly pendingModelRequests: Set<() => void> = new Set();
  /**
   * Every rock and plant of the tile, and the nodes planted from them. A tile hidden in the cache for
   * TERRAIN_OBJECT_DROP_DELAY drops its nodes and plants them again when it is shown - see
   * dropTerrainObjects. Bumping the generation stops batches and model callbacks of an earlier planting.
   */
  private terrainObjectPlacements: { config: TerrainObjectConfig, model: TerrainObjectModel }[] = [];
  private terrainObjectNodes: TransformNode[] = [];
  private terrainObjectGeneration = 0;
  private terrainObjectsDropped = false;
  private terrainObjectDropTimer: ReturnType<typeof setTimeout> | null = null;
  private groundHeights: number[] = [];
  /** UV2 of the ground mesh: per node shore distance and arc length (shoreline-detection.ts) */
  private shoreDistances: ArrayLike<number> = [];
  private tileXOffset: number = 0;
  private tileYOffset: number = 0;
  // Boot/scroll-freeze fix: bot-ground and decal geometry are Java proxies — every getX()/getY()/xPos
  // access crosses the WASM↔JS bridge. Reading them once per sprite (2500/tile) dominated the boot
  // profile (insideBotGround ~814ms, javaObjectToJS ~590ms). We materialise them ONCE per tile into
  // flat [minX,minY,maxX,maxY,...] arrays so the sprite hot-loop is pure JS with zero bridge crossings.
  private botGroundBoxes: Float64Array | null = null;
  private decalBoxes: Float64Array | null = null;
  // Terrain objects as flat [x, z, radius, isPlant, ...] (read once from the Java proxies, in phase 2)
  // for the growth under plants and the undergrowth sprites, without crossing the bridge again.
  private spriteAnchors: number[] = [];
  // Growth strength per metre cell under plants (vegetation-mask.ts), null without plants
  private vegetationMask: Float32Array | null = null;
  // Sprites with their colour in full sun, re-shaded for sun and clouds by SpriteShading
  private shadedSprites: Sprite[] = [];
  private shadedBase: number[] = [];
  // Path strength per metre cell (GroundPaths), null where no path comes near the tile. Drawn into the
  // ground, and keeps the sprites off the path.
  private pathMask: Float32Array | null = null;

  /** Whether a tile whose lowest node is at this height has any water to show. */
  public static needsWater(minHeight: number): boolean {
    return minHeight < BabylonTerrainTileImpl.WATER_LEVEL + BabylonTerrainTileImpl.WATER_MARGIN;
  }

  /** The canonical terrain-type classification - see terrainKind (tile-ground-compute.ts). */
  public static setupTerrainType(bLHeight: number, bRHeight: number, tRHeight: number, tLHeight: number): TerrainType {
    switch (terrainKind(bLHeight, bRHeight, tRHeight, tLHeight)) {
      case TerrainKind.WATER:
        return TerrainType.WATER;
      case TerrainKind.LAND:
        return TerrainType.LAND;
      default:
        return TerrainType.BLOCKED;
    }
  }

  /** Schedule work for next idle period or after a minimal delay */
  private static scheduleIdle(callback: () => void): void {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => callback(), { timeout: 100 });
    } else {
      setTimeout(callback, 4);
    }
  }

  // Building a tile's ground NodeMaterial costs ~90-100ms (shader graph build + compile). When many
  // tiles appear at once (boot, scrolling), requestIdleCallback would run several builds back-to-back
  // in a single slice → multi-second "browser hängt" freezes. This global queue serializes the heavy
  // builds to AT MOST ONE per animation frame, so the render loop runs in between and the game stays
  // responsive (occasional single-build hitches instead of one long lock).
  private static buildQueue: (() => boolean)[] = [];
  private static buildQueueScheduled = false;

  // Nothing outside a tile could tell whether it still wore its green placeholder material, so
  // "is the ground finished?" was answered by looking at the screen and guessing - which is
  // wrong exactly when it matters, because the placeholder has disableLighting and hides every
  // contour. Count the tiles that still owe work and let callers await the moment none do.
  private static pendingBuilds = 0;
  private static settleWaiters: (() => void)[] = [];

  /** How many tiles have been constructed but not yet finished building. */
  static get pendingTileBuilds(): number {
    return BabylonTerrainTileImpl.pendingBuilds;
  }

  /** Resolves once every tile constructed so far has finished building - or been disposed. */
  static whenBuildsSettled(): Promise<void> {
    if (BabylonTerrainTileImpl.pendingBuilds === 0) {
      return Promise.resolve();
    }
    return new Promise<void>(resolve => BabylonTerrainTileImpl.settleWaiters.push(resolve));
  }

  private static releaseIfSettled(): void {
    if (BabylonTerrainTileImpl.pendingBuilds > 0) {
      return;
    }
    const waiters = BabylonTerrainTileImpl.settleWaiters;
    BabylonTerrainTileImpl.settleWaiters = [];
    waiters.forEach(resolve => resolve());
  }

  private buildSettled = false;

  /** Called once per tile, whether it finished building or was thrown away first. */
  private markBuildSettled(): void {
    if (this.buildSettled) {
      return;
    }
    this.buildSettled = true;
    BabylonTerrainTileImpl.pendingBuilds = Math.max(0, BabylonTerrainTileImpl.pendingBuilds - 1);
    BabylonTerrainTileImpl.releaseIfSettled();
  }

  private static enqueueHeavyBuild(task: () => boolean): void {
    BabylonTerrainTileImpl.buildQueue.push(task);
    BabylonTerrainTileImpl.drainBuildQueue();
  }

  private static drainBuildQueue(): void {
    if (BabylonTerrainTileImpl.buildQueueScheduled) {
      return;
    }
    BabylonTerrainTileImpl.buildQueueScheduled = true;
    const runNext = () => {
      BabylonTerrainTileImpl.buildQueueScheduled = false;
      // Spend the frame on a tile that still exists. A disposed tile's task returns
      // without building anything, but under the old "one shift per frame" rule it
      // still burned a frame - and tiles are dropped in bulk: scrolling across the
      // map, or the studio re-clipping its terrain region, queues hundreds of tiles
      // that are disposed again before their turn. Draining those corpses one per
      // frame left the tiles actually on screen stuck on the green placeholder for
      // as long as the backlog took to clear (a 1024-tile full-map build ~= 17s of
      // nothing but shifting). Skip them in one go; the frame budget is there to
      // protect the render loop from shader compiles, and a no-op is not one.
      let builtThisFrame = false;
      while (!builtThisFrame) {
        const task = BabylonTerrainTileImpl.buildQueue.shift();
        if (!task) {
          break;
        }
        try {
          builtThisFrame = task();
        } catch (error) {
          // A tile that fails to build is one tile missing. Letting it out of here would skip the
          // reschedule below and strand every tile still queued behind it - the whole map stuck on
          // the green placeholder because one of them threw. Count the frame as spent: whatever
          // just failed was not a no-op.
          console.error('Terrain tile build failed', error);
          builtThisFrame = true;
        }
      }
      if (BabylonTerrainTileImpl.buildQueue.length > 0) {
        BabylonTerrainTileImpl.drainBuildQueue();
      }
    };
    // Wait a full frame between builds so the render loop (and input) get a turn.
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => runNext());
    } else {
      setTimeout(runNext, 16);
    }
  }

  constructor(public readonly terrainTile: TerrainTile,
              private gwtAngularService: GwtAngularService,
              private rendererService: BabylonRenderServiceAccessImpl,
              private babylonModelService: BabylonModelService,
              private threeJsWaterRenderService: BabylonWaterRenderService) {
    this.container = new TransformNode(`Terrain Tile ${terrainTile.getIndex().toString()}`);
    this.groundMesh = new Mesh("Ground", rendererService.getScene());
    // The ground has its own sky light in its shader; the scene one is for the models. Babylon drops
    // the mesh from this list again when the mesh is disposed.
    rendererService.getScene().getLightByName(BabylonRenderServiceAccessImpl.SKY_LIGHT_NAME)?.excludedMeshes.push(this.groundMesh);
    BabylonTerrainTileImpl.pendingBuilds++;

    // Phase 1 (sync): the heights - the camera, the sprites and phase 2 need them - and the placeholder
    this.buildPhase1_Heights();
    // The ground mesh itself comes from the terrain helper with phase 2; the editor reads the
    // mesh's positions the moment the tile exists, so there it is built right away
    if (rendererService.needsGroundMeshAtOnce()) {
      this.applyTileMesh(computeTileMesh(this.groundHeights, BabylonTerrainTileImpl.NODE_X_COUNT,
        this.tileXOffset, this.tileYOffset, this.getDecalBoxes()));
    }

    // Phase 2: shore, paths, plant patches, ground type - and the ground mesh - in the terrain
    // helper, asked at once: until it answers the tile has no ground to show
    this.buildPhase2_ShoreAndMaterial();
  }

  private buildPhase1_Heights(): void {
    const terrainTile = this.terrainTile;
    const groundHeightMap = terrainTile.getGroundHeightMap();
    const xCount = (BabylonTerrainTileImpl.NODE_X_COUNT / BabylonTerrainTileImpl.NODE_SIZE) + 1;
    const yCount = (BabylonTerrainTileImpl.NODE_Y_COUNT / BabylonTerrainTileImpl.NODE_SIZE) + 1;
    this.tileXOffset = terrainTile.getIndex().getX() * BabylonTerrainTileImpl.NODE_X_COUNT;
    this.tileYOffset = terrainTile.getIndex().getY() * BabylonTerrainTileImpl.NODE_Y_COUNT;
    this.groundHeights = [];
    let minHeight = Number.POSITIVE_INFINITY;
    for (let i = 0; i < xCount * yCount; i++) {
      const height = BabylonTerrainTileImpl.setupHeight(i, groundHeightMap);
      this.groundHeights.push(height);
      minHeight = Math.min(minHeight, height);
    }
    this.hasWater = BabylonTerrainTileImpl.needsWater(minHeight);

    this.container.getChildren().push(this.groundMesh);
    this.groundMesh.receiveShadows = true;
    this.groundMesh.parent = this.container;

    // Placeholder material while the real material loads
    const avgHeight = this.groundHeights.reduce((a, b) => a + b, 0) / this.groundHeights.length;
    const placeholder = new StandardMaterial("placeholder", this.rendererService.getScene());
    placeholder.disableLighting = true;
    if (avgHeight <= 0) {
      placeholder.emissiveColor = new Color3(0.12, 0.30, 0.55); // water blue
    } else {
      placeholder.emissiveColor = new Color3(0.30, 0.42, 0.18); // land green
    }
    this.groundMesh.material = placeholder;
  }

  private uv2GroundHeightMap: FloatArray = [];
  private materialSubmeshes: { materialIndex: MaterialIndex, indexStart: number, indexCount: number }[] = [];
  // The material of every ground quad, row-major ((NODE_X_COUNT) x (NODE_Y_COUNT)), for the editor's
  // terrain type overlay - the sub meshes no longer follow the grid
  private groundQuadMaterials: Uint8Array | null = null;
  /** The vertex normals of the ground mesh, one per node - see groundAt. */
  private groundNormals: Float32Array | null = null;
  // The texels of the ground type texture, from the terrain helper; consumed by phase 3
  private groundTypePixels: Uint8Array | null = null;

  private buildPhase2_ShoreAndMaterial(): void {
    if (this.disposed) {
      return;
    }
    try {
      this.buildPhase2_ShoreAndMaterialInternal();
    } catch (error) {
      // Same reasoning as phase 3: this phase's job is to hand the tile to the next one, and the
      // next one is what eventually settles it. A throw here means nobody ever will.
      this.markBuildSettled();
      throw error;
    }
  }

  private buildPhase2_ShoreAndMaterialInternal(): void {
    const xCount = (BabylonTerrainTileImpl.NODE_X_COUNT / BabylonTerrainTileImpl.NODE_SIZE) + 1;
    const yCount = (BabylonTerrainTileImpl.NODE_Y_COUNT / BabylonTerrainTileImpl.NODE_SIZE) + 1;
    // Relief from the engine worker (sky visibility, curvature) for the ground shader - read now,
    // set once the mesh is there
    const reliefUv3 = BabylonTerrainTileImpl.reliefUv3(this.terrainTile.getGroundRelief(), xCount * yCount);
    const withMesh = !this.meshApplied;

    // The shore distance (UV2), the paths and the plant patches, and from them the ground type
    // texture, are plain arithmetic: the terrain helper works them out off the main thread. The paths
    // are fetched once at the start, so in practice long arrived; if not, the tile waits for them
    // rather than being built without paths. Phase 3 (which settles a disposed tile itself) builds
    // the heavy ground NodeMaterial — route it through the serialized queue so a burst of tiles
    // can't compile all their shaders in one frame.
    this.collectTerrainObjectAnchors();
    GroundPaths.load()
      .then(() => TerrainHelper.computeGround({
        heights: Float64Array.from(this.groundHeights),
        size: BabylonTerrainTileImpl.NODE_X_COUNT,
        x0: this.tileXOffset,
        y0: this.tileYOffset,
        anchors: Float64Array.from(this.spriteAnchors),
        decalBoxes: withMesh ? this.getDecalBoxes() : undefined,
        withMesh
      }))
      .then(ground => {
        if (!this.disposed) {
          if (ground.mesh) {
            this.applyTileMesh(ground.mesh);
          }
          this.groundMesh.setVerticesData(VertexBuffer.UV3Kind, reliefUv3);
          this.groundMesh.setVerticesData(VertexBuffer.UV2Kind, ground.uv2);
          this.shoreDistances = ground.uv2;
          this.pathMask = ground.pathMask;
          this.vegetationMask = ground.vegetationMask;
          this.groundTypePixels = ground.pixels;
        }
        BabylonTerrainTileImpl.enqueueHeavyBuild(() => this.buildPhase3_Material());
      })
      .catch(error => {
        // Nobody else would settle the tile: phase 3 is never queued
        this.markBuildSettled();
        console.error(error);
      });
  }

  /** @return true if the heavy NodeMaterial build actually ran, false for a tile
   *          that was disposed while queued - see drainBuildQueue. */
  private buildPhase3_Material(): boolean {
    if (this.disposed) {
      return false;
    }
    try {
      return this.buildPhase3_MaterialInternal();
    } catch (error) {
      // The success path hands the tile to phase 4, which is what settles it. If we never get
      // there, this is the last chance to stop owing work - otherwise whenBuildsSettled() waits
      // for ever on a tile that has given up.
      this.markBuildSettled();
      throw error;
    }
  }

  private buildPhase3_MaterialInternal(): boolean {
    const terrainTile = this.terrainTile;
    let groundConfig = this.gwtAngularService.gwtAngularFacade.terrainTypeService.getGroundConfig(GwtHelper.gwtIssueNumber(terrainTile.getGroundConfigId()));
    // The ground type texture goes into the graph before the material is built. Attaching it
    // afterwards needs a second build(), which parallel shader compilation refuses while the
    // first one is still running - the sampler stays unwired and the tile renders flat green.
    const groundUtilityTexture = this.groundTypePixels
      ? GroundUtil.textureFromPixels(this.rendererService.getScene(), this.groundTypePixels)
      : null;
    this.groundMaterial = buildGroundMaterial(this.rendererService.getScene(), groundUtilityTexture);
    let asphaltMaterial = <NodeMaterial>this.babylonModelService.getBabylonMaterial(groundConfig.getAsphaltBabylonMaterialId());
    // The clouds drift over the asphalt patches as over the ground around them
    if (asphaltMaterial instanceof NodeMaterial && addCloudShadow(this.rendererService.getScene(), asphaltMaterial)) {
      Showcase.register(asphaltMaterial);
    }

    const multiMaterial = new MultiMaterial(`Ground ${groundConfig.getInternalName()}`, this.rendererService.getScene());
    multiMaterial.subMaterials[MaterialIndex.GROUND] = this.groundMaterial;
    multiMaterial.subMaterials[MaterialIndex.ASPHALT] = asphaltMaterial;
    multiMaterial.subMaterials[MaterialIndex.INLAND] = groundUtilityTexture
      ? inlandGroundMaterial(this.rendererService.getScene(), this.groundMesh, groundUtilityTexture) : this.groundMaterial;

    // Dispose placeholder material and assign the real one
    if (this.groundMesh.material instanceof StandardMaterial) {
      this.groundMesh.material.dispose();
    }
    this.groundMesh!.material = multiMaterial;

    this.groundMesh.subMeshes = [];
    const totalVertices = this.groundMesh.getTotalVertices();
    this.materialSubmeshes.forEach(materialSubmesh =>
      new SubMesh(materialSubmesh.materialIndex, 0, totalVertices, materialSubmesh.indexStart, materialSubmesh.indexCount, this.groundMesh));

    BabylonRenderServiceAccessImpl.setRazarionMetadataSimple(this.groundMesh, RazarionMetadataType.GROUND, undefined, terrainTile.getGroundConfigId());

    // Free references no longer needed
    this.groundTypePixels = null;
    this.materialSubmeshes = [];

    BabylonTerrainTileImpl.scheduleIdle(() => this.buildPhase4_WaterAndObjects());
    return true;
  }

  private buildPhase4_WaterAndObjects(): void {
    if (this.disposed) {
      return;
    }
    // In a finally: a tile that throws half way through is still a tile that will never finish,
    // and leaving the count raised would make whenBuildsSettled() unresolvable for the life of
    // the page - "Building ground..." for ever, in a studio where nothing is building any more.
    // The bot grounds are baked by the terrain helper: the tile is built when they stand.
    let botGrounds: Promise<void> = Promise.resolve();
    try {
      botGrounds = this.buildPhase4_WaterAndObjectsInternal();
    } finally {
      botGrounds.catch(error => console.error(error)).finally(() => this.markBuildSettled());
    }
  }

  /** @return the bot grounds, which stand when it resolves */
  private buildPhase4_WaterAndObjectsInternal(): Promise<void> {
    const terrainTile = this.terrainTile;
    let groundConfig = this.gwtAngularService.gwtAngularFacade.terrainTypeService.getGroundConfig(GwtHelper.gwtIssueNumber(terrainTile.getGroundConfigId()));

    if (this.hasWater) {
      this.setupWater(groundConfig);
    }

    if (terrainTile.getTerrainTileObjectLists()) {
      this.setupTerrainTileObjects(terrainTile.getTerrainTileObjectLists());
    }

    const botGrounds = this.setupBotGrounds(terrainTile.getBotGrounds());

    this.setupSprites();
    return botGrounds;
  }

  // 100 per batch took up to 44 ms in one piece on a desktop (2026-10-11)
  private static readonly TERRAIN_OBJECTS_PER_BATCH = 50;
  private static readonly TERRAIN_OBJECT_BATCH_DELAY = 16;
  /**
   * How long a tile stays hidden in the cache before its rocks and plants are disposed. Parking did not
   * make them free: on PROD 16 cached tiles held 6 000-17 000 parked instances in long sessions, and
   * within a session the phone's renderP50 still rose ~3.5 ms per 1 000 of them (RenderTelemetry
   * 16.-21.10.2026). Long enough that scrolling back and forth stays instant.
   */
  private static readonly TERRAIN_OBJECT_DROP_DELAY = 20000;

  private setupWater(groundConfig: GroundConfig): void {
    this.waterResources = this.threeJsWaterRenderService.setup(this.terrainTile.getIndex(), groundConfig, this.container, this.uv2GroundHeightMap, this.rendererService);
    this.waterMesh = this.waterResources.waterMesh;
    this.whitecapMesh = this.waterResources.whitecapMesh;
    this.applyWaterVisibility();
  }

  /** Plants and rocks of this tile as [x, z, radius, isPlant] - see spriteAnchors. */
  private collectTerrainObjectAnchors(): void {
    const lists = this.terrainTile.getTerrainTileObjectLists();
    if (!lists) {
      return;
    }
    lists.forEach(list => {
      try {
        if (!list.terrainObjectModels || list.terrainObjectModels.length === 0) {
          return;
        }
        const config = this.gwtAngularService.gwtAngularFacade.terrainTypeService.getTerrainObjectConfig(list.terrainObjectConfigId);
        const radius = config.getRadius() || 0.5;
        // By name, as for the wind: a TerrainObjectConfig has no kind
        const plant = /rock/i.test(config.getInternalName() ?? "") ? 0 : 1;
        list.terrainObjectModels.forEach(model => {
          if (!model || !model.position) {
            return;
          }
          const scale = model.scale ? model.scale.getX() : 1;
          this.spriteAnchors.push(model.position.getX(), model.position.getY(), radius * scale, plant);
        });
      } catch (error) {
        console.error(error);
      }
    });
  }

  private setupTerrainTileObjects(terrainTileObjectLists: TerrainTileObjectList[]): void {
    // Collect all terrain objects to create, then batch-process them
    const pending: { config: TerrainObjectConfig, model: TerrainObjectModel }[] = [];

    terrainTileObjectLists.forEach(terrainTileObjectList => {
      try {
        if (!terrainTileObjectList.terrainObjectModels || terrainTileObjectList.terrainObjectModels.length === 0) {
          return;
        }
        let terrainObjectConfig = this.gwtAngularService.gwtAngularFacade.terrainTypeService.getTerrainObjectConfig(terrainTileObjectList.terrainObjectConfigId);
        if (!terrainObjectConfig.getModel3DId()) {
          console.error(`TerrainObjectConfig has no model3DId: ${terrainObjectConfig.toString()}`);
          return;
        }
        terrainTileObjectList.terrainObjectModels.forEach(terrainObjectModel => {
          if (!terrainObjectModel || !terrainObjectModel.position) {
            return;
          }
          pending.push({ config: terrainObjectConfig, model: terrainObjectModel });
        });
      } catch (error) {
        console.error(terrainTileObjectList);
        console.error(error);
      }
    });

    this.terrainObjectPlacements = pending;
    if (this.terrainObjectsDropped) {
      return; // hidden long enough before this phase came: planted when the tile is shown
    }
    this.createTerrainObjectsBatched(pending, 0, this.terrainObjectGeneration);
  }

  private createTerrainObjectsBatched(pending: { config: TerrainObjectConfig, model: TerrainObjectModel }[], index: number, generation: number): void {
    if (this.disposed || generation !== this.terrainObjectGeneration) {
      return;
    }
    const end = Math.min(index + BabylonTerrainTileImpl.TERRAIN_OBJECTS_PER_BATCH, pending.length);
    // Models no longer all exist by the time the game runs (see BabylonModelService.init). A rock
    // whose glb is still on the wire is put aside rather than thrown away, and planted when it
    // lands - the tile itself, its ground and its water are already on screen by then.
    const waitingForModel: { config: TerrainObjectConfig, model: TerrainObjectModel }[] = [];
    for (let i = index; i < end; i++) {
      const { config, model } = pending[i];
      if (!this.babylonModelService.isModel3DReady(config.getModel3DId())) {
        waitingForModel.push(pending[i]);
        continue;
      }
      try {
        const terrainObject = BabylonTerrainTileImpl.createTerrainObject(model, config, this.babylonModelService, this.container);
        this.terrainObjectNodes.push(terrainObject);
        if (!this.active) {
          // A tile can be scrolled away again while its objects are still streaming in. Those
          // instances would otherwise be born unparked and keep costing per-frame work until the
          // tile is next shown and hidden.
          ParkedMeshFilter.parkAll(terrainObject.getChildMeshes(false), true);
        }
        // Shadow casting is handled centrally on the source-mesh template in
        // BabylonModelService — instances are auto-included by the ShadowGenerator.
        // No per-instance ActionManager is attached: with ~1500 hardware instances each
        // carrying its own ActionManager, Babylon's pointer-move pipeline becomes
        // O(instances) per pointer event and the framerate collapses on mouse motion.
      } catch (error) {
        console.error(error);
      }
    }
    this.plantWhenModelsArrive(waitingForModel, generation);
    if (end < pending.length) {
      setTimeout(() => this.createTerrainObjectsBatched(pending, end, generation), BabylonTerrainTileImpl.TERRAIN_OBJECT_BATCH_DELAY);
    }
  }

  private scheduleTerrainObjectDrop(): void {
    // The editor moves the planted nodes themselves; replanting from the tile's models would undo that
    if (this.disposed || this.terrainObjectDropTimer || this.rendererService.needsGroundMeshAtOnce()) {
      return;
    }
    this.terrainObjectDropTimer = setTimeout(() => {
      this.terrainObjectDropTimer = null;
      this.dropTerrainObjects();
    }, BabylonTerrainTileImpl.TERRAIN_OBJECT_DROP_DELAY);
  }

  private cancelTerrainObjectDrop(): void {
    if (this.terrainObjectDropTimer) {
      clearTimeout(this.terrainObjectDropTimer);
      this.terrainObjectDropTimer = null;
    }
  }

  /**
   * Disposes the rocks and plants of a tile that has stayed hidden; ground, water, sprites and bot
   * grounds stay, so showing the tile again only has to plant them anew (replantTerrainObjects).
   * The nodes are switched off at once and disposed in batches: each instance takes itself off the
   * shadow map's render list with an indexOf over that whole list, too much for one frame.
   */
  private dropTerrainObjects(): void {
    if (this.disposed || this.active || this.terrainObjectsDropped) {
      return;
    }
    this.terrainObjectGeneration++;
    this.pendingModelRequests.forEach(cancel => cancel());
    this.pendingModelRequests.clear();
    this.terrainObjectsDropped = true;
    const nodes = this.terrainObjectNodes;
    this.terrainObjectNodes = [];
    nodes.forEach(node => node.setEnabled(false));
    this.disposeTerrainObjectsBatched(nodes, 0);
  }

  private disposeTerrainObjectsBatched(nodes: TransformNode[], index: number): void {
    if (this.disposed) {
      return; // the container took them along
    }
    const end = Math.min(index + BabylonTerrainTileImpl.TERRAIN_OBJECTS_PER_BATCH, nodes.length);
    for (let i = index; i < end; i++) {
      if (!nodes[i].isDisposed()) {
        nodes[i].dispose(false, false);
      }
    }
    if (end < nodes.length) {
      setTimeout(() => this.disposeTerrainObjectsBatched(nodes, end), BabylonTerrainTileImpl.TERRAIN_OBJECT_BATCH_DELAY);
    }
  }

  private replantTerrainObjects(): void {
    if (!this.terrainObjectsDropped) {
      return;
    }
    this.terrainObjectsDropped = false;
    this.createTerrainObjectsBatched(this.terrainObjectPlacements, 0, this.terrainObjectGeneration);
  }

  /**
   * Subscribe once per still-missing model and replant that model's objects when it arrives.
   * Grouped by model rather than per object: one glb typically carries every rock on the tile,
   * and one subscription per placement would mean hundreds of callbacks for a single load.
   */
  private plantWhenModelsArrive(waiting: { config: TerrainObjectConfig, model: TerrainObjectModel }[], generation: number): void {
    if (waiting.length === 0) {
      return;
    }
    const byModel3DId = new Map<number, { config: TerrainObjectConfig, model: TerrainObjectModel }[]>();
    waiting.forEach(entry => {
      const model3DId = entry.config.getModel3DId();
      const group = byModel3DId.get(model3DId);
      if (group) {
        group.push(entry);
      } else {
        byModel3DId.set(model3DId, [entry]);
      }
    });
    byModel3DId.forEach((group, model3DId) => {
      // The handle is held in a box because requestModel3D answers synchronously for a model that
      // can never arrive, i.e. before the returned cancel function exists.
      const handle: { cancel?: () => void } = {};
      let settled = false;
      handle.cancel = this.babylonModelService.requestModel3D(model3DId, ready => {
        settled = true;
        if (handle.cancel) {
          this.pendingModelRequests.delete(handle.cancel);
        }
        if (ready && !this.disposed) {
          this.createTerrainObjectsBatched(group, 0, generation);
        }
      });
      if (!settled) {
        this.pendingModelRequests.add(handle.cancel);
      }
    });
  }

  private setupHeightForTerrainObject(terrainObjectModel: TerrainObjectModel): number {
    let ray = new Ray(new Vector3(terrainObjectModel.position.getX(), -100, terrainObjectModel.position.getY()), new Vector3(0, 1, 0), 1000);
    let pickingInfo = this.groundMesh.intersects(ray);
    if (pickingInfo.hit) {
      return pickingInfo.pickedPoint!.y;
    } else {
      console.warn(`TerrainObject ${terrainObjectModel.terrainObjectId} not on ground`);
      return 0;
    }
  }

  public static createTerrainObject(terrainObjectModel: TerrainObjectModel, terrainObjectConfig: TerrainObjectConfig, babylonModelService: BabylonModelService, parent: Nullable<Node>): TransformNode {
    const terrainObjectModelTransform = new TransformNode(`TerrainObject (${terrainObjectModel.terrainObjectId})`);
    BabylonRenderServiceAccessImpl.setRazarionMetadataSimple(terrainObjectModelTransform, RazarionMetadataType.TERRAIN_OBJECT, terrainObjectModel.terrainObjectId, terrainObjectConfig.getId());
    terrainObjectModelTransform.setParent(parent);
    parent?.getChildren().push(terrainObjectModelTransform);
    terrainObjectModelTransform.position.set(
      terrainObjectModel.position.getX(),
      terrainObjectModel.position.getZ(),
      terrainObjectModel.position.getY());
    if (terrainObjectModel.scale) {
      terrainObjectModelTransform.scaling.set(
        terrainObjectModel.scale.getX(),
        terrainObjectModel.scale.getZ(),
        terrainObjectModel.scale.getY());
    }
    if (terrainObjectModel.rotation) {
      terrainObjectModelTransform.rotationQuaternion = null;
      terrainObjectModelTransform.rotation.set(
        terrainObjectModel.rotation.getX(),
        terrainObjectModel.rotation.getZ(),
        terrainObjectModel.rotation.getY());
    }
    // Static-model path: hardware-instanced TerrainObjects share geometry+material across
    // all placements, so 1500 trees collapse to ~1 draw call per source mesh in both the
    // main and shadow passes.
    // Everything but the rocks is a plant and sways. By name, since a TerrainObjectConfig has no kind.
    const plant = !/rock/i.test(terrainObjectConfig.getInternalName() ?? "");
    const instanceRoot = babylonModelService.instantiateStaticModel(terrainObjectConfig.getModel3DId(), terrainObjectModelTransform, plant);
    instanceRoot.name = `TerrainObject '${terrainObjectConfig.getInternalName()} (${terrainObjectConfig.getId()})'`;

    return terrainObjectModelTransform;
  }

  addToScene(): void {
    this.active = true;
    this.cancelTerrainObjectDrop();
    this.replantTerrainObjects();
    this.applyActiveState();
    const included = this.rendererService.directionalLight.includedOnlyMeshes;
    if (!included.includes(this.groundMesh)) {
      included.push(this.groundMesh);
    }
    // Bot ground boxes are deliberately NOT re-registered here. Each box is
    // added to `includedOnlyMeshes` once at creation (see createBotGroundBox)
    // and left there for its lifetime. Mutating the list on tile add/remove
    // caused sibling bot grounds (sharing the same NodeMaterial) to go dark
    // when an adjacent tile scrolled out of view — the shared LightBlock
    // effect state was apparently re-evaluated across all users of the
    // material, breaking the light binding for the still-visible boxes.
    this.rendererService.addTerrainTileToScene(this);
  }

  removeFromScene(): void {
    this.active = false;
    this.applyActiveState();
    const included = this.rendererService.directionalLight.includedOnlyMeshes;
    const index = included.indexOf(this.groundMesh);
    if (index !== -1) {
      included.splice(index, 1);
    }
    this.rendererService.removeTerrainTileFromScene(this);
    this.scheduleTerrainObjectDrop();
  }

  /**
   * Applies the current active flag to everything the tile owns so a cached-but-hidden tile costs
   * ~nothing per frame while staying instantly re-showable:
   *  - container.setEnabled() disables/enables the whole mesh subtree (ground, water, whitecap,
   *    bot-ground boxes, terrain-object instances).
   *  - Sprite managers are scene-level (not container children), so they are explicitly removed
   *    from / re-added to scene.spriteManagers — otherwise their up-to-2500 sprites keep rendering.
   *  - Every mesh the tile owns is parked (see {@link ParkedMeshFilter}), which is what actually
   *    makes "costs ~nothing per frame" true: setEnabled alone leaves the meshes in scene.meshes,
   *    and PROD telemetry showed the frame time following that array rather than what is drawn.
   *
   * The mesh list is read from the container on every call rather than cached, because terrain
   * objects are still being created in batches while a tile can already be scrolled away again.
   */
  private applyActiveState(): void {
    if (this.disposed) {
      return;
    }
    this.container.setEnabled(this.active);
    ParkedMeshFilter.parkAll(this.container.getChildMeshes(false), !this.active);
    const managers = this.rendererService.getScene().spriteManagers;
    if (managers) {
      this.spriteManagers.forEach(spriteManager => {
        const idx = managers.indexOf(spriteManager);
        if (this.active && idx === -1) {
          managers.push(spriteManager);
        } else if (!this.active && idx !== -1) {
          managers.splice(idx, 1);
        }
      });
    }
  }

  /**
   * Releases every GPU/scene resource this tile allocated. Called when a tile is evicted from the
   * terrain cache (see TerrainUiService) or on planet teardown. Shared resources (asphalt & water
   * NodeMaterials, static-model templates) are deliberately left untouched — only PER-TILE
   * resources are freed. Idempotent.
   */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    // A tile dropped mid-build owes nothing any more - without this a scene switch would leave
    // whenBuildsSettled() waiting forever on tiles that no longer exist.
    this.markBuildSettled();
    this.cancelTerrainObjectDrop();
    this.pendingModelRequests.forEach(cancel => cancel());
    this.pendingModelRequests.clear();
    this.terrainObjectNodes = [];
    this.terrainObjectPlacements = [];

    // Detach meshes from the directional light so it never holds references to disposed meshes.
    const included = this.rendererService.directionalLight.includedOnlyMeshes;
    const removeFromIncluded = (mesh: Mesh) => {
      const idx = included.indexOf(mesh);
      if (idx !== -1) {
        included.splice(idx, 1);
      }
    };
    removeFromIncluded(this.groundMesh);
    this.botGroundMeshes.forEach(removeFromIncluded);
    this.botGroundPropMeshes.forEach(mesh => this.rendererService.shadowGenerator?.removeShadowCaster(mesh, false));
    this.botGroundPropMeshes = [];

    // Sprite managers: pull out of scene.spriteManagers (if still in) and dispose (frees sprites +
    // sprite-sheet texture).
    const managers = this.rendererService.getScene().spriteManagers;
    this.spriteManagers.forEach(spriteManager => {
      if (managers) {
        const idx = managers.indexOf(spriteManager);
        if (idx !== -1) {
          managers.splice(idx, 1);
        }
      }
      spriteManager.dispose();
    });
    this.spriteManagers = [];

    // Water resources: the materials and the reflection are the scene's (see WaterTileResources);
    // the water/whitecap meshes are disposed with the container below.
    if (this.waterResources) {
      this.waterResources.dispose();
      this.waterResources = null;
    }
    this.waterMesh = null;

    // Per-tile ground NodeMaterial + all its textures (incl. the GroundUtility texture). Disposing
    // it also removes the foam onBeforeRender observer via the material's onDispose hook.
    if (this.groundMaterial) {
      this.groundMaterial.dispose(false, true);
      this.groundMaterial = null;
    }

    // The ground mesh's material wrapper. If the heavy build already ran it is the per-tile
    // MultiMaterial (dispose the wrapper only — its ASPHALT sub-material is a shared model
    // material). If the tile was disposed before the build finished it is still the placeholder
    // StandardMaterial (per-tile, dispose fully).
    const groundMeshMaterial = this.groundMesh.material;
    if (groundMeshMaterial instanceof MultiMaterial) {
      groundMeshMaterial.dispose(false, false, false);
    } else if (groundMeshMaterial instanceof StandardMaterial) {
      groundMeshMaterial.dispose();
    }

    // Dispose the whole subtree WITHOUT disposing materials/textures (handled selectively above or
    // shared). This releases the ground mesh, water & whitecap meshes, bot-ground boxes and every
    // hardware-instanced terrain object; the shared static-model templates stay alive.
    this.container.dispose(false, false);

    this.rendererService.onTerrainTileDisposed(this);

    this.botGroundMeshes = [];
    this.groundHeights = [];
    this.shoreDistances = [];
    this.botGroundBoxes = null;
    this.decalBoxes = null;
  }

  /**
   * The height of the surface a vertical ray would hit at a world point inside this tile, as far as
   * ground and water go: the ground on the triangle computeTileMesh lays there - every quad is
   * (bL, bR, tL) and (bR, tR, tL) - and the water surface (0) where the tile has its water mesh.
   * Bot-ground plates are not counted. Null outside the tile or before its heights are there.
   */
  surfaceHeightAt(worldX: number, worldZ: number): number | null {
    const size = BabylonTerrainTileImpl.NODE_X_COUNT;
    const lx = worldX - this.tileXOffset, lz = worldZ - this.tileYOffset;
    if (!(lx >= 0 && lz >= 0 && lx <= size && lz <= size) || this.groundHeights.length === 0) {
      return null;
    }
    const x = Math.min(Math.floor(lx), size - 1), z = Math.min(Math.floor(lz), size - 1);
    const fx = lx - x, fz = lz - z, nodes = size + 1, h = this.groundHeights;
    const bL = h[x + z * nodes], bR = h[x + 1 + z * nodes], tL = h[x + (z + 1) * nodes], tR = h[x + 1 + (z + 1) * nodes];
    const ground = fx + fz <= 1
      ? bL + (bR - bL) * fx + (tL - bL) * fz
      : tR + (tL - tR) * (1 - fx) + (bR - tR) * (1 - fz);
    return this.waterMesh ? Math.max(ground, BabylonTerrainTileImpl.WATER_LEVEL) : ground;
  }

  /**
   * The ground at a world point inside this tile as a downward ray picking the ground mesh finds
   * it: the height and the normal on the triangle computeTileMesh lays there, the normal
   * interpolated from the triangle's vertex normals like PickingInfo.getNormal(true) does. Water and
   * bot-ground plates are not counted. Null outside the tile or before its mesh is there.
   * <p>
   * A unit asked a ray pick for this on every position it was given, to stand along the slope - and
   * the pick runs the ray through every triangle of the ground mesh: on a Pixel 7 in a fight a
   * second of every minute, 25-45 ms of each tick while units drive (2026-11-27).
   */
  groundAt(worldX: number, worldZ: number): { height: number, normal: Vector3 } | null {
    const size = BabylonTerrainTileImpl.NODE_X_COUNT;
    const lx = worldX - this.tileXOffset, lz = worldZ - this.tileYOffset;
    const n = this.groundNormals;
    if (!(lx >= 0 && lz >= 0 && lx <= size && lz <= size) || this.groundHeights.length === 0 || !n) {
      return null;
    }
    const x = Math.min(Math.floor(lx), size - 1), z = Math.min(Math.floor(lz), size - 1);
    const fx = lx - x, fz = lz - z, nodes = size + 1, h = this.groundHeights;
    const bL = x + z * nodes, bR = bL + 1, tL = bL + nodes, tR = tL + 1;
    // The weights of the triangle's three vertices - the same split as surfaceHeightAt
    let i0: number, i1: number, i2: number, w0: number, w1: number, w2: number;
    if (fx + fz <= 1) {
      i0 = bL; i1 = bR; i2 = tL;
      w0 = 1 - fx - fz; w1 = fx; w2 = fz;
    } else {
      i0 = tR; i1 = tL; i2 = bR;
      w0 = fx + fz - 1; w1 = 1 - fx; w2 = 1 - fz;
    }
    const height = h[i0] * w0 + h[i1] * w1 + h[i2] * w2;
    const normal = new Vector3(
      n[i0 * 3] * w0 + n[i1 * 3] * w1 + n[i2 * 3] * w2,
      n[i0 * 3 + 1] * w0 + n[i1 * 3 + 1] * w1 + n[i2 * 3 + 1] * w2,
      n[i0 * 3 + 2] * w0 + n[i1 * 3 + 2] * w1 + n[i2 * 3 + 2] * w2);
    normal.normalize();
    return {height, normal};
  }

  /** Whether a bot-ground plate may be at this world point (its gravel bed included). */
  mayHaveBotGroundAt(worldX: number, worldZ: number): boolean {
    return this.insideBotGround(worldX, worldZ);
  }

  /** The MaterialIndex (0 ground, 1 asphalt) of a ground quad, row-major, or -1 before the tile is built. */
  getGroundQuadMaterialIndex(quad: number): number {
    return this.groundQuadMaterials ? this.groundQuadMaterials[quad] : -1;
  }

  getGroundMesh(): Mesh {
    return this.groundMesh;
  }

  setWaterVisible(visible: boolean): void {
    this.waterVisible = visible;
    this.applyWaterVisibility();
  }

  private applyWaterVisibility(): void {
    if (this.waterMesh) {
      this.waterMesh.setEnabled(this.waterVisible);
    }
    if (this.whitecapMesh) {
      this.whitecapMesh.setEnabled(this.waterVisible);
    }
  }

  updateGroundTypeTexture(positions: number[]): void {
    if (this.disposed || !this.groundMaterial) {
      return;
    }

    const groundUtilityBlock = <TextureBlock>this.groundMaterial.getBlockByName("GroundUtility");
    if (!groundUtilityBlock) {
      return;
    }

    const groundUtil = new GroundUtil();
    const xCount = (BabylonTerrainTileImpl.NODE_X_COUNT / BabylonTerrainTileImpl.NODE_SIZE) + 1;
    const yCount = (BabylonTerrainTileImpl.NODE_Y_COUNT / BabylonTerrainTileImpl.NODE_SIZE) + 1;

    let minHeight = Number.POSITIVE_INFINITY;
    for (let y = 0; y < yCount; y++) {
      for (let x = 0; x < xCount; x++) {
        const index = (x + y * xCount) * 3;
        const height = positions[index + 1]; // y-component is height
        minHeight = Math.min(minHeight, height);
        groundUtil.addHeightAt(height, x, y);
      }
    }
    // The editor lowered a dry tile below the water level: it needs the water it was built without.
    if (!this.waterMesh && BabylonTerrainTileImpl.needsWater(minHeight)) {
      this.hasWater = true;
      this.setupWater(this.gwtAngularService.gwtAngularFacade.terrainTypeService.getGroundConfig(
        GwtHelper.gwtIssueNumber(this.terrainTile.getGroundConfigId())));
    }

    // Dispose old texture to prevent memory leak
    if (groundUtilityBlock.texture) {
      groundUtilityBlock.texture.dispose();
    }

    groundUtilityBlock.texture = groundUtil.createGroundTypeTexture(this.rendererService.getScene(), this.pathMask, this.vegetationMask);
    this.groundMaterial.build();

    // Update water UV2 for transparency
    if (this.waterMesh) {
      BabylonWaterRenderService.updateWaterUV2(this.waterMesh, positions);
    }
  }

  private meshApplied = false;

  /** Puts the vertex data of computeTileMesh on the ground mesh, with one sub mesh per material. */
  private applyTileMesh(mesh: TileMesh): void {
    const vertexData = new VertexData();
    vertexData.positions = mesh.positions;
    vertexData.normals = mesh.normals;
    vertexData.uvs = mesh.uvs;
    vertexData.indices = mesh.indices;
    vertexData.applyToMesh(this.groundMesh, true);
    this.groundNormals = mesh.normals;
    this.groundQuadMaterials = mesh.quadMaterials;
    this.uv2GroundHeightMap = mesh.waterUv2;
    this.materialSubmeshes = [];
    if (mesh.groundIndexCount > 0) {
      this.materialSubmeshes.push({materialIndex: MaterialIndex.GROUND, indexStart: 0, indexCount: mesh.groundIndexCount});
    }
    if (mesh.inlandIndexCount > 0) {
      this.materialSubmeshes.push({materialIndex: MaterialIndex.INLAND, indexStart: mesh.groundIndexCount, indexCount: mesh.inlandIndexCount});
    }
    if (mesh.asphaltIndexCount > 0) {
      this.materialSubmeshes.push({materialIndex: MaterialIndex.ASPHALT, indexStart: mesh.groundIndexCount + mesh.inlandIndexCount, indexCount: mesh.asphaltIndexCount});
    }
    this.meshApplied = true;
  }






  // Same bridge-avoidance as bot grounds: cache decal extents once per tile as a flat
  // [minX,minY,maxX,maxY,...] array so the sprite loop never reads Java decal proxies per sprite.
  private getDecalBoxes(): Float64Array {
    if (this.decalBoxes !== null) {
      return this.decalBoxes;
    }
    const coords: number[] = [];
    const decals = this.terrainTile.getBabylonDecals();
    if (decals) {
      decals.forEach(decal => {
        coords.push(decal.xPos, decal.yPos, decal.xPos + decal.xSize, decal.yPos + decal.ySize);
      });
    }
    this.decalBoxes = new Float64Array(coords);
    return this.decalBoxes;
  }

  // Pure-JS point-in-decal test against the cached flat array.
  private insideAnyDecal(x: number, y: number): boolean {
    const boxes = this.decalBoxes ?? this.getDecalBoxes();
    for (let i = 0; i < boxes.length; i += 4) {
      if (x >= boxes[i] && x < boxes[i + 2] && y >= boxes[i + 1] && y < boxes[i + 3]) {
        return true;
      }
    }
    return false;
  }

  /**
   * Materialise every bot-ground box (positions + slope boxes) into a flat [minX,minY,maxX,maxY,...]
   * array. This is the ONLY place that crosses the WASM↔JS bridge for bot grounds; it runs once per
   * tile (lazily, on the first sprite). Each box is BOT_BOX_LENGTH wide, centred on its position, the
   * flat ones widened by the closed part of the gravel bed around them (no sprites grow there either).
   */
  private getBotGroundBoxes(): Float64Array {
    if (this.botGroundBoxes !== null) {
      return this.botGroundBoxes;
    }
    const half = BabylonTerrainTileImpl.BOT_BOX_LENGTH / 2;
    const coords: number[] = [];
    const botGrounds = this.terrainTile.getBotGrounds();
    if (botGrounds) {
      botGrounds.forEach(botGround => {
        if (botGround.positions) {
          botGround.positions.forEach(position => {
            // Skip invalid positions
            if (!position || typeof position.getX !== 'function' || typeof position.getY !== 'function') {
              return;
            }
            const posX = position.getX();
            const posY = position.getY();
            if (typeof posX !== 'number' || typeof posY !== 'number' || isNaN(posX) || isNaN(posY)) {
              return;
            }
            // The gravel bed counts too: no grass through the closed part of it
            coords.push(posX - half - GRAVEL_FULL, posY - half - GRAVEL_FULL, posX + half + GRAVEL_FULL, posY + half + GRAVEL_FULL);
          });
        }
        if (botGround.botGroundSlopeBoxes) {
          botGround.botGroundSlopeBoxes.forEach(groundSlopeBox => {
            // Skip invalid slope boxes
            if (!groundSlopeBox || typeof groundSlopeBox.xPos !== 'number' || typeof groundSlopeBox.yPos !== 'number' ||
                isNaN(groundSlopeBox.xPos) || isNaN(groundSlopeBox.yPos)) {
              return;
            }
            coords.push(groundSlopeBox.xPos - half, groundSlopeBox.yPos - half,
              groundSlopeBox.xPos + half, groundSlopeBox.yPos + half);
          });
        }
      });
    }
    this.botGroundBoxes = new Float64Array(coords);
    return this.botGroundBoxes;
  }

  // Pure-JS point-in-box test against the cached flat array — no bridge crossings in the hot loop.
  // Box semantics match the original insideBotGroundPosition: minX <= x < maxX, minY <= y < maxY.
  private insideBotGround(x: number, y: number): boolean {
    const boxes = this.botGroundBoxes ?? this.getBotGroundBoxes();
    for (let i = 0; i < boxes.length; i += 4) {
      if (x >= boxes[i] && x < boxes[i + 2] && y >= boxes[i + 1] && y < boxes[i + 3]) {
        return true;
      }
    }
    return false;
  }

  /**
   * Computes shore direction from ground height gradient and stores the angle in UV2.y.
   * The gradient of ground height points uphill (toward shore).
   * UV2 layout: [height0, angle0, height1, angle1, ...]
   */
  /** See computeShoreDirections in tile-ground-compute.ts. */
  public static computeShoreDirections(uv2: number[], xCount: number, yCount: number): void {
    computeShoreDirections(uv2, xCount, yCount);
  }


  /**
   * The worker's packed relief as UV3: x = sky visibility (0..1, 1 = open sky), y = curvature (-1 hollow ..
   * +1 crest). Without it (older worker, editor) every node counts as open and flat, which draws the ground
   * as it was before relief existed.
   */
  public static reliefUv3(relief: Uint16Array | null, count: number): Float32Array {
    const uv3 = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const value = relief && relief.length === count ? relief[i] : 0xFF80;
      uv3[i * 2] = (value >> 8) / 255;
      uv3[i * 2 + 1] = (value & 0xFF) / 127.5 - 1;
    }
    return uv3;
  }

  public static setupHeight(index: number, groundHeightMap: Uint16Array): number {
    if (!groundHeightMap || groundHeightMap[index] === undefined) {
      return BabylonTerrainTileImpl.HEIGHT_DEFAULT;
    } else {
      const uin16Height = groundHeightMap && groundHeightMap[index] || 0;
      return BabylonTerrainTileImpl.uint16ToHeight(uin16Height);
    }
  }


  // See: GWT Java Code TerrainUtil.uint16ToHeight
  public static uint16ToHeight(uint16: number): number {
    return uint16 * BabylonTerrainTileImpl.HEIGHT_PRECISION + BabylonTerrainTileImpl.HEIGHT_MIN;
  }

  // See: GWT Java Code TerrainUtil.heightToUnit16
  public static heightToUnit16(height: number): number {
    let value = (height - BabylonTerrainTileImpl.HEIGHT_MIN) / BabylonTerrainTileImpl.HEIGHT_PRECISION;
    return Math.round(value * 10) / 10
  }

  private botGroundMeshes: Mesh[] = [];
  // Shadow casters among them (the props), to be taken out of the shadow map again
  private botGroundPropMeshes: Mesh[] = [];

  // Scene-global so every tile that shows a bot ground uses the same materials: one shared side
  // material ("BotGround side") and one top material per bot ground, since each top carries its
  // own baked markings (bot-ground-markings.ts). Keyed by the bot ground's boxes; re-created if the
  // scene was disposed and replaced.
  private static sharedBotGroundScene: Nullable<any> = null;
  private static sharedBotGroundSideMaterial: Nullable<NodeMaterial> = null;
  private static botGroundMaterials = new Map<string, Promise<{ plate: MultiMaterial, gravel: NodeMaterial }>>();

  private botGroundMaterial(footprints: BotGroundFootprint[]): Promise<{ plate: MultiMaterial, gravel: NodeMaterial }> {
    const scene = this.rendererService.getScene();
    if (BabylonTerrainTileImpl.sharedBotGroundScene !== scene || !BabylonTerrainTileImpl.sharedBotGroundSideMaterial) {
      BabylonTerrainTileImpl.sharedBotGroundScene = scene;
      BabylonTerrainTileImpl.sharedBotGroundSideMaterial = buildBotGroundSideMaterial(scene);
      BabylonTerrainTileImpl.botGroundMaterials = new Map();
    }
    const key = footprints.map(f => `${f.x},${f.z},${f.yRot},${f.zRot}`).join(";");
    let materials = BabylonTerrainTileImpl.botGroundMaterials.get(key);
    if (!materials) {
      const name = `BotGround ${footprints[0].x},${footprints[0].z}`;
      const sideMaterial = BabylonTerrainTileImpl.sharedBotGroundSideMaterial;
      const pending = TerrainHelper.computeBotGroundMarkings(footprints).then(pixels => {
        if (scene.isDisposed) {
          throw new Error(`${name}: scene disposed while the markings were baked`);
        }
        const markings = botGroundMarkingsTextures(scene, `${name} markings`, pixels);
        const multi = new MultiMaterial(`${name} multi`, scene);
        multi.subMaterials.push(sideMaterial);
        multi.subMaterials.push(buildBotGroundTopMaterial(scene, markings));
        return {plate: multi, gravel: buildBotGroundGravelMaterial(scene, `${name} gravel`, markings)};
      });
      // A failed bake is not kept: the next tile showing this bot ground tries again
      pending.catch(() => {
        if (BabylonTerrainTileImpl.botGroundMaterials.get(key) === pending) {
          BabylonTerrainTileImpl.botGroundMaterials.delete(key);
        }
      });
      materials = pending;
      BabylonTerrainTileImpl.botGroundMaterials.set(key, materials);
    }
    return materials;
  }

  // Builds a BOT_BOX_LENGTH cube with its origin at the top face, matching
  // the editor box layout so `botGround.height` aligns the top with the ground.
  // Top face (+Y) = material index 1 (top), the other 5 faces = material index 0 (side).
  // Box face index order: +Z, -Z, +X, -X, +Y, -Y, 6 indices per face — top occupies [24..30).
  private createBotGroundBox(name: string, material: MultiMaterial): Mesh {
    const scene = this.rendererService.getScene();
    const box = MeshBuilder.CreateBox(name, {size: BabylonTerrainTileImpl.BOT_BOX_LENGTH}, scene);
    box.position.y = -BabylonTerrainTileImpl.BOT_BOX_LENGTH / 2.0;
    box.bakeCurrentTransformIntoVertices();
    box.position.y = 0;
    box.parent = this.container;
    box.receiveShadows = true;
    // Ground, not a model: the scene sky light washed the bot-ground plates out to white.
    scene.getLightByName(BabylonRenderServiceAccessImpl.SKY_LIGHT_NAME)?.excludedMeshes.push(box);

    box.material = material;

    const totalVertices = box.getTotalVertices();
    box.subMeshes = [];
    new SubMesh(0, 0, totalVertices, 0, 24, box);
    new SubMesh(1, 0, totalVertices, 24, 6, box);
    new SubMesh(0, 0, totalVertices, 30, 6, box);

    // The directional light uses includedOnlyMeshes — unregistered meshes
    // render black. Track the box so removeFromScene can detach it again.
    const included = this.rendererService.directionalLight.includedOnlyMeshes;
    if (!included.includes(box)) {
      included.push(box);
    }
    this.botGroundMeshes.push(box);

    return box;
  }

  private setupBotGrounds(botGrounds: BotGround[]): Promise<void> {
    if (!botGrounds) {
      return Promise.resolve();
    }
    const built: Promise<void>[] = [];
    botGrounds.forEach((botGround: BotGround) => {
      if (!botGround || !botGround.positions) {
        return;
      }
      const flats: { x: number, z: number }[] = [];
      botGround.positions.forEach((position) => {
        // Skip invalid positions
        if (!position || typeof position.getX !== 'function' || typeof position.getY !== 'function') {
          return;
        }
        const posX = position.getX();
        const posY = position.getY();
        if (typeof posX !== 'number' || typeof posY !== 'number' || isNaN(posX) || isNaN(posY)) {
          return;
        }
        flats.push({x: posX, z: posY});
      });
      const slopes = (botGround.botGroundSlopeBoxes || []).filter(botGroundSlopeBox =>
        // Skip invalid slope boxes
        botGroundSlopeBox && typeof botGroundSlopeBox.xPos === 'number' && typeof botGroundSlopeBox.yPos === 'number' &&
        !isNaN(botGroundSlopeBox.xPos) && !isNaN(botGroundSlopeBox.yPos));
      const footprints: BotGroundFootprint[] = flats.map(flat => ({x: flat.x, z: flat.z, yRot: 0, zRot: 0}))
        .concat(slopes.map(slope => ({x: slope.xPos, z: slope.yPos, yRot: slope.yRot, zRot: slope.zRot})));
      if (footprints.length === 0) {
        return;
      }
      built.push(this.botGroundMaterial(footprints).then(materials => {
        if (this.disposed) {
          return;
        }
        const material = materials.plate;
        this.createBotGroundGravel(flats, slopes.map(slope => ({x: slope.xPos, z: slope.yPos})), materials.gravel);
        this.createBotGroundProps(flats, slopes.map(slope => ({x: slope.xPos, z: slope.yPos})), botGround.height);

        let botGroundNorm = new Vector3(0, 1, 0).normalize();
        flats.forEach(flat => {
          const box = this.createBotGroundBox(`BotGround ${flat.x},${flat.z}`, material);
          box.position = new Vector3(flat.x, botGround.height, flat.z);
          BabylonRenderServiceAccessImpl.setRazarionMetadata(box, {
            type: RazarionMetadataType.BOT_GROUND,
            configId: undefined,
            id: undefined,
            editorHintTerrainObjectPosition: undefined,
            botGroundNorm: botGroundNorm
          });
        });
        slopes.forEach(botGroundSlopeBox => {
          const x = -Math.sin(botGroundSlopeBox.zRot) * Math.cos(botGroundSlopeBox.yRot);
          const y = Math.cos(botGroundSlopeBox.zRot);
          const z = Math.sin(botGroundSlopeBox.zRot) * Math.sin(botGroundSlopeBox.yRot);
          let botGroundNorm = new Vector3(x, y, z).normalize();

          const box = this.createBotGroundBox(`Slope BotGround ${botGroundSlopeBox.xPos},${botGroundSlopeBox.yPos}`, material);
          box.position = new Vector3(botGroundSlopeBox.xPos, botGroundSlopeBox.height, botGroundSlopeBox.yPos);
          box.rotationQuaternion = null;
          box.rotation.y = botGroundSlopeBox.yRot;
          box.rotation.z = botGroundSlopeBox.zRot;
          BabylonRenderServiceAccessImpl.setRazarionMetadata(box, {
            type: RazarionMetadataType.BOT_GROUND,
            configId: undefined,
            id: undefined,
            editorHintTerrainObjectPosition: undefined,
            botGroundNorm: botGroundNorm
          });
        });
        if (!this.active) {
          // Scrolled away while the markings were baked: park what was just made, as the rest
          this.applyActiveState();
        }
      }));
    });
    return Promise.all(built).then(() => undefined);
  }

  /**
   * The gravel bed around a bot ground: cells of GRAVEL_CELL along the outline of the flat boxes,
   * draped over this tile's terrain a little above it; the material thins the pebbles out towards the
   * edge (bot-ground-gravel-material.ts). Only the cells inside this tile - a neighbouring tile lays
   * its own part. None next to the ramps.
   */
  private createBotGroundGravel(flats: { x: number, z: number }[], slopes: { x: number, z: number }[], material: Material) {
    const half = BabylonTerrainTileImpl.BOT_BOX_LENGTH / 2, cell = BabylonTerrainTileImpl.GRAVEL_CELL;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    flats.forEach(flat => {
      minX = Math.min(minX, flat.x - half - GRAVEL_REACH);
      minZ = Math.min(minZ, flat.z - half - GRAVEL_REACH);
      maxX = Math.max(maxX, flat.x + half + GRAVEL_REACH);
      maxZ = Math.max(maxZ, flat.z + half + GRAVEL_REACH);
    });
    minX = Math.max(minX, this.tileXOffset);
    minZ = Math.max(minZ, this.tileYOffset);
    maxX = Math.min(maxX, this.tileXOffset + BabylonTerrainTileImpl.NODE_X_COUNT);
    maxZ = Math.min(maxZ, this.tileYOffset + BabylonTerrainTileImpl.NODE_Y_COUNT);
    const positions: number[] = [], indices: number[] = [];
    for (let z = Math.floor(minZ / cell) * cell; z < maxZ; z += cell) {
      for (let x = Math.floor(minX / cell) * cell; x < maxX; x += cell) {
        const cx = x + cell / 2, cz = z + cell / 2;
        // Chessboard distance to the plate: square corners, like the bed in the bake
        let distance = Infinity;
        for (const flat of flats) {
          distance = Math.min(distance, Math.max(Math.abs(cx - flat.x), Math.abs(cz - flat.z)) - half);
        }
        if (distance <= 0 || distance >= GRAVEL_REACH
          || slopes.some(slope => Math.max(Math.abs(cx - slope.x), Math.abs(cz - slope.z)) < half + GRAVEL_REACH)) {
          continue;
        }
        const first = positions.length / 3;
        for (const [px, pz] of [[x, z], [x + cell, z], [x + cell, z + cell], [x, z + cell]]) {
          positions.push(px, this.getHeightSmooth(px, pz) + BabylonTerrainTileImpl.GRAVEL_LIFT, pz);
        }
        // Same winding as the ground mesh (computeTileMesh), or the cells face down and are culled
        indices.push(first, first + 1, first + 3, first + 1, first + 2, first + 3);
      }
    }
    if (indices.length === 0) {
      return;
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const vertexData = new VertexData();
    vertexData.positions = positions;
    vertexData.indices = indices;
    vertexData.normals = normals;
    const scene = this.rendererService.getScene();
    const gravel = new Mesh("BotGround gravel", scene);
    vertexData.applyToMesh(gravel);
    gravel.parent = this.container;
    gravel.receiveShadows = true;
    gravel.material = material;
    gravel.setEnabled(Showcase.isOn("botGravel"));
    scene.getLightByName(BabylonRenderServiceAccessImpl.SKY_LIGHT_NAME)?.excludedMeshes.push(gravel);
    this.rendererService.directionalLight.includedOnlyMeshes.push(gravel);
    this.botGroundMeshes.push(gravel);
  }

  /**
   * Containers, barrels, crates, tanks, lamps and a mast on the plate (bot-ground-props.ts), purely
   * visual. Planned from the whole plate, so they are the same from every tile, but only those standing
   * in this tile are drawn here - a neighbouring tile draws its own.
   */
  private createBotGroundProps(flats: { x: number, z: number }[], slopes: { x: number, z: number }[], plateTop: number) {
    const x0 = this.tileXOffset, z0 = this.tileYOffset;
    const props = planBotGroundProps(flats, slopes).filter(prop =>
      prop.x >= x0 && prop.x < x0 + BabylonTerrainTileImpl.NODE_X_COUNT && prop.z >= z0 && prop.z < z0 + BabylonTerrainTileImpl.NODE_Y_COUNT);
    if (props.length === 0) {
      return;
    }
    const scene = this.rendererService.getScene();
    // Props under a bot building are hidden (and come back when it is gone)
    PropClearance.install(scene, () => this.rendererService.getBuildingFootprints(),
      listener => this.rendererService.addBaseItemCreatedListener(listener));
    const included = this.rendererService.directionalLight.includedOnlyMeshes;
    createPropMeshes(scene, this.container, props, plateTop).forEach(mesh => {
      mesh.setEnabled(Showcase.isOn("botProps"));
      included.push(mesh);
      this.rendererService.shadowGenerator?.addShadowCaster(mesh, false);
      this.botGroundMeshes.push(mesh);
      this.botGroundPropMeshes.push(mesh);
    });
  }

  /** Ground height between the nodes, interpolated - the gravel must lie on the ground, not step over it. */
  private getHeightSmooth(worldX: number, worldZ: number): number {
    const x = Math.floor(worldX), z = Math.floor(worldZ), fx = worldX - x, fz = worldZ - z;
    const h00 = this.getHeightAt(x, z), h10 = this.getHeightAt(x + 1, z);
    const h01 = this.getHeightAt(x, z + 1), h11 = this.getHeightAt(x + 1, z + 1);
    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  }

  private static readonly SPRITE_CELL_SIZE = 64;
  // Random field positions tried per tile; the density noise keeps roughly 45% of them (~1350).
  private static readonly SPRITE_CANDIDATES_PER_TILE = 3000;
  // Upper bound for the sprites grown around terrain objects (1–3 per object).
  private static readonly SPRITE_UNDERGROWTH_PER_TILE = 800;
  private static readonly SPRITE_CAPACITY: Record<TerrainZone, number> = {
    [TerrainZone.UPPER]: 2500, [TerrainZone.UNDER]: 1500, [TerrainZone.BEACH]: 800, [TerrainZone.UNDERWATER]: 800,
  };
  // Feature sizes (m) of the scatter noise: vegetation patches vs. bare ground, sprite size, tint
  private static readonly SPRITE_DENSITY_SCALE = 48;
  private static readonly SPRITE_SIZE_SCALE = 23;
  private static readonly SPRITE_TINT_SCALE = 70;
  private static readonly SPRITES_PER_BATCH = 1000;
  private static readonly SPRITE_BATCH_DELAY = 16;
  private static permInitialized = false;

  private static ensurePermInitialized(): void {
    if (!BabylonTerrainTileImpl.permInitialized) {
      initPerm(SEED);
      BabylonTerrainTileImpl.permInitialized = true;
    }
  }

  /**
   * The sprite sheet for a spot: the ground the shader draws there (ground-material.ts).
   * Cheap decisions first - water, plants, sand - so the noise and the height lookups below run
   * only for land. chance decides between earth and lawn where both show; the grass clumps
   * (grass-clumps.ts) pass their own, so a rebuild puts them on the same spots again.
   */
  private getTerrainZone(worldX: number, worldZ: number, height: number, growth: number, chance = Math.random()): TerrainZone {
    if (height <= BabylonTerrainTileImpl.WATER_LEVEL - 0.5) {
      return TerrainZone.UNDERWATER;
    }
    // The sand strip along the waterline (ground-rules.ts SHORE), where nothing else grows
    if (Showcase.isOn("shoreSand") && this.shoreLandAt(worldX, worldZ) < 0.5) {
      return TerrainZone.BEACH;
    }
    // Under plants the ground shader draws growth (vegetation-mask.ts), and grass grows there
    if (growth > 0.5 && height > BabylonTerrainTileImpl.WATER_LEVEL) {
      return TerrainZone.UPPER;
    }
    // Sand exactly where the shader draws sand (ground-zone.ts); height alone if that is missing
    const land = GroundZone.landStep(worldX, worldZ, height);
    if (land === null ? height < BabylonTerrainTileImpl.BEACH_HEIGHT + 0.1 : land < 0.5) {
      return TerrainZone.BEACH;
    }
    // The 3 x 3 nodes around the spot: their spread says rock (gravel at its foot, in the shader),
    // their difference across says the slope
    const west = this.getHeightAt(worldX - 1, worldZ), east = this.getHeightAt(worldX + 1, worldZ);
    const south = this.getHeightAt(worldX, worldZ - 1), north = this.getHeightAt(worldX, worldZ + 1);
    const spread = Math.max(west, east, south, north, height) - Math.min(west, east, south, north, height);
    if (spread >= BabylonTerrainTileImpl.WALL_HEIGHT_DIFF) {
      return TerrainZone.UNDER;
    }
    const dx = (east - west) / 2, dz = (north - south) / 2;
    const slope = 1 - 1 / Math.sqrt(1 + dx * dx + dz * dz);
    // Earth and stones where the shader draws them (ground-rules.ts); in between, as often as they show
    return chance < bareShare(worldX, worldZ, slope) ? TerrainZone.UNDER : TerrainZone.UPPER;
  }

  /** ground-rules.ts shoreLand at the nearest node; 1 (beyond the beach) if the tile has no shore data */
  private shoreLandAt(worldX: number, worldZ: number): number {
    const xCount = BabylonTerrainTileImpl.NODE_X_COUNT + 1;
    const localX = Math.round(worldX - this.tileXOffset);
    const localY = Math.round(worldZ - this.tileYOffset);
    const dist = this.shoreDistances[(localX + localY * xCount) * 2];
    return dist === undefined ? 1 : shoreLand(worldX, worldZ, dist);
  }

  /** Fast height lookup from cached heightmap — no raycasting */
  private getHeightAt(worldX: number, worldZ: number): number {
    const localX = Math.floor(worldX - this.tileXOffset);
    const localY = Math.floor(worldZ - this.tileYOffset);
    const xCount = BabylonTerrainTileImpl.NODE_X_COUNT + 1;
    if (localX < 0 || localX >= xCount || localY < 0 || localY >= BabylonTerrainTileImpl.NODE_Y_COUNT + 1) {
      return BabylonTerrainTileImpl.HEIGHT_DEFAULT;
    }
    return this.groundHeights[localX + localY * xCount] ?? BabylonTerrainTileImpl.HEIGHT_DEFAULT;
  }

  /**
   * O(1) world-space ground-height lookup from the cached heightmap (no raycast).
   * Returns null when (worldX, worldZ) lies outside this tile so the caller can
   * try the next loaded tile. Used by the quest place-marker draping, which would
   * otherwise need one scene.pickWithRay per vertex and freeze the browser.
   */
  public tryGetGroundHeight(worldX: number, worldZ: number): number | null {
    const localX = Math.floor(worldX - this.tileXOffset);
    const localY = Math.floor(worldZ - this.tileYOffset);
    const xCount = BabylonTerrainTileImpl.NODE_X_COUNT + 1;
    if (localX < 0 || localX >= xCount || localY < 0 || localY >= BabylonTerrainTileImpl.NODE_Y_COUNT + 1) {
      return null;
    }
    return this.groundHeights[localX + localY * xCount] ?? null;
  }

  private setupSprites() {
    if (this.disposed) {
      return;
    }
    const scene = this.rendererService.getScene();
    const capacity = BabylonTerrainTileImpl.SPRITE_CAPACITY;
    const spriteManagers: Record<TerrainZone, SpriteManager> = {
      [TerrainZone.UPPER]: new SpriteManager("upperSprites", "sprites_upper_4x4.png", capacity[TerrainZone.UPPER], BabylonTerrainTileImpl.SPRITE_CELL_SIZE, scene),
      [TerrainZone.UNDER]: new SpriteManager("underSprites", "sprites_under_4x4.png", capacity[TerrainZone.UNDER], BabylonTerrainTileImpl.SPRITE_CELL_SIZE, scene),
      [TerrainZone.BEACH]: new SpriteManager("beachSprites", "sprites_beach_4x4.png", capacity[TerrainZone.BEACH], BabylonTerrainTileImpl.SPRITE_CELL_SIZE, scene),
      [TerrainZone.UNDERWATER]: new SpriteManager("underwaterSprites", "sprites_underwater_4x4.png", capacity[TerrainZone.UNDERWATER], BabylonTerrainTileImpl.SPRITE_CELL_SIZE, scene),
    };

    Object.values(spriteManagers).forEach(manager => receiveSunShadow(manager, scene));

    // Track for dispose / active-state toggling. Sprite managers auto-register in
    // scene.spriteManagers on construction; if the tile is currently inactive (was scrolled out
    // while its deferred build was still running) pull them straight back out.
    this.spriteManagers = [TerrainZone.UPPER, TerrainZone.UNDER, TerrainZone.BEACH, TerrainZone.UNDERWATER]
      .map(zone => spriteManagers[zone]);
    this.applyActiveState();

    const placed: Record<TerrainZone, number> = {
      [TerrainZone.UPPER]: 0, [TerrainZone.UNDER]: 0, [TerrainZone.BEACH]: 0, [TerrainZone.UNDERWATER]: 0,
    };
    BabylonTerrainTileImpl.registerSpriteShading(this, scene);
    // The sand/land decision needs the splatter texture (ground-zone.ts), loaded once at the start
    GroundZone.load().then(() => setTimeout(() => {
      if (this.disposed) {
        return;
      }
      BabylonTerrainTileImpl.ensurePermInitialized();
      this.placeUndergrowth(spriteManagers, placed);
      setTimeout(() => {
        this.placeSprites(BabylonTerrainTileImpl.SPRITE_CANDIDATES_PER_TILE, spriteManagers, placed);
      }, BabylonTerrainTileImpl.SPRITE_BATCH_DELAY);
    }, BabylonTerrainTileImpl.SPRITE_BATCH_DELAY));
  }

  /** A few smaller, shaded sprites around every terrain object, so plants and rocks sit in undergrowth. */
  private placeUndergrowth(spriteManagers: Record<TerrainZone, SpriteManager>, placed: Record<TerrainZone, number>) {
    const anchors = this.spriteAnchors;
    const anchorCount = anchors.length / 4;
    if (anchorCount === 0) {
      return;
    }
    const perAnchor = Math.max(1, Math.min(3, Math.floor(BabylonTerrainTileImpl.SPRITE_UNDERGROWTH_PER_TILE / anchorCount)));
    for (let i = 0; i < anchors.length; i += 4) {
      const radius = anchors[i + 2];
      for (let k = 0; k < perAnchor; k++) {
        const angle = Math.random() * Math.PI * 2;
        const distance = radius + Scalar.RandomRange(0.3, 1.5 + radius);
        this.addSprite(anchors[i] + Math.cos(angle) * distance, anchors[i + 1] + Math.sin(angle) * distance, 0.8, 0.95, spriteManagers, placed);
      }
    }
  }

  /**
   * Field sprites. A low-frequency noise decides the density, so vegetation gathers in patches with
   * bare ground between them instead of an even carpet.
   */
  private placeSprites(count: number, spriteManagers: Record<TerrainZone, SpriteManager>, placed: Record<TerrainZone, number>) {
    if (this.disposed) {
      return;
    }
    // Tile bounds are constant for the tile — read them once (tileXOffset/Yoffset already cache the
    // bridge call) instead of getIndex().getX()/getY() four times per sprite.
    const minX = this.tileXOffset;
    const maxX = this.tileXOffset + BabylonTerrainTileImpl.NODE_X_COUNT;
    const minZ = this.tileYOffset;
    const maxZ = this.tileYOffset + BabylonTerrainTileImpl.NODE_Y_COUNT;
    const densityScale = BabylonTerrainTileImpl.SPRITE_DENSITY_SCALE;

    for (let i = 0; i < BabylonTerrainTileImpl.SPRITES_PER_BATCH; i++) {
      if (count <= 0) {
        return;
      }
      count--;

      const x = Scalar.RandomRange(minX, maxX);
      const z = Scalar.RandomRange(minZ, maxZ);

      // ~25% of the ground stays bare, ~12% is fully covered
      const density = BabylonTerrainTileImpl.smoothstep(-0.12, 0.2, scatterNoise(x / densityScale, z / densityScale));
      if (Math.random() >= density) {
        continue;
      }
      this.addSprite(x, z, 1, 1, spriteManagers, placed);
    }
    if (count > 0) {
      setTimeout(() => {
        this.placeSprites(count, spriteManagers, placed);
      }, BabylonTerrainTileImpl.SPRITE_BATCH_DELAY);
    }
  }

  private addSprite(x: number, z: number, sizeFactor: number, shade: number,
                    spriteManagers: Record<TerrainZone, SpriteManager>, placed: Record<TerrainZone, number>) {
    if (x < this.tileXOffset || x >= this.tileXOffset + BabylonTerrainTileImpl.NODE_X_COUNT
      || z < this.tileYOffset || z >= this.tileYOffset + BabylonTerrainTileImpl.NODE_Y_COUNT) {
      return;
    }
    if (this.insideAnyDecal(x, z) || this.insideBotGround(x, z)) {
      return;
    }
    // Nothing grows on a path; along its frayed edge a little does
    if (this.pathMask && Math.random() < this.pathMask[Math.floor(z - this.tileYOffset) * BabylonTerrainTileImpl.NODE_X_COUNT + Math.floor(x - this.tileXOffset)] * 1.5) {
      return;
    }

    const height = this.getHeightAt(x, z);
    // No sprites below -5m
    if (height < -5) {
      return;
    }
    const cell = Math.floor(z - this.tileYOffset) * BabylonTerrainTileImpl.NODE_X_COUNT + Math.floor(x - this.tileXOffset);
    const zone = this.getTerrainZone(x, z, height, this.vegetationMask ? this.vegetationMask[cell] : 0);

    // 50% less sprites for beach and underwater
    if ((zone === TerrainZone.BEACH || zone === TerrainZone.UNDERWATER) && Math.random() < 0.5) {
      return;
    }
    if (placed[zone] >= BabylonTerrainTileImpl.SPRITE_CAPACITY[zone]) {
      return;
    }
    placed[zone]++;

    // Neighbouring sprites share size and tint, so the variation reads as areas, not as noise
    const sizeScale = BabylonTerrainTileImpl.SPRITE_SIZE_SCALE;
    const sizeNoise = BabylonTerrainTileImpl.noise01(scatterNoise(x / sizeScale + 31.7, z / sizeScale + 17.3));
    const size = (1.2 + 1.4 * sizeNoise) * sizeFactor * Scalar.RandomRange(0.85, 1.15);
    const tintScale = BabylonTerrainTileImpl.SPRITE_TINT_SCALE;
    const tint = BabylonTerrainTileImpl.noise01(scatterNoise(x / tintScale + 73.1, z / tintScale + 11.9));
    const brightness = (0.92 + 0.2 * tint) * shade;

    const sprite = new Sprite("sprite", spriteManagers[zone]);
    sprite.cellIndex = Math.floor(Math.random() * 16);
    sprite.width = size;
    sprite.height = size;
    // Warm and bright in one place, cool and dark in another
    const r = brightness * (0.97 + 0.06 * tint), g = brightness, b = brightness * (1.03 - 0.06 * tint);
    const light = BabylonTerrainTileImpl.spriteLight(cloudSunShade(x, z, cloudTime()));
    sprite.color = new Color4(r * light, g * light, b * light, zone === TerrainZone.UNDERWATER ? 0.5 : 1);
    sprite.position.x = x;
    sprite.position.y = height + size * 0.25;
    sprite.position.z = z;
    this.shadedSprites.push(sprite);
    this.shadedBase.push(r, g, b);
  }

  // Sprites are unlit: a sprite showed its texture at full strength next to ground the sun lights at
  // well under that, and stayed bright under a passing cloud. Share of the light that is sky (not
  // taken by a cloud) and the brightness in full sun, roughly what the lit ground gets.
  private static readonly SPRITE_SKY_SHARE = 0.45;
  private static readonly SPRITE_SUN_LIGHT = 0.85;
  private static readonly SPRITE_SHADE_GRID = 8;   // m - clouds sampled on a grid, sprites interpolate
  // A tile's sprites are shaded at most this often. The clouds drift ~2 m/s: 0.2 m in that time,
  // against a grid of 8 m. Every frame (one tile a frame, 45 times a second each for two tiles at
  // 90 fps) cost 3 % of a Pixel 7's main thread for a change nobody could see (2026-10-12).
  private static readonly SPRITE_SHADE_PERIOD_MS = 100;
  private lastShadedAt = 0;
  private static shadedTiles = new Set<BabylonTerrainTileImpl>();
  private static shadingIterator: Iterator<BabylonTerrainTileImpl> | null = null;
  private static shadingScene: Scene | null = null;

  private static spriteLight(sunShade: number): number {
    const sky = BabylonTerrainTileImpl.SPRITE_SKY_SHARE;
    return BabylonTerrainTileImpl.SPRITE_SUN_LIGHT * (sky + (1 - sky) * sunShade);
  }

  /** One tile per frame: with the handful of tiles in view each is re-shaded several times a second. */
  private static registerSpriteShading(tile: BabylonTerrainTileImpl, scene: Scene): void {
    BabylonTerrainTileImpl.shadedTiles.add(tile);
    if (BabylonTerrainTileImpl.shadingScene === scene) {
      return;
    }
    BabylonTerrainTileImpl.shadingScene = scene;
    scene.onBeforeRenderObservable.add(() => {
      const tiles = BabylonTerrainTileImpl.shadedTiles;
      const now = performance.now();
      for (let attempts = 0; attempts < tiles.size; attempts++) {
        let next = BabylonTerrainTileImpl.shadingIterator?.next();
        if (!next || next.done) {
          BabylonTerrainTileImpl.shadingIterator = tiles.values();
          next = BabylonTerrainTileImpl.shadingIterator.next();
          if (next.done) {
            return;
          }
        }
        const tile = next.value;
        if (tile.disposed) {
          tiles.delete(tile);
          continue;
        }
        if (tile.active && now - tile.lastShadedAt >= BabylonTerrainTileImpl.SPRITE_SHADE_PERIOD_MS) {
          tile.lastShadedAt = now;
          tile.shadeSprites(cloudTime());
          return;
        }
      }
    });
  }

  private shadeSprites(time: number): void {
    const grid = BabylonTerrainTileImpl.SPRITE_SHADE_GRID;
    const cells = Math.ceil(BabylonTerrainTileImpl.NODE_X_COUNT / grid) + 1;
    const light = new Float32Array(cells * cells);
    for (let gy = 0; gy < cells; gy++) {
      for (let gx = 0; gx < cells; gx++) {
        light[gy * cells + gx] = BabylonTerrainTileImpl.spriteLight(
          cloudSunShade(this.tileXOffset + gx * grid, this.tileYOffset + gy * grid, time));
      }
    }
    for (let i = 0; i < this.shadedSprites.length; i++) {
      const sprite = this.shadedSprites[i];
      const fx = Math.max(0, Math.min(cells - 1.001, (sprite.position.x - this.tileXOffset) / grid));
      const fy = Math.max(0, Math.min(cells - 1.001, (sprite.position.z - this.tileYOffset) / grid));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const top = light[y0 * cells + x0] * (1 - tx) + light[y0 * cells + x0 + 1] * tx;
      const bottom = light[(y0 + 1) * cells + x0] * (1 - tx) + light[(y0 + 1) * cells + x0 + 1] * tx;
      const k = top * (1 - ty) + bottom * ty;
      sprite.color.r = this.shadedBase[i * 3] * k;
      sprite.color.g = this.shadedBase[i * 3 + 1] * k;
      sprite.color.b = this.shadedBase[i * 3 + 2] * k;
    }
  }

  /** Maps scatterNoise (roughly ±0.4) to [0, 1]. */
  private static noise01(noise: number): number {
    return BabylonTerrainTileImpl.smoothstep(-0.25, 0.25, noise);
  }

  private static smoothstep(edge0: number, edge1: number, value: number): number {
    const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }
}
