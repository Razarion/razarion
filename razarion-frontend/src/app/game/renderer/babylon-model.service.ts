import {Injectable, NgZone} from "@angular/core";
import {Diplomacy} from "src/app/gwtangular/GwtAngularFacade";
import {GwtHelper} from "../../gwtangular/GwtHelper";
import {HttpClient} from "@angular/common/http";
import {AnimationGroup} from "@babylonjs/core/Animations/animationGroup";
import {SceneLoader} from "@babylonjs/core/Loading/sceneLoader";
import {Material} from "@babylonjs/core/Materials/material";
import {NodeMaterial} from "@babylonjs/core/Materials/Node/nodeMaterial";
import {Color3} from "@babylonjs/core/Maths/math.color";
import {AbstractMesh} from "@babylonjs/core/Meshes/abstractMesh";
import {DracoCompression} from "@babylonjs/core/Meshes/Compression/dracoCompression";
import {InstancedMesh} from "@babylonjs/core/Meshes/instancedMesh";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {TransformNode} from "@babylonjs/core/Meshes/transformNode";
import {Node} from "@babylonjs/core/node";
import {NodeParticleSystemSet} from "@babylonjs/core/Particles/Node/nodeParticleSystemSet";
import {Scene} from "@babylonjs/core/scene";
import {GLTFFileLoader} from "@babylonjs/loaders/glTF/glTFFileLoader";
import {GltfEntity, Model3DEntity, ParticleSystemEntity} from "src/app/generated/razarion-share";
import {SimpleMaterial} from "@babylonjs/materials/simple/simpleMaterial";
import {UiConfigCollectionService} from "../ui-config-collection.service";
import {materialsForFirstFrame, materialsForModels} from "./start-gate-materials";
import {BabylonMaterialContainer, GlbContainer, ParticleSystemSetContainer} from "./babylon-model-container";
import {GltfHelper} from "./gltf-helper";
import {WindPlugin} from "./wind-plugin";
import {RockMaterials} from "./rock-material";
import {BabylonRenderServiceAccessImpl} from './babylon-render-service-access-impl.service';
import {BuildAnimationPhase, RenderObject} from './render-object';
import {markStartModelsReady, whenStartModelsReady, whenTerrainReady} from './boot-gate';

type AnimationGroupClassification = BuildAnimationPhase | 'legacy';


@Injectable({
  providedIn: 'root'
})
export class BabylonModelService {
  public static readonly RAZ_P_ = "RAZ_P_"
  public static readonly RAZ_M_P_ = "RAZ_M_P_"
  public static readonly RAZ_MUZZLE = "RAZ_MUZZLE"
  public static readonly RAZ_TURRET_ = "RAZ_TURRET_"
  //
  private babylonMaterialContainer = new BabylonMaterialContainer();
  private glbContainer;
  public glbContainerProgress?: { loaded: number, total: number };
  private particleSystemContainer = new ParticleSystemSetContainer();
  private model3DEntities: Map<number, Model3DEntity> = new Map();
  private scene!: Scene;
  private gwtResolver?: () => void;
  /** The glb ids asked for, so MODELS_READY can say whether every one of them arrived. Null until the load starts. */
  private gltfIds: number[] | null = null;
  private modelsReadyReported = false;
  public renderer!: BabylonRenderServiceAccessImpl;
  // Hardware-instancing templates for static models (TerrainObjects). Each template is a
  // single fully-set-up RenderObject hierarchy whose meshes serve as the source for
  // Mesh.createInstance() calls — Babylon batches all instances of one source mesh into a
  // single instanced draw call (main pass + shadow pass).
  private staticTemplates: Map<number, TransformNode> = new Map();
  /**
   * One finished, hidden copy of a model, made ahead while an own factory builds that unit - keyed by
   * model and diplomacy. Copying a Viper took 39-73 ms on a phone at the very moment the unit left
   * the factory, and the picture stood still (phone test 2026-12-28, [TickApplySlow] create=73
   * createMaxType="Viper"). Made in an idle moment of the build instead, taken when the unit comes.
   * Nothing is made at start, and never more than one per key.
   */
  private spareModels: Map<string, RenderObject> = new Map();
  private spareModelsPending: Set<string> = new Set();
  private staticTemplateMeshes: Map<number, Mesh[]> = new Map();
  private staticTemplatesParent: TransformNode | null = null;
  private shadowsEnabledForStatics = true;

  /**
   * The Draco decoder, served by us rather than by Babylon's CDN.
   *
   * The models are Draco-compressed, which takes the geometry in the glb from 2.99 MB to 0.66 MB -
   * after the texture resize, geometry was the largest thing left in the file. Unpacking costs
   * something, and the obvious worry is that it cancels the saving out. Measured on a Pixel 7 with
   * this exact decoder and this exact model: 140 ms cold, on the main thread with no worker, which
   * is the worst case since Babylon spreads the work over workers. Against that, real players fetch
   * the model at a median of 0.99 MB/s on mobile, so 2.26 MB saved is about 2.3 seconds. Unpacking
   * would have to take a full second before the trade stopped paying.
   *
   * Babylon defaults these urls to cdn.babylonjs.com. That would put a third party on the critical
   * boot path - an extra dns lookup and tls handshake before any geometry can be decoded, on the
   * one path where mobile visitors already give up at 6.4 seconds. Same origin instead, which is
   * also what lets the files sit behind our own cache headers.
   *
   * No fallbackUrl: that is the 512 kB pure-JavaScript decoder for browsers without WebAssembly,
   * and this game is WebAssembly from end to end - a browser that cannot run wasm never reaches
   * model loading, it gets the unsupported notice at boot. Shipping a fallback that can never run
   * would be half a megabyte of nothing.
   *
   * The paths are relative on purpose, like every other asset under public/renderer. Babylon
   * resolves them against the current url, so they become /game/renderer/draco/... - which is what
   * the server actually serves. A leading slash looks tidier and is wrong: /renderer/... answers
   * 404 in production. Verified against PROD, not assumed.
   */
  private static configureDraco(): void {
    DracoCompression.Configuration = {
      decoder: {
        wasmUrl: "renderer/draco/draco_wasm_wrapper_gltf.js",
        wasmBinaryUrl: "renderer/draco/draco_decoder_gltf.wasm"
      }
    };
  }

  constructor(private uiConfigCollectionService: UiConfigCollectionService,
              httpClient: HttpClient,
              zone: NgZone) {
    BabylonModelService.configureDraco();
    SceneLoader.RegisterPlugin(new GLTFFileLoader());
    this.glbContainer = new GlbContainer(this.babylonMaterialContainer, zone);
    this.babylonMaterialContainer.setHttpClient(httpClient);
    this.particleSystemContainer.setHttpClient(httpClient);
  }

  setScene(scene: Scene) {
    this.scene = scene;
  }

  /**
   * Resolves when the game may start - which is deliberately NOT when every model has arrived.
   *
   * The glb set is the whole boot budget: PROD measured LOAD_THREE_JS_MODELS at 7.6 s median and
   * 22.4 s p90 on mobile, against a median mobile patience of 6.4 s before the tab is closed. As
   * long as that set blocks RUN_GAME, the wait is structurally longer than what a phone visitor
   * is willing to sit through, and no amount of shaving milliseconds elsewhere can fix it.
   *
   * So the glbs stream, and everything that places one - items, the placer, terrain objects - asks
   * {@link isModel3DReady} first and subscribes via {@link requestModel3D} when the answer is no.
   *
   * What blocks is now only what the first frame paints itself: the materials no glb names. It
   * used to be every material and every particle system, on the reasoning that they are "small
   * JSON" - they are not. STARTUP_PAYLOAD weighed them at 9.5 MB of the 15 MB before a first-time
   * player could act, the largest single item being a 4.8 MB vehicle material. See
   * {@link materialsForFirstFrame}.
   */
  init(): Promise<void> {
    this.loadUiConfigCollection();
    return new Promise<void>((resolve, reject) => {
      this.handleResolve(resolve)
    });
  }

  /**
   * The containers whose absence would leave nothing on screen at all - and only the parts of them
   * that the first frame actually paints. See {@link materialsForFirstFrame}.
   * <p>
   * This used to ask isLoaded(), meaning every material and every particle system in full. That is
   * 9.5 MB of the 15 MB a first-time player waited through before the game was playable, measured
   * by STARTUP_PAYLOAD across five sessions on three devices.
   */
  private isStartGateOpen(): boolean {
    return this.babylonMaterialContainer.isStartRequirementMet()
      && this.particleSystemContainer.isStartRequirementMet();
  }

  private handleResolve(handler: () => void) {
    if (this.isStartGateOpen()) {
      handler();
    } else {
      this.gwtResolver = handler;
    }
  }

  /**
   * Whether this model can be placed right now. False means it is still on the wire, not that it
   * does not exist - pair it with {@link requestModel3D}.
   */
  isModel3DReady(model3DId: number): boolean {
    const gltfEntityId = this.gltfEntityIdOf(model3DId);
    return gltfEntityId !== null && this.glbContainer.isEntityLoaded(gltfEntityId);
  }

  /**
   * Run {@code onReady} once this model can be placed, and pull it forward in the load queue in
   * the meantime. Returns a cancel function for the caller that disappears first - a unit that
   * dies, a tile that scrolls away, a placer that is closed again.
   *
   * {@code onReady} is called with false if the model can never arrive (unknown id, or the glb
   * failed to load), so a caller can fall back instead of waiting forever.
   */
  requestModel3D(model3DId: number, onReady: (ready: boolean) => void): () => void {
    const gltfEntityId = this.gltfEntityIdOf(model3DId);
    if (gltfEntityId === null) {
      onReady(false);
      return () => {
      };
    }
    return this.glbContainer.whenEntityLoaded(gltfEntityId, loaded => onReady(loaded));
  }

  private gltfEntityIdOf(model3DId: number): number | null {
    const model3DEntity = this.model3DEntities.get(GwtHelper.gwtIssueNumber(model3DId));
    return model3DEntity ? model3DEntity.gltfEntityId : null;
  }

  private loadUiConfigCollection() {
    this.uiConfigCollectionService.getUiConfigCollection().then(uiConfigCollection => {
      this.babylonMaterialContainer.setRequired(materialsForFirstFrame(uiConfigCollection));
      // The vehicle and building materials go with the models they paint, not beside the terrain.
      this.babylonMaterialContainer.setDeferred(materialsForModels(uiConfigCollection));
      // None. Both particle systems are effects - smoke and a spawn burst - and 1.5 MB of them
      // stood in front of every first frame. createParticleSystem already answers "not here yet"
      // with a warning and no effect, so the worst case is a missing puff of smoke in the first
      // seconds, against a game that starts sooner.
      this.particleSystemContainer.setRequired([]);
      this.babylonMaterialContainer.load(uiConfigCollection.babylonMaterials, this, this.scene);
      this.setupModel3DEntities(uiConfigCollection.model3DEntities);
      // Neither is waited for by the start, and together they are 4.4 MB on the line the terrain
      // needs - see boot-gate.ts. Whoever asks for a model before then is served first once they come.
      whenTerrainReady().then(() => {
        this.babylonMaterialContainer.releaseDeferred();
        const gltfs = this.smallestFirst(uiConfigCollection.gltfs, uiConfigCollection.model3DEntities);
        this.gltfIds = gltfs.map(gltf => gltf.id);
        this.glbContainer.load(gltfs, this, this.scene);
        this.reportStartModels(gltfs);
      });
      // 615 KB of smoke and spawn bursts, after the builder rather than beside it (boot-gate.ts)
      whenStartModelsReady().then(() =>
        this.particleSystemContainer.load(uiConfigCollection.particleSystemEntities, this, this.scene));
    });
  }


  /**
   * Opens the start-models gate (boot-gate.ts) once the first glb - the start models, see
   * {@link smallestFirst} - is usable, its materials included. A failed load opens it as well.
   */
  private reportStartModels(gltfs: GltfEntity[]): void {
    if (gltfs.length === 0 || this.glbContainer.isEntityLoaded(gltfs[0].id)) {
      markStartModelsReady();
      return;
    }
    this.glbContainer.whenEntityLoaded(gltfs[0].id, () => markStartModelsReady());
  }

  /**
   * Whether every glb has landed. Reported with PLACER_CONFIRMED as glb=; since the start models
   * have a glb of their own (see smallestFirst) whether the builder can be drawn is unit= there.
   */
  areModelsLoaded(): boolean {
    return this.gltfIds !== null && this.glbContainer.isLoaded();
  }

  public handleLoaded(): void {
    this.reportModelsReady();
    if (this.isStartGateOpen()) {
      if (this.gwtResolver) {
        // Once only: the glb container calls this again for every model that lands afterwards,
        // and the boot promise must not be resolved a second time.
        const resolver = this.gwtResolver;
        this.gwtResolver = undefined;
        resolver();
      }
    }
  }

  /**
   * When the models arrived, as a moment rather than a guess.
   * <p>
   * STARTUP_PAYLOAD looks at the downloads three times - playable, 20 s and 60 s - and quest 358
   * needed to know whether the builder's model was there 2.5 s after the base went down. Measured
   * 27.09.-05.10.: certainly not there for 15% of those who left against 8% of those who passed,
   * and undecidable for 62% of the passers because the snapshots are 20 s apart. The record
   * carries millisSincePageLoad like every other, which is the timestamp that was missing.
   */
  private reportModelsReady(): void {
    if (this.modelsReadyReported || !this.areModelsLoaded() || !this.renderer) {
      return;
    }
    this.modelsReadyReported = true;
    const failed = this.gltfIds!.filter(id => !this.glbContainer.isEntityLoaded(id)).length;
    this.renderer.reportFirstInteraction('MODELS_READY', failed ? 'failed=' + failed : undefined);
    // The engine worker holds the far part of the height map back until now, so that it does not
    // share the connection with the models (TeaVMNativeTerrainShapeAccess#checkBothLoaded).
    try {
      (window as any).RAZ_engineWorker?.postMessage({razHeightRestGo: true});
    } catch (e) {
      // The worker falls back to a timer of its own.
    }
  }

  /**
   * Instantiate a static model (TerrainObject) using hardware instancing.
   * The first call for a given model3DId builds a hidden template via cloneModel3D and
   * caches it; subsequent calls walk the template and emit InstancedMesh nodes that share
   * geometry+material with the template — Babylon merges all instances of one source mesh
   * into a single instanced draw call (main pass and shadow pass).
   *
   * Use this for visually static objects (no animations, no diplomacy color, no particles).
   * Use cloneModel3D() for SyncItems where each instance needs its own material/animations.
   */
  /**
   * @param wind plants sway (WindPlugin). Decided when the model's template is made, i.e. by its first use.
   */
  instantiateStaticModel(model3DId: number, parent: Node | null, wind = false): TransformNode {
    model3DId = GwtHelper.gwtIssueNumber(model3DId);
    let template = this.staticTemplates.get(model3DId);
    if (!template) {
      template = this.createStaticTemplate(model3DId, wind);
      this.staticTemplates.set(model3DId, template);
    }
    const sourceMeshSet = new Set(this.staticTemplateMeshes.get(model3DId) ?? []);
    const root = this.cloneTemplateAsInstances(template, parent, sourceMeshSet);
    root.name = `StaticInstance(${model3DId})`;
    return root;
  }

  /** Toggle shadow casting for all static-model instances (drives F11 perf debug). */
  setStaticModelsShadowCasting(enabled: boolean): void {
    if (!this.renderer || !this.renderer.shadowGenerator) {
      return;
    }
    this.shadowsEnabledForStatics = enabled;
    const generator = this.renderer.shadowGenerator;
    this.staticTemplateMeshes.forEach(meshes => {
      meshes.forEach(source => {
        if (enabled) {
          generator.addShadowCaster(source, false);
        } else {
          generator.removeShadowCaster(source, false);
        }
        // mesh.instances is Babylon's built-in list of every InstancedMesh derived from this source
        source.instances.forEach(inst => {
          if (enabled) {
            generator.addShadowCaster(inst, false);
          } else {
            generator.removeShadowCaster(inst, false);
          }
        });
      });
    });
  }

  getStaticTemplateCount(): number {
    return this.staticTemplates.size;
  }

  private createStaticTemplate(model3DId: number, wind: boolean): TransformNode {
    if (!this.staticTemplatesParent) {
      this.staticTemplatesParent = new TransformNode("StaticModelTemplates", this.scene);
    }

    const renderObject = this.cloneModel3D(model3DId, this.staticTemplatesParent);
    const root = renderObject.getModel3D();
    const sourceMeshes: Mesh[] = [];
    // getChildMeshes() only returns DESCENDANTS, not the root node itself. Single-mesh models
    // (e.g. rocks) carry their geometry on the named root node, so the root must be included too —
    // otherwise its geometry is never zeroed (it renders once at the template's origin, the
    // map's lower-left corner) and never instanced (invisible at every real placement).
    const templateMeshes: Node[] = [root, ...root.getChildMeshes(false)];
    templateMeshes.forEach(mesh => {
      if (mesh instanceof Mesh && (mesh as Mesh).getTotalVertices() > 0) {
        const m = mesh as Mesh;
        // The source mesh must stay isVisible=true and unculled so the ShadowGenerator
        // submits the instanced draw call — Babylon skips invisible/culled meshes from
        // the shadow pass, which would also drop all of its hardware instances. We snap
        // the source's own scale to zero so its 0th render contributes no pixels (and no
        // shadow), and stash the original local scaling on metadata so each placement
        // InstancedMesh can read it back when copying transforms.
        m.metadata = m.metadata || {};
        m.metadata.staticTemplateOriginalScaling = m.scaling.clone();
        m.scaling.setAll(0);
        m.alwaysSelectAsActiveMesh = true;
        if (wind && m.material) {
          // Its own copy: the glb may share the material with a model that must stand still (a rock).
          m.material = m.material.clone(`${m.material.name}#wind`)!;
          new WindPlugin(m.material);
        } else if (!wind && m.material) {
          // Everything that does not sway is rock: the cliffs' stone and light on it (rock-material.ts),
          // and the cliffs' sun. The sun lights only the meshes on its list (the ground's), so the rocks
          // had sky light alone - no lit and shaded side - beside a cliff that has one. Babylon's
          // own shadows stay off: the sun's exponential shadow map is tuned for the ground, and a rock reading
          // its own depth from it shadowed itself all over. The rock material reads it itself (sun-shadow-node.ts).
          const sun = this.renderer?.directionalLight;
          if (sun && !sun.includedOnlyMeshes.includes(m)) {
            sun.includedOnlyMeshes.push(m);
          }
          m.receiveShadows = false;
          RockMaterials.apply(m);
        }
        sourceMeshes.push(m);
      }
    });
    this.staticTemplateMeshes.set(model3DId, sourceMeshes);

    if (this.shadowsEnabledForStatics && this.renderer && this.renderer.shadowGenerator) {
      sourceMeshes.forEach(mesh => this.renderer.shadowGenerator.addShadowCaster(mesh, false));
    }
    return root;
  }

  private cloneTemplateAsInstances(source: Node, parent: Node | null, sourceMeshSet: Set<Mesh>): TransformNode {
    let cloned: TransformNode;
    let isInstancedSource = false;
    // Only meshes captured as instance sources (i.e. originally visible, non-particle-marker)
    // become InstancedMesh nodes. Everything else collapses to a plain TransformNode so the
    // local hierarchy/transforms are preserved without dragging stray markers into the scene.
    if (source instanceof Mesh && sourceMeshSet.has(source as Mesh)) {
      const inst = (source as Mesh).createInstance(`${source.name}#inst`);
      // Babylon doesn't auto-include hardware instances in the ShadowGenerator's
      // renderList — each InstancedMesh must be registered explicitly. The renderer still
      // batches them into a single instanced draw call per source mesh in the shadow pass.
      if (this.shadowsEnabledForStatics) {
        this.renderer?.shadowGenerator?.addShadowCaster(inst, false);
      }
      cloned = inst;
      isInstancedSource = true;
    } else {
      cloned = new TransformNode(`${source.name}#inst`, this.scene);
    }
    cloned.setParent(parent);

    const srcTN = source as TransformNode;
    cloned.position.copyFrom(srcTN.position);
    cloned.rotation.copyFrom(srcTN.rotation);
    if (srcTN.rotationQuaternion) {
      cloned.rotationQuaternion = srcTN.rotationQuaternion.clone();
    }
    // Source meshes have their scaling zeroed (so the source's 0th-instance render
    // collapses to nothing) — read the original GLTF scaling from metadata instead.
    if (isInstancedSource && (source as Mesh).metadata?.staticTemplateOriginalScaling) {
      cloned.scaling.copyFrom((source as Mesh).metadata.staticTemplateOriginalScaling);
    } else {
      cloned.scaling.copyFrom(srcTN.scaling);
    }

    source.getChildren().forEach(child => {
      this.cloneTemplateAsInstances(child, cloned, sourceMeshSet);
    });
    return cloned;
  }

  /**
   * Has a spare copy of the model made in an idle moment, see spareModels. For the unit an own
   * factory has just started to build.
   */
  prepareSpareModel3D(model3DId: number, diplomacy: Diplomacy): void {
    model3DId = GwtHelper.gwtIssueNumber(model3DId);
    const key = BabylonModelService.spareKey(model3DId, diplomacy);
    if (this.spareModels.has(key) || this.spareModelsPending.has(key) || !this.isModel3DReady(model3DId)) {
      return;
    }
    this.spareModelsPending.add(key);
    const make = () => {
      this.spareModelsPending.delete(key);
      if (this.spareModels.has(key) || !this.scene || this.scene.isDisposed) {
        return;
      }
      try {
        const spare = this.cloneModel3D(model3DId, null, diplomacy);
        spare.getModel3D().setEnabled(false);
        this.spareModels.set(key, spare);
      } catch (e) {
        // No spare then: the unit is copied when it comes, as before
      }
    };
    const idle = (window as any).requestIdleCallback as ((cb: () => void, options?: { timeout: number }) => number) | undefined;
    if (idle) {
      idle(make, {timeout: 3000});
    } else {
      setTimeout(make, 500);
    }
  }

  private static spareKey(model3DId: number, diplomacy: Diplomacy): string {
    return model3DId + '/' + GwtHelper.gwtIssueStringEnum(diplomacy, Diplomacy);
  }

  /** The spare copy of the model if there is one (see spareModels), else a new copy. */
  takeModel3D(model3DId: number, parent: Node | null, diplomacy: Diplomacy): RenderObject {
    const key = BabylonModelService.spareKey(GwtHelper.gwtIssueNumber(model3DId), diplomacy);
    const spare = this.spareModels.get(key);
    if (spare) {
      this.spareModels.delete(key);
      const node = spare.getModel3D();
      if (!node.isDisposed()) {
        node.parent = parent;
        node.setEnabled(true);
        return spare;
      }
    }
    return this.cloneModel3D(model3DId, parent, diplomacy);
  }

  cloneModel3D(model3DId: number, parent: Node | null, diplomacy?: Diplomacy): RenderObject {
    model3DId = GwtHelper.gwtIssueNumber(model3DId);

    let model3DEntity = this.model3DEntities.get(model3DId);
    if (!model3DEntity) {
      throw new Error(`No Model3DEntity for ${model3DId}`);
    }
    let gltfHelper = this.glbContainer.getGltfHelper(model3DEntity.gltfEntityId);
    if (!gltfHelper) {
      throw new Error(`No GltfHelper for gltfEntityId ${model3DEntity.gltfEntityId} for model3DId ${model3DId}`);
    }

    let assetContainer = this.glbContainer.getBabylonModel(model3DEntity.gltfEntityId);
    if (!assetContainer) {
      throw new Error(`No AssetContainer for gltfEntityId ${model3DEntity.gltfEntityId} for model3DId ${model3DId}`);
    }


    // Sort matching animation groups into "legacy" (no suffix; played per-node via beginAnimation
    // for backwards compatibility) and "phased" (intro/loop/outro; played as cloned AnimationGroups
    // by the build phase sequencer).
    const allowedLegacyAnimationUniqueIds: Set<number> = new Set();
    const phasedSourceGroups: { phase: BuildAnimationPhase, group: AnimationGroup }[] = [];
    if (assetContainer.animationGroups) {
      assetContainer.animationGroups.forEach(animationGroup => {
        if (animationGroup.name.startsWith(model3DEntity?.gltfName)) {
          const classification = BabylonModelService.classifyAnimationGroup(animationGroup.name, model3DEntity!.gltfName);
          if (classification === 'legacy') {
            animationGroup.targetedAnimations.forEach(targetedAnimation => {
              allowedLegacyAnimationUniqueIds.add(targetedAnimation.animation.uniqueId);
            })
          } else {
            phasedSourceGroups.push({phase: classification, group: animationGroup});
          }
        }
      });
    }

    let node = assetContainer
      .getNodes()
      .find(childNode => childNode.name === model3DEntity.gltfName);

    if (!node) {
      throw new Error(`Node withe name "${model3DEntity.gltfName}" from model3DId '${model3DId}' not found'`);
    }

    // Keyed by Babylon uniqueId (guaranteed unique), NOT node.id: the glTF loader derives `id` from
    // the node name, so two nodes with the same name (e.g. a mesh "Crystal_3_Particle" and a child
    // transform also named "Crystal_3_Particle" holding its particles) collide on `id`. With an id
    // key the later node overwrites the mesh entry, so sibling InstancedMeshes resolve their source
    // to the wrong (non-mesh) node and come through material-less / dropped from the graph.
    const sourceMap = new Map<number, Mesh>();
    const nodeByName = new Map<string, Node>();
    const renderObject = new RenderObject(this.renderer);
    let transformNode = this.deepCloneNode(node, parent, sourceMap, nodeByName, gltfHelper, allowedLegacyAnimationUniqueIds, renderObject, diplomacy);
    renderObject.setModel3D(transformNode);
    renderObject.setPositionXZ(0.0, 0.0);

    // Clone phased animation groups, retargeting each Animation onto the corresponding cloned node.
    // This is the canonical Babylon way to give each unit instance its own independent phase animations.
    phasedSourceGroups.forEach(({phase, group}) => {
      const clonedGroup = group.clone(`${group.name}#${transformNode.uniqueId}`, (originalTarget: any) => {
        if (!originalTarget) {
          return originalTarget;
        }
        if (originalTarget.uniqueId !== undefined) {
          const clonedById = sourceMap.get(originalTarget.uniqueId);
          if (clonedById) return clonedById;
        }
        if (originalTarget.name) {
          const clonedByName = nodeByName.get(originalTarget.name);
          if (clonedByName) return clonedByName;
        }
        // Fallback: leave the original target. Better than nothing — a missing target would throw.
        return originalTarget;
      });
      renderObject.addPhasedAnimationGroup(phase, clonedGroup);
    });

    return renderObject;
  }

  private static classifyAnimationGroup(animationGroupName: string, gltfName: string): AnimationGroupClassification {
    const suffix = animationGroupName.substring(gltfName.length);
    if (suffix === '_intro') return 'intro';
    if (suffix === '_loop') return 'loop';
    if (suffix === '_outro') return 'outro';
    if (suffix === '_progress') return 'progress';
    return 'legacy';
  }

  private deepCloneNode(root: Node,
                        parent: Node | null,
                        sourceMap: Map<number, Mesh>,
                        nodeByName: Map<string, Node>,
                        gltfHelper: GltfHelper,
                        allowedAnimationUniqueIds: Set<number>,
                        renderObject: RenderObject,
                        diplomacy?: Diplomacy): TransformNode {
    let clonedRoot = root.clone(root.name, parent, true);
    if (!clonedRoot) {
      return root as TransformNode;
    }
    clonedRoot.metadata = {};
    sourceMap.set(root.uniqueId, <Mesh>clonedRoot);
    if (root.name) {
      nodeByName.set(root.name, clonedRoot);
    }
    if (clonedRoot instanceof Mesh) {
      const mesh = <Mesh>clonedRoot;
      mesh.receiveShadows = true;
      mesh.hasVertexAlpha = false;
      gltfHelper.handleMaterial(mesh, diplomacy);
    } else if (clonedRoot instanceof TransformNode) {
      const transformNode = <TransformNode>clonedRoot;
      if (root.animations && root.animations.length) {
        transformNode.animations = [];
        root.animations.forEach(animation => {
          transformNode.animations.push(animation.clone());
        })
      }
    }
    this.setupAnimations(root, clonedRoot, allowedAnimationUniqueIds, renderObject);
    this.setupParticleSystems(clonedRoot, renderObject);

    root.getChildren().forEach((child) => {
      if (child instanceof InstancedMesh) {
        const instancedMesh = <InstancedMesh>child;
        const clonedSource = sourceMap.get(instancedMesh.sourceMesh.uniqueId);
        if (clonedSource) {
          const clonedMesh = clonedSource.clone(instancedMesh.name, null, true); // doNotCloneChildren — children are handled by recursive deepCloneNode below
          clonedMesh.metadata = {};
          clonedMesh.setParent(clonedRoot);
          clonedMesh.position.copyFrom(instancedMesh.position);
          clonedMesh.rotation.copyFrom(instancedMesh.rotation);
          if (instancedMesh.rotationQuaternion) {
            clonedMesh.rotationQuaternion = instancedMesh.rotationQuaternion.clone();
          }
          clonedMesh.scaling.copyFrom(instancedMesh.scaling);
          clonedMesh.setPivotMatrix(instancedMesh.getPivotMatrix())
          clonedMesh.receiveShadows = true;
          clonedMesh.hasVertexAlpha = false;
          gltfHelper.handleMaterial(clonedMesh, diplomacy);
          if (instancedMesh.animations && instancedMesh.animations.length) {
            clonedMesh.animations = [];
            instancedMesh.animations.forEach(animation => {
              clonedMesh.animations.push(animation.clone());
            })
          }
          this.setupAnimations(instancedMesh, clonedMesh, allowedAnimationUniqueIds, renderObject);
          if (clonedMesh && instancedMesh.name) {
            nodeByName.set(instancedMesh.name, clonedMesh);
          }
          this.setupParticleSystems(clonedMesh, renderObject);
          // Recursively clone children of the InstancedMesh (e.g. Detail meshes parented to a
          // Column). Without this, child nodes added under instanced meshes in the GLB are lost.
          instancedMesh.getChildren().forEach((grandchild) => {
            this.deepCloneNode(grandchild, clonedMesh, sourceMap, nodeByName, gltfHelper, allowedAnimationUniqueIds, renderObject, diplomacy);
          });
        } else {
          const clonedMesh = instancedMesh.sourceMesh.clone(instancedMesh.name, null, true); // doNotCloneChildren — children are handled by recursive deepCloneNode below
          clonedMesh.metadata = {};
          clonedMesh.setParent(clonedRoot);
          clonedMesh.position.copyFrom(instancedMesh.position);
          clonedMesh.rotation.copyFrom(instancedMesh.rotation);
          if (instancedMesh.rotationQuaternion) {
            clonedMesh.rotationQuaternion = instancedMesh.rotationQuaternion.clone();
          }
          clonedMesh.scaling.copyFrom(instancedMesh.scaling);
          clonedMesh.setPivotMatrix(instancedMesh.getPivotMatrix())
          clonedMesh.receiveShadows = true;
          clonedMesh.hasVertexAlpha = false;
          gltfHelper.handleMaterial(clonedMesh, diplomacy);
          if (instancedMesh.animations && instancedMesh.animations.length) {
            clonedMesh.animations = [];
            instancedMesh.animations.forEach(animation => {
              clonedMesh.animations.push(animation.clone());
            })
          }
          this.setupAnimations(instancedMesh, clonedMesh, allowedAnimationUniqueIds, renderObject);
          if (clonedMesh && instancedMesh.name) {
            nodeByName.set(instancedMesh.name, clonedMesh);
          }
          this.setupParticleSystems(clonedMesh, renderObject);
          // Recursively clone children of the InstancedMesh (same as above for the else branch).
          instancedMesh.getChildren().forEach((grandchild) => {
            this.deepCloneNode(grandchild, clonedMesh, sourceMap, nodeByName, gltfHelper, allowedAnimationUniqueIds, renderObject, diplomacy);
          });
        }
      } else {
        this.deepCloneNode(child, clonedRoot, sourceMap, nodeByName, gltfHelper, allowedAnimationUniqueIds, renderObject, diplomacy);
      }
    })

    return <TransformNode>clonedRoot;
  }

  private setupAnimations(original: Node | null, created: Node | null, allowedAnimationUniqueIds: Set<number>, renderObject: RenderObject) {
    if (!original || !created) {
      return;
    }
    if (original?.animations && original?.animations.length
      && created?.animations && created?.animations.length) {
      original.animations.forEach((originalAnimation) => {
        if (allowedAnimationUniqueIds.has(originalAnimation.uniqueId)) {
          let createdAnimation = created.animations.find(c => c.name == originalAnimation.name);
          if (createdAnimation) {
            renderObject.addEffectAnimation(original, created);
          }
        }
      })
    }
  }

  private setupParticleSystems(node: Node | null, renderObject: RenderObject) {
    if (!node) {
      return;
    }
    if (node instanceof AbstractMesh) {
      const abstractMesh = (<AbstractMesh>node);
      if (abstractMesh.name.startsWith(BabylonModelService.RAZ_P_)) {
        try {
          const particleSystemEntityId = parseInt(abstractMesh.name.replace(BabylonModelService.RAZ_P_, ""), 10);
          let particleSystemEntity = this.getParticleSystemEntity(particleSystemEntityId);
          abstractMesh.isVisible = false;
          renderObject.addEffectParticleSystem(particleSystemEntity, abstractMesh);
        } catch (exception) {
          console.error(exception);
        }
      } else if (abstractMesh.name.startsWith(BabylonModelService.RAZ_M_P_)) {
        try {
          const particleSystemEntityId = parseInt(abstractMesh.name.replace(BabylonModelService.RAZ_M_P_, ""), 10);
          let particleSystemEntity = this.getParticleSystemEntity(particleSystemEntityId);
          abstractMesh.isVisible = false;
          renderObject.setMuzzleFlash(particleSystemEntity, abstractMesh);
        } catch (exception) {
          console.error(exception);
        }
      }

      if (abstractMesh.name.startsWith(BabylonModelService.RAZ_MUZZLE)) {
        abstractMesh.isVisible = false;
        renderObject.setMuzzleMesh(abstractMesh);
      }

      if (abstractMesh.name.startsWith(BabylonModelService.RAZ_TURRET_)) {
        renderObject.setTurretMesh(abstractMesh);
      }
    }
  }

  public static findChildNode(node: Node, namePath: string[]): Node | null {
    if (namePath.length == 0) {
      throw new Error("Empty namePath array is not allowed")
    }

    if (node.id === namePath[0]) {
      if (namePath.length == 1) {
        return node;
      }
      let childNamePath = namePath.slice(1);
      for (let childMesh of node.getChildren()) {
        let found = this.findChildNode(<Mesh>childMesh, childNamePath);
        if (found) {
          return found;
        }
      }
    }
    return null;
  }

  getBabylonMaterial(babylonMaterialId: number | null, diplomacy?: Diplomacy): Material {
    if (babylonMaterialId === null) {
      throw new Error(`getBabylonMaterial(): babylonMaterialId undefined`);
    }
    babylonMaterialId = GwtHelper.gwtIssueNumber(babylonMaterialId);

    let material: Material = <NodeMaterial>this.babylonMaterialContainer.getBabylonModel(babylonMaterialId);
    if (!material) {
      console.error(`No material for babylonMaterialId '${babylonMaterialId}'`);
      material = this.createMissingBabylonMaterial(babylonMaterialId);
    }

    return material;
  }

  private createMissingBabylonMaterial(babylonMaterialId: number): Material {
    let material = new SimpleMaterial(`Missin material '${babylonMaterialId}'`, this.scene);
    material.diffuseColor = new Color3(1, 0, 0);
    return material;
  }

  getParticleSystemEntity(id: number): ParticleSystemEntity {
    id = GwtHelper.gwtIssueNumber(id);

    let particleSystemEntity = this.particleSystemContainer.getEntity(id);
    if (particleSystemEntity) {
      return particleSystemEntity;
    }

    throw new Error(`No ParticleSystemEntity for '${id}'`);
  }

  getNodeParticleSystemSet(particleSystemEntityId: number): NodeParticleSystemSet | null {
    return this.particleSystemContainer.getBabylonModel(particleSystemEntityId) ?? null;
  }

  /**
   * The glbs with the fewest models first.
   * <p>
   * The start models - builder, factory, harvester, crystals - have a glb of their own since
   * 2026-11-13: 1.1 MB against the 3.8 MB that carried every model. The base used to go down at
   * about 13 s and the models land at about 19 s, so the builder of a first-time player spent its
   * first seconds invisible; of 119 players who left quest 358 without ever pressing build, 61% had
   * no models yet. The small glb only helps if it does not share the line with the large one, so
   * it goes first and the glb container loads one at a time (GlbContainer#maxConcurrentLoads).
   * <p>
   * Model count stands in for the byte size, which the client does not know before the download:
   * the start glb is small precisely because it holds few models. Whoever asks for a model before
   * the load starts is still served first (BabylonModelContainer#load).
   */
  private smallestFirst(gltfs: GltfEntity[], model3DEntities: Model3DEntity[]): GltfEntity[] {
    const modelCount = new Map<number, number>();
    (model3DEntities ?? []).forEach(model => modelCount.set(model.gltfEntityId, (modelCount.get(model.gltfEntityId) ?? 0) + 1));
    return [...(gltfs ?? [])].sort((a, b) => (modelCount.get(a.id) ?? 0) - (modelCount.get(b.id) ?? 0) || a.id - b.id);
  }

  private setupModel3DEntities(model3DEntities: Model3DEntity[]) {
    this.model3DEntities.clear();
    if (model3DEntities) {
      model3DEntities.forEach(model3DEntity => {
        this.model3DEntities.set(model3DEntity.id, model3DEntity);
      });
    }
  }
}


