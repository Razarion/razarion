import {ActionEvent} from "@babylonjs/core/Actions/actionEvent";
import {ActionManager} from "@babylonjs/core/Actions/actionManager";
import {ExecuteCodeAction} from "@babylonjs/core/Actions/directActions";
import {Animation} from "@babylonjs/core/Animations/animation";
import {NodeMaterial} from "@babylonjs/core/Materials/Node/nodeMaterial";
import {Color3} from "@babylonjs/core/Maths/math.color";
import {Matrix, Vector3} from "@babylonjs/core/Maths/math.vector";
import {AbstractMesh} from "@babylonjs/core/Meshes/abstractMesh";
import {LinesMesh} from "@babylonjs/core/Meshes/linesMesh";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder";
import {TransformNode} from "@babylonjs/core/Meshes/transformNode";
import {Tools} from "@babylonjs/core/Misc/tools";
import {Nullable} from "@babylonjs/core/types";
import {Observer} from "@babylonjs/core/Misc/observable";
import {
  BabylonItem,
  BaseItemType,
  BoxItemType,
  Diplomacy,
  ItemType,
  MarkerConfig,
  ResourceItemType,
  TerrainType,
  Vertex
} from "../../gwtangular/GwtAngularFacade";
import {BabylonModelService} from "./babylon-model.service";
import {BabylonRenderServiceAccessImpl} from "./babylon-render-service-access-impl.service";
import {ActionService, SelectionInfo} from "../action.service";
import {UiConfigCollectionService} from "../ui-config-collection.service";
import {SelectionService as TsSelectionService} from "../selection.service";
import {RenderObject} from './render-object';
import {PressMouseVisualization} from './press-mouse-visualization';
import {AdvancedDynamicTexture} from '@babylonjs/gui/2D/advancedDynamicTexture';
import {StackPanel} from '@babylonjs/gui/2D/controls/stackPanel';
import {Image} from '@babylonjs/gui/2D/controls/image';
import {Control} from '@babylonjs/gui/2D/controls/control';
import {GwtHelper} from '../../gwtangular/GwtHelper';
import {isTouchDevice, promptAssemblyLengthBeside, promptAssemblyWidthPx, promptFitsAt, promptOffsets, PROMPT_GEOMETRY, PROMPT_HEIGHT_PX, PROMPT_IDEAL_HEIGHT_PX, promptScaleChanged, PromptSide} from './prompt-geometry';

export class BabylonItemImpl implements BabylonItem {
  private static readonly HIGHLIGHT_HOVER_INTENSITY = 0.55;
  // Bracket arm length is a fraction of the AABB's smallest extent (clamped) so brackets stay
  // visually balanced across tiny boxes and large buildings.
  private static readonly BRACKET_ARM_FRACTION = 0.22;
  private static readonly BRACKET_ARM_MIN = 0.35;
  private static readonly BRACKET_ARM_MAX = 1.5;
  /** Which arrow asset points back at the item from each side the label can sit on. */
  private static readonly ARROW_OF: Record<PromptSide, string> = {
    above: 'down', below: 'up', left: 'right', right: 'left'
  };
  /** How often a running prompt checks whether the camera's scale at its item changed. */
  private static readonly PROMPT_REACH_CHECK_FRAMES = 15;
  /** The upright line whose length on screen is the camera's scale at the item - see promptScale. */
  private static readonly PROMPT_SCALE_PROBE_METERS = 10;
  /**
   * Not readonly: models are no longer all present when the game starts (see
   * BabylonModelService.init), so an item created during the window gets an empty placeholder and
   * swaps in the real model when it lands. Never cache this - always go through
   * {@link getRenderObject}, or a caller ends up holding the placeholder forever.
   */
  private renderObject: RenderObject;
  private readonly modelParent: TransformNode;
  /** Set while a model is on the wire; pulled when the item dies first. */
  private cancelModelRequest: (() => void) | null = null;
  private disposed = false;
  /** Kept so the swapped-in model can be given the same triggers as the placeholder had. */
  private actionManager!: ActionManager;
  private position: Vertex | null = null;
  private angle: number = 0;
  private bracketMesh: LinesMesh | null = null;
  private highlightActive: 'select' | 'hover' | null = null;
  private buildStateObserver: Nullable<Observer<boolean>> = null;
  private visualizationMarkerDisc: Mesh | null = null;
  private selectActive: boolean = false;
  private hoverActive: boolean = false;
  private readonly itemCursorTypeHandler: (selectionInfo: SelectionInfo) => void;
  private lastNormal: Vector3 | null = null;
  private selectionCallback: ((active: boolean) => void) | null = null;
  private itemClickCallback: (() => void) | null = null;
  private selectTipTexture: AdvancedDynamicTexture | null = null;
  /**
   * What the visible select prompt was asked for. The prompt links itself to the model node, so a
   * model arriving mid-tip has to rebuild it - and the tip is exactly what is on screen during the
   * first seconds of a game, which is the window where that happens.
   */
  private selectPromptArgs: { text: string } | null = null;
  private selectTipVisibilityObserver: Nullable<Observer<any>> = null;
  /** Which side of the item the running prompt is on - see showSelectPromptVisualization. */
  private selectPromptSide: PromptSide = 'above';
  /** The item's reach the running float was sized to, and the assembly length - see animateSelectPrompt. */
  private selectPromptReach: number | null = null;
  private selectPromptAssemblyLength = 0;
  /** The camera's scale at the item when the running float was sized - see promptScale. */
  private selectPromptScale: number | null = null;
  /**
   * The same dispatch the mesh's own pick triggers use. Kept reachable so a click that landed on
   * the ground inside this item's footprint can be routed here instead of becoming a move onto a
   * spot the item is standing on. Assigned in the constructor.
   */
  private fireItemClick!: () => void;

  constructor(private id: number,
              public readonly itemType: ItemType,
              public readonly diplomacy: Diplomacy,
              protected rendererService: BabylonRenderServiceAccessImpl,
              protected babylonModelService: BabylonModelService,
              protected uiConfigCollectionService: UiConfigCollectionService,
              protected actionService: ActionService,
              protected tsSelectionService: TsSelectionService,
              parent: TransformNode,
              protected disposeCallback: ((permanent: boolean) => void) | null) {
    this.modelParent = parent;
    const model3DId = itemType.getModel3DId();
    if (model3DId) {
      if (babylonModelService.isModel3DReady(model3DId)) {
        this.renderObject = this.babylonModelService.cloneModel3D(model3DId, parent, diplomacy);
      } else {
        // The glb is still on the wire. Stand up an empty node rather than a stand-in shape: the
        // item is fully alive to the game (it takes positions, clicks and orders), it just has
        // nothing to draw for a moment. A visible stand-in would be worse than nothing - the
        // player would read a sphere as a real unit and shoot at the wrong silhouette.
        this.renderObject = new RenderObject(rendererService);
        this.renderObject.setModel3D(new TransformNode(`Awaiting model ${model3DId} for ${itemType.getInternalName()} '${id}'`, rendererService.getScene()));
        this.cancelModelRequest = babylonModelService.requestModel3D(model3DId, ready => {
          this.cancelModelRequest = null;
          if (ready) {
            this.replaceRenderObject(model3DId);
          } else {
            console.warn(`Model ${model3DId} never arrived for ${itemType.getInternalName()} '${id}' - it stays invisible`);
          }
        });
      }
    } else {
      this.renderObject = new RenderObject(rendererService);
      this.renderObject.setModel3D(MeshBuilder.CreateSphere(`No threeJsModelPackConfigId or meshContainerId for ${itemType.getInternalName()} '${itemType.getId()}'`, {diameter: this.getRadius() * 2}))
      console.warn(`No MeshContainerId or ThreeJsModelPackConfigId for ${itemType.getInternalName()} '${itemType.getId()}'`)
    }

    let actionManager = new ActionManager(rendererService.getScene());
    const fireItemClick = () => {
      // While a building is being placed, a tap says where it goes - the ground path has always
      // ignored it then, an item under the finger did not. A razarion field or a bot next to the
      // spot got selected instead, the builder dropped out of the selection and the placer closed
      // with it - the likeliest reason why, in quest 358 (2026-10-09), a quarter of the factory
      // placers closed about a second after they opened. A box was worse: the builder drove off.
      if (rendererService.baseItemPlacerActive) {
        return;
      }
      if (this.itemClickCallback) {
        this.itemClickCallback();
      }
      actionService.onItemClicked(itemType, id, diplomacy, this);
    };
    this.fireItemClick = fireItemClick;
    const isTouch = (event: ActionEvent) => (event?.sourceEvent as PointerEvent)?.pointerType === 'touch';
    /**
     * Babylon does not only dispatch the pick-up trigger from a release: it was measured firing
     * with a pointermove as its source event, 5ms after the press and 750ms before the finger
     * actually lifted. Requiring the real event is what makes the gesture check below meaningful,
     * because at that bogus moment no gesture has happened yet and every flag still reads false.
     */
    const isTouchRelease = (event: ActionEvent) => {
      const source = event?.sourceEvent as PointerEvent;
      return source?.pointerType === 'touch' && source.type === 'pointerup';
    };
    actionManager.registerAction(
      new ExecuteCodeAction(
        ActionManager.OnPickDownTrigger,
        event => {
          // A finger that starts a pan has to start it somewhere, and on a crowded screen that is
          // usually on top of something. Acting on the press would select that unit before the
          // player has moved a pixel - or, with a selection already made, fire the command that
          // this handler turns a click into: attack the enemy touched, harvest the resource,
          // load units into the container. Touch therefore waits for the release.
          if (isTouch(event)) {
            return;
          }
          fireItemClick();
        }
      )
    );
    actionManager.registerAction(
      new ExecuteCodeAction(
        // OnPickUpTrigger, deliberately not OnPickTrigger. OnPickTrigger looks like the right one -
        // "down and up on the same mesh, no swipe" - but Babylon dispatches it from the delayed
        // click timer that guards its double-click window, so it was measured firing 266ms after
        // the press, before the finger had lifted or moved at all. That is the same defect this
        // whole change is about: a press that lingers becomes a click. OnPickUpTrigger has no such
        // timer - it needs the source-event check below because Babylon reaches it from stray
        // events, but never on a clock.
        ActionManager.OnPickUpTrigger,
        event => {
          if (!isTouchRelease(event)) {
            return;
          }
          // The release runs before TouchCameraControl's own pointerup listener, and the flag is
          // only cleared by the next pointerdown - so a pan that ends here still reads as a
          // gesture. Do not rely on Babylon's swipe suppression instead: its _isSwiping stayed
          // false across a measured 160px drag.
          if (rendererService.touchCameraControl?.isGesturing()) {
            return;
          }
          fireItemClick();
        }
      )
    );
    this.itemCursorTypeHandler = (selectionInfo: SelectionInfo) => {
      if (diplomacy === Diplomacy.OWN) {
        if (this.tsSelectionService.canContain(this as any)) {
          actionManager.hoverCursor = "url(\"cursors/load.png\") 15 15, auto"
        } else if (this.tsSelectionService.canBeFinalizeBuild(this as any)) {
          actionManager.hoverCursor = "url(\"cursors/finalize-build.png\") 15 15, auto"
        } else {
          actionManager.hoverCursor = "pointer"
        }
        return;
      }

      if (diplomacy === Diplomacy.BOX) {
        if (selectionInfo.hasOwnMovable) {
          actionManager.hoverCursor = "url(\"cursors/pick.png\") 15 15, auto"
        } else {
          actionManager.hoverCursor = "pointer"
        }
        return;
      }

      if (diplomacy === Diplomacy.ENEMY) {
        if (selectionInfo.hasAttackers) {
          actionManager.hoverCursor = "url(\"cursors/attack.png\") 15 15, auto"
        } else {
          actionManager.hoverCursor = "pointer"
        }
        return;
      }

      if (diplomacy === Diplomacy.RESOURCE) {
        if (selectionInfo.hasHarvesters) {
          actionManager.hoverCursor = "url(\"cursors/collect.png\") 15 15, auto"
        } else {
          actionManager.hoverCursor = "pointer"
        }
        return;
      }
    }
    actionService.addCursorHandler(this.itemCursorTypeHandler);
    this.actionManager = actionManager;
    this.attachRenderObject();
  }

  /**
   * Everything the item hangs on its model. Called once at construction, and again for the real
   * model when it replaces the placeholder - so the two paths can never drift apart.
   */
  private attachRenderObject(): void {
    this.renderObject.setParent(this.modelParent);
    this.renderObject.setName(`${this.itemType.getInternalName()} '${this.id}')`);
    // Water units (ships, water buildings) skip shadow casting — the only
    // surface the shadow could land on is the underwater seabed, where it
    // looks unnatural and hides the bow-wave foam halo overlay.
    if (!this.isWaterUnit()) {
      this.renderObject.addAllShadowCasters(this.rendererService);
    }
    this.renderObject.setActionManager(this.actionManager);
    this.buildStateObserver = this.renderObject.onBuildAnimationActiveChanged.add(() => {
      this.updateHighlight();
    });
  }

  /**
   * Swap the placeholder for the model that just arrived. The item keeps its identity - the game
   * engine holds this object and never learns that the node underneath it changed - so everything
   * that was attached to the old node has to be moved across: the highlight, the marker disc, the
   * linked GUI of a subclass, and the transform, which is re-derived from the item's own last
   * known position rather than copied off the placeholder.
   */
  private replaceRenderObject(model3DId: number): void {
    if (this.disposed) {
      return;
    }
    const placeholder = this.renderObject;
    const selectPrompt = this.selectPromptArgs;
    if (this.buildStateObserver) {
      placeholder.onBuildAnimationActiveChanged.remove(this.buildStateObserver);
      this.buildStateObserver = null;
    }
    // Brackets are built from the old node's bounding box. Dropping them clears highlightActive,
    // so the updateHighlight() below rebuilds them against the real model's extents - which are
    // the ones the player is actually looking at.
    this.removeHighlight();
    placeholder.removeAllShadowCasters(this.rendererService);
    this.rendererService.getScene().removeTransformNode(placeholder.getModel3D());

    this.renderObject = this.babylonModelService.cloneModel3D(model3DId, this.modelParent, this.diplomacy);
    this.attachRenderObject();

    // Re-parent before disposing: RenderObject.dispose() calls Node.dispose(), which recurses into
    // descendants - the marker disc hanging under the placeholder would go down with it.
    if (this.visualizationMarkerDisc) {
      this.visualizationMarkerDisc.parent = this.renderObject.getModel3D();
    }
    this.reparentToRenderObject(this.renderObject.getModel3D(), placeholder.getModel3D());
    placeholder.dispose();

    if (this.position) {
      // Re-runs the terrain pick as well, so the model lands on the slope it is standing on
      // instead of inheriting a rotation the placeholder never had.
      this.setPosition(this.position);
    } else {
      this.setAngle(this.angle);
    }
    if (selectPrompt) {
      this.showSelectPromptVisualization(selectPrompt.text);
    }
    this.onRenderObjectReplaced();
    this.updateHighlight();
  }

  /**
   * Move whatever is still hanging under the placeholder onto the real model. The placeholder is
   * an empty node, so its children can only be things the item itself hung there - a wake, a halo,
   * a decal - and every one of them would be disposed with it otherwise.
   */
  private reparentToRenderObject(newRoot: TransformNode, placeholderRoot: TransformNode): void {
    placeholderRoot.getChildren(undefined, true).forEach(child => {
      child.parent = newRoot;
    });
  }

  /**
   * Hook for subclasses that keep something bound to the model node - a linked GUI control, a
   * running animation - and have to re-bind it after the real model replaced the placeholder.
   */
  protected onRenderObjectReplaced(): void {
  }

  getId(): number {
    return this.id;
  }

  getAngle(): number {
    return this.angle;
  }

  setAngle(angle: number): void {
    this.angle = angle;
    let rotation3D: Vector3;
    if (this.lastNormal) {
      rotation3D = this.calculateRotation(this.lastNormal);
    } else {
      rotation3D = new Vector3(0, Tools.ToRadians(90) - this.angle, 0)
    }
    if (this.onRotation3D(rotation3D)) {
      this.renderObject.setRotation(rotation3D);
    }
  }

  getPosition(): Vertex | null {
    return this.position;
  }

  dispose(): void {
    this.disposeInternal(true);
  }

  removeFromView(): void {
    this.disposeInternal(false);
  }

  stopAllAnimations(): void {
    this.renderObject.stopAllAnimations();
  }

  /**
   * The model goes whatever happens before it. BaseItemUiService forgets the item first and then
   * asks it to leave the view; a step here that threw left the model standing in the scene, still
   * answering the cursor, and when the unit came back into view a second model was put on top of
   * it. Driven away, the unit left an unselectable twin behind (local play test 2026-11-03, a
   * builder at L3).
   */
  private disposeInternal(permanent: boolean): void {
    this.disposed = true;
    try {
      // A unit can die - or be scrolled out of view - while its model is still downloading. Without
      // this the callback would fire into a disposed item and clone a model nobody can see.
      if (this.cancelModelRequest) {
        this.cancelModelRequest();
        this.cancelModelRequest = null;
      }
      if (this.disposeCallback) {
        this.disposeCallback(permanent);
      }
      // The prompt lives in a fullscreen GUI texture of its own, linked to this item's node. Losing
      // the item does not take the texture with it: the panel stayed on screen, stuck at the border
      // where the link last put it, long after the thing it pointed at was gone.
      this.hideSelectPromptVisualization();
      this.actionService.removeCursorHandler(this.itemCursorTypeHandler);
      if (this.buildStateObserver) {
        this.renderObject.onBuildAnimationActiveChanged.remove(this.buildStateObserver);
        this.buildStateObserver = null;
      }
      this.removeHighlight();
    } catch (e) {
      BabylonItemImpl.reportDisposeFailure(this.itemType.getInternalName(), this.id, e);
    }
    this.disposeRenderObject();
  }

  protected disposeRenderObject(): void {
    this.renderObject.removeAllShadowCasters(this.rendererService)
    this.rendererService.getScene().removeTransformNode(this.renderObject.getModel3D());
    this.renderObject.dispose();
  }

  /** A warning, so it reaches the server log - the step that failed is what is not known yet. */
  protected static reportDisposeFailure(name: string, id: number, e: unknown): void {
    console.warn(`[ItemDispose] ${name} '${id}': ${e instanceof Error ? e.stack ?? e.message : e} - the model is disposed anyway`);
  }

  setPosition(position: Vertex): void {
    if (position) {
      // Position
      let position3D = new Vector3(position.getX(), position.getZ(), position.getY());
      if (this.onPosition3D(position3D)) {
        this.renderObject.setPosition(position3D);
      }
      // Rotation
      let normal: Vector3;
      // Water units and fixed-vertical items (e.g. buildings) use a flat normal
      // (0, 1, 0) so they stand upright instead of tilting to the terrain slope.
      if (this.isWaterUnit() || this.isFixVerticalNorm()) {
        normal = new Vector3(0, 1, 0);
      } else {
        // What it stands on, without a ray through the ground mesh - see terrainNormalAt
        normal = this.rendererService.terrainNormalAt(position.getX(), position.getY()) ?? new Vector3(0, 1, 0);
      }
      this.lastNormal = normal;
      let rotation3D = this.calculateRotation(normal);
      this.renderObject.setRotation(rotation3D);
    }
    this.position = position;
  }

  protected isWaterUnit(): boolean {
    if ((<BaseItemType>this.itemType).getPhysicalAreaConfig !== undefined) {
      const terrainType = (<BaseItemType>this.itemType).getPhysicalAreaConfig().getTerrainType();
      return GwtHelper.gwtIssueStringEnum(terrainType, TerrainType) === TerrainType.WATER;
    }
    return false;
  }

  // Items flagged fixVerticalNorm (buildings, resources, boxes) stand upright on the
  // vertical axis instead of tilting to the terrain normal like vehicles do.
  protected isFixVerticalNorm(): boolean {
    const baseItemType = <BaseItemType>this.itemType;
    if (baseItemType.getPhysicalAreaConfig !== undefined) {
      return baseItemType.getPhysicalAreaConfig().isFixVerticalNorm();
    }
    const flaggedItemType = <ResourceItemType | BoxItemType>this.itemType;
    if (flaggedItemType.isFixVerticalNorm !== undefined) {
      return flaggedItemType.isFixVerticalNorm();
    }
    return false;
  }

  onPosition3D(position3D: Vector3): boolean {
    return true;
  }

  onRotation3D(rotation3D: Vector3): boolean {
    return true;
  }

  setItemClickCallback(callback: (() => void) | null) {
    this.itemClickCallback = callback;
  }

  private calculateRotation(normal: Vector3): Vector3 {
    let direction = new Vector3(Math.cos(this.angle), 0, Math.sin(this.angle));
    const forward = direction.normalize();
    const right = Vector3.Cross(normal, forward).normalize();
    const correctedForward = Vector3.Cross(right, normal).normalize();

    const pitch = Math.asin(-correctedForward.y);
    const yaw = Math.atan2(correctedForward.x, correctedForward.z);
    const roll = Math.atan2(right.y, normal.y);

    const correctedRoll = (normal.y < 0) ? roll + Math.PI : roll;

    return new Vector3(pitch, yaw, correctedRoll);
  }

  isEnemy(): boolean {
    return this.diplomacy == Diplomacy.ENEMY;
  }

  select(active: boolean): void {
    this.selectActive = active;
    this.updateHighlight();
    if (this.selectionCallback) {
      this.selectionCallback(active);
    }
  }

  hover(active: boolean): void {
    this.hoverActive = active;
    this.updateHighlight();
  }

  mark(markerConfig: MarkerConfig | null): void {
    if (markerConfig) {
      if (!markerConfig.nodesMaterialId) {
        console.warn("markerConfig.nodesMaterialId == null");
        return;
      }
      if (this.visualizationMarkerDisc) {
        this.visualizationMarkerDisc.dispose();
        console.warn("this.visualizationMarkerDisc != null")
      }
      this.visualizationMarkerDisc = MeshBuilder.CreateDisc("Visualization item marker", {radius: markerConfig.radius});
      let nodeMaterial = this.babylonModelService.getBabylonMaterial(markerConfig.nodesMaterialId);
      this.visualizationMarkerDisc.material = nodeMaterial.clone(`${nodeMaterial.name} '${this.getId()}'`);
      this.visualizationMarkerDisc.position.y = 0.01;
      this.visualizationMarkerDisc.rotation.x = Tools.ToRadians(90);
      this.visualizationMarkerDisc.isPickable = false;
      this.visualizationMarkerDisc.parent = this.renderObject.getModel3D();
      (<NodeMaterial>this.visualizationMarkerDisc.material).ignoreAlpha = false; // Can not be saved in the NodeEditor
    } else {
      if (this.visualizationMarkerDisc) {
        this.visualizationMarkerDisc.dispose();
        this.visualizationMarkerDisc = null;
      }
    }
  }

  showSelectPromptVisualization(text: string = "Click to select"): void {
    // Overwriting the fields would leave the previous texture on screen with an observer nobody
    // can reach any more - a second prompt that never goes away.
    this.hideSelectPromptVisualization();
    this.selectPromptArgs = {text};
    const touch = isTouchDevice();
    // A finger has no button to click, and the mouse icon beside the text is about a mouse.
    const shown = touch ? text.replace(/^Click\b/, 'Tap') : text;
    this.selectTipTexture = AdvancedDynamicTexture.CreateFullscreenUI("Select tip");
    // Every pixel below is read against this, so the prompt keeps its share of the picture on a
    // phone instead of covering it - see PROMPT_IDEAL_HEIGHT_PX.
    this.selectTipTexture.idealHeight = PROMPT_IDEAL_HEIGHT_PX;
    // Picking stays on for the bubble and its arrow only (makePromptTappable); everywhere else the
    // texture has no control under the pointer and lets it through to the scene.
    let pressMouseVisualization = new PressMouseVisualization(true, this.rendererService);
    pressMouseVisualization.label.text = shown;
    // Sized by the text, not by a number per prompt. The fixed widths were a table of exceptions
    // (PROMPT_WIDTHS in guidance-view) and still cut "Click to attack" in two on a phone, where
    // the second line did not fit the label's height either.
    const bubbleWidth = pressMouseVisualization.fitToText(touch);
    let stackPanel = new StackPanel();
    stackPanel.spacing = PROMPT_GEOMETRY.spacing;

    // Above the item by preference. An item high in the picture has no room there - the label
    // would be cut off at the top edge while the item itself looks perfectly visible, which is
    // what it did on every phone in portrait. Then below, and beside when the picture is too
    // narrow for the label to be centred on the item at all.
    const side = this.choosePromptSide(shown, touch);
    this.selectPromptSide = side;
    const horizontal = side === 'left' || side === 'right';
    const arrow = new Image();
    arrow.source = `babylon-gui/arrow-${BabylonItemImpl.ARROW_OF[side]}.svg`;
    arrow.width = `${horizontal ? PROMPT_GEOMETRY.arrowHeight : PROMPT_GEOMETRY.arrowThickness}px`;
    arrow.height = `${horizontal ? PROMPT_GEOMETRY.arrowThickness : PROMPT_GEOMETRY.arrowHeight}px`;
    stackPanel.isVertical = !horizontal;
    // Both dimensions in pixels, and neither left at the default "100%". StackPanel only sizes
    // itself along its own axis, so the other one would stay as wide or as tall as the whole
    // picture - and a panel that hangs over an edge gets its contents centred in what is left of
    // it instead of on the item. See fitToText.
    if (horizontal) {
      stackPanel.height = `${PROMPT_GEOMETRY.arrowThickness}px`;
    } else {
      stackPanel.width = `${bubbleWidth}px`;
    }
    // The arrow always points from the label back at the item, so it comes second when the label
    // is above or left of it and first when it is below or right of it.
    const labelFirst = side === 'above' || side === 'left';
    for (const control of labelFirst ? [pressMouseVisualization.getContainer(), arrow]
      : [arrow, pressMouseVisualization.getContainer()]) {
      stackPanel.addControl(control);
    }
    this.selectTipTexture.addControl(stackPanel)
    stackPanel.linkWithMesh(this.getContainer());
    this.makePromptTappable([pressMouseVisualization.getContainer(), arrow], shown);

    // How long the assembly is along the direction it floats in - which is what decides how far
    // its centre has to sit from the item for the near end to clear it. Beside the item that is
    // the whole width of arrow plus label; above it, only the height.
    const lengthOf = (bubble: number) =>
      horizontal ? promptAssemblyLengthBeside(bubble) : PROMPT_HEIGHT_PX;
    this.animateSelectPrompt(stackPanel, side, lengthOf(bubbleWidth));

    this.watchSelectPromptOnScreen(stackPanel, () => {
      const width = pressMouseVisualization.refitWidth();
      if (width === null) {
        return;
      }
      // The text turned out wider or narrower than the first guess, so the assembly is a
      // different length and has to float at a different distance.
      if (!horizontal) {
        stackPanel.width = `${width}px`;
      }
      this.animateSelectPrompt(stackPanel, side, lengthOf(width));
    });
  }

  /**
   * A tap on the bubble or its arrow does what a tap on the item does. The "go there" chip next to
   * an out-of-view arrow is a button that looks the same, and players used it in 894 sessions in two
   * weeks (PROD to 2026-10-18) - so a green bubble reads as something to tap. This one used to let
   * the tap fall through to the ground underneath, which could even drop the selection or send a
   * unit there. Now every green bubble works when tapped.
   */
  private makePromptTappable(controls: Control[], shown: string): void {
    for (const control of controls) {
      control.isPointerBlocker = true;
      control.hoverCursor = 'pointer';
      control.onPointerClickObservable.add(() => {
        this.rendererService.reportFirstInteraction('PROMPT_TAP', shown);
        this.fireItemClick();
      });
    }
  }

  /**
   * Floats the prompt beside or above the item, between the near and the far gap - sized to how far
   * the item reaches toward it on screen right now, see promptOffsets.
   */
  private animateSelectPrompt(stackPanel: StackPanel, side: PromptSide, assemblyLength: number): void {
    const horizontal = side === 'left' || side === 'right';
    const frameRate = 100;
    const property = horizontal ? "linkOffsetX" : "linkOffsetY";
    const slide = new Animation("promptFloat", property, frameRate, Animation.ANIMATIONTYPE_FLOAT,
      Animation.ANIMATIONLOOPMODE_CYCLE);
    const sign = side === 'below' || side === 'right' ? 1 : -1;
    const reach = this.promptReach(side);
    this.selectPromptReach = reach;
    this.selectPromptScale = this.promptScale();
    this.selectPromptAssemblyLength = assemblyLength;
    const {near, far} = promptOffsets(assemblyLength, reach);
    slide.setKeys([
      {frame: 0, value: sign * near},
      {frame: 2 * frameRate, value: sign * far},
      {frame: 3 * frameRate, value: sign * near}
    ]);
    const scene = this.rendererService.getScene();
    scene.stopAnimation(stackPanel);
    stackPanel.animations = [slide];
    scene.beginAnimation(stackPanel, 0, 3 * frameRate, true, 4);
  }

  /**
   * Whether the label fits above the item right now. Unknown projection keeps the old side: a
   * prompt above is what every case up to now looked like, and the guide only asks for one where
   * it has already decided that one of the two sides has room.
   */
  private choosePromptSide(text: string, touch: boolean): PromptSide {
    const projected = this.projectPromptAnchor();
    if (projected === null) {
      return 'above';
    }
    const fit = this.promptFit(projected, text, touch);
    // Unreadable is not this method's to answer - the guide decided there was room before it
    // asked for a prompt at all, and half a second of the world moving is not worth a blank
    // screen. Above is what the prompt has always looked like.
    return fit.readable ? fit.side : 'above';
  }

  private promptFit(projected: { x: number, y: number }, text: string, touch: boolean) {
    const engine = this.rendererService.getScene().getEngine();
    return promptFitsAt(projected.x, projected.y, engine.getRenderWidth(), engine.getRenderHeight(),
      this.rendererService.getHudBottomPixels(), promptAssemblyWidthPx(text, !touch));
  }

  /**
   * How far the item's model reaches from its anchor toward the prompt's side on screen, in the
   * prompt's ideal pixels (PROMPT_IDEAL_HEIGHT_PX), or null when that cannot be measured - then the
   * prompt keeps the fixed gaps. Only meshes that are drawn count, so a hidden helper mesh does not
   * push the arrow away; promptOffsets caps the result at the fixed gaps anyway.
   */
  private promptReach(side: PromptSide): number | null {
    const scene = this.rendererService.getScene();
    const camera = scene.activeCamera;
    const anchor = this.projectPromptAnchor();
    if (!camera || anchor === null) {
      return null;
    }
    const engine = scene.getEngine();
    const viewport = camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
    const transform = scene.getTransformMatrix();
    let reach: number | null = null;
    try {
      for (const mesh of this.getContainer().getChildMeshes(false)) {
        if (!mesh.isEnabled() || !mesh.isVisible || mesh.getTotalVertices() === 0) {
          continue;
        }
        for (const corner of mesh.getBoundingInfo().boundingBox.vectorsWorld) {
          const p = Vector3.Project(corner, Matrix.Identity(), transform, viewport);
          const toward = side === 'above' ? anchor.y - p.y
            : side === 'below' ? p.y - anchor.y
              : side === 'left' ? anchor.x - p.x
                : p.x - anchor.x;
          reach = Math.max(reach ?? 0, toward);
        }
      }
    } catch (e) {
      return null;
    }
    if (reach === null || engine.getRenderHeight() <= 0) {
      return null;
    }
    return reach * PROMPT_IDEAL_HEIGHT_PX / engine.getRenderHeight();
  }

  /**
   * The camera's scale at the item: the length on screen, in render pixels, of an upright line of
   * PROMPT_SCALE_PROBE_METERS at its anchor. It changes with zoom and camera angle and not with
   * what the item's model does, which is the point - see promptScaleChanged. Null when the anchor
   * is not in front of the camera.
   */
  private promptScale(): number | null {
    const scene = this.rendererService.getScene();
    const camera = scene.activeCamera;
    if (!camera) {
      return null;
    }
    const engine = scene.getEngine();
    const viewport = camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
    const transform = scene.getTransformMatrix();
    const foot = this.getContainer().getAbsolutePosition();
    const head = foot.add(new Vector3(0, BabylonItemImpl.PROMPT_SCALE_PROBE_METERS, 0));
    const a = Vector3.Project(foot, Matrix.Identity(), transform, viewport);
    const b = Vector3.Project(head, Matrix.Identity(), transform, viewport);
    if (a.z <= 0 || a.z >= 1 || b.z <= 0 || b.z >= 1) {
      return null;
    }
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  private projectPromptAnchor(): { x: number, y: number } | null {
    const scene = this.rendererService.getScene();
    const camera = scene.activeCamera;
    if (!camera) {
      return null;
    }
    const projected = Vector3.Project(
      this.getContainer().getAbsolutePosition(),
      Matrix.Identity(),
      scene.getTransformMatrix(),
      camera.viewport.toGlobal(scene.getEngine().getRenderWidth(), scene.getEngine().getRenderHeight()));
    if (projected.z <= 0 || projected.z >= 1) {
      return null;
    }
    return {x: projected.x, y: projected.y};
  }

  /**
   * A GUI control linked to a mesh does not disappear when the mesh leaves the screen - Babylon
   * writes the projected position into left/top unclamped (`Control._moveToProjectedPosition`),
   * so the prompt is simply cut off at the edge while the tip goes on waiting for a click on it.
   * Hide it instead; the tip puts an out-of-view marker on the target, and that is what should
   * lead the way back.
   *
   * The label counts, not only the anchor. Checking the anchor alone was the older half of this:
   * an item near the top of the picture is on screen by every test here while its label, 290 px
   * above it, is not - and on a phone in portrait 290 px is 42 % of the height.
   */
  private watchSelectPromptOnScreen(stackPanel: StackPanel, refit: () => void): void {
    const scene = this.rendererService.getScene();
    // Babylon knows the text's real width only after it has laid the prompt out, so the first
    // frames correct the bubble to it. A handful, not one: the texture may need a pass or two
    // before the measurement settles.
    let refitFrames = 8;
    // One line per prompt, not one per frame - see RAZ_promptProbe in the render service.
    let panelLogged = false;
    let reachFrames = 0;
    this.selectTipVisibilityObserver =
      scene.onBeforeRenderObservable.add(() => {
        if (refitFrames > 0) {
          refitFrames--;
          refit();
        }
        // Zooming changes how big the item is on screen, so the arrow's tip follows it now and
        // then. Only when the camera changed, not the model: restarting the float on every swing
        // of an animated part (the Spire's turning dish) made the arrow twitch.
        if (++reachFrames >= BabylonItemImpl.PROMPT_REACH_CHECK_FRAMES) {
          reachFrames = 0;
          if (promptScaleChanged(this.selectPromptScale, this.promptScale())) {
            this.animateSelectPrompt(stackPanel, this.selectPromptSide, this.selectPromptAssemblyLength);
          }
        }
        // Only the anchor decides whether the prompt is drawn. Hiding it because the side it was
        // built for stopped fitting would leave the player with nothing at all in the half second
        // until the guide rebuilds it the other way round (isSelectPromptMisplaced), and a label
        // hanging a little over an edge for that long is the smaller of the two.
        const anchor = this.projectPromptAnchor();
        const engine = scene.getEngine();
        const floor = engine.getRenderHeight() - this.rendererService.getHudBottomPixels();
        const visible = anchor !== null
          && anchor.x >= 0 && anchor.x <= engine.getRenderWidth()
          && anchor.y >= 0 && anchor.y <= floor;
        if (stackPanel.isVisible !== visible) {
          stackPanel.isVisible = visible;
        }
        if ((window as any).RAZ_promptProbe && !panelLogged) {
          panelLogged = true;
          const measure = (stackPanel as any)._currentMeasure;
          const anchor = this.projectPromptAnchor();
          console.log('[PanelProbe] ' + JSON.stringify({
            side: this.selectPromptSide,
            anchor: anchor ? [Math.round(anchor.x), Math.round(anchor.y)] : null,
            panel: [Math.round(measure.left), Math.round(measure.top), Math.round(measure.width), Math.round(measure.height)],
            linkOffset: [stackPanel.linkOffsetX, stackPanel.linkOffsetY],
            bubble: stackPanel.children.map(c => [c.name, Math.round((c as any)._currentMeasure.left), Math.round((c as any)._currentMeasure.top), Math.round((c as any)._currentMeasure.width), Math.round((c as any)._currentMeasure.height)])
          }));
        }
      });
  }

  private currentPromptFit() {
    const args = this.selectPromptArgs;
    const projected = this.projectPromptAnchor();
    if (args === null || projected === null) {
      return null;
    }
    const touch = isTouchDevice();
    return this.promptFit(projected, touch ? args.text.replace(/^Click\b/, 'Tap') : args.text, touch);
  }


  /**
   * Whether this item currently carries a prompt. The tip tasks check it: the prompt dies with
   * the item whenever it leaves the view, and an item that is back is not necessarily a new
   * instance the task would recognise as one to put the prompt back on.
   */
  isSelectPromptVisible(): boolean {
    return this.selectTipTexture !== null;
  }

  /**
   * Whether the running prompt is built for the wrong side of its item. Which side the label goes
   * on is decided once, when the prompt is made, and the item moves under the camera afterwards -
   * a player scrolling crosses the line where the label no longer fits above. The watcher hides it
   * then, and this is how the tip finds out that it has to build it again the other way round
   * rather than leave the item without a prompt.
   */
  isSelectPromptMisplaced(): boolean {
    if (this.selectTipTexture === null) {
      return false;
    }
    const fit = this.currentPromptFit();
    return fit !== null && fit.readable && fit.side !== this.selectPromptSide;
  }

  hideSelectPromptVisualization(): void {
    this.selectPromptArgs = null;
    if (this.selectTipVisibilityObserver) {
      this.rendererService.getScene().onBeforeRenderObservable.remove(this.selectTipVisibilityObserver);
      this.selectTipVisibilityObserver = null;
    }
    if (this.selectTipTexture) {
      this.selectTipTexture.dispose();
      this.selectTipTexture = null;
    }
  }

  setSelectionCallback(selectionCallback: ((active: boolean) => void) | null) {
    this.selectionCallback = selectionCallback;
  }

  getRenderObject(): RenderObject {
    return this.renderObject;
  }

  getContainer(): TransformNode {
    return this.renderObject.getModel3D();
  }

  findChildMesh(nodeId: string): Mesh {
    let nodesFound = this.getContainer().getDescendants(false, node => node.id === nodeId);
    if (nodesFound.length > 0) {
      if (nodesFound.length > 1) {
        console.warn(`more then 1 node found in nodeId:${nodeId} babylon-item id ${this.id}`)
      }
      return <Mesh>nodesFound[0];
    }
    throw new Error(`Can not find mesh path '${nodeId}' in '${this.getContainer()}'`);
  }

  isSelectOrHove(): boolean {
    return this.selectActive || this.hoverActive;
  }

  /**
   * Selected, as opposed to merely under the mouse. What the item cockpit follows, and therefore
   * the only thing a tip waiting for a cockpit button may go by - isSelectOrHove() answers true
   * for a hover and had tips declaring "select the builder" done because the cursor happened to
   * rest on it.
   */
  isSelected(): boolean {
    return this.selectActive;
  }

  protected updateItemCursor() {
    this.itemCursorTypeHandler(this.actionService.setupSelectionInfo());
  }

  private updateHighlight(): void {
    // Suppress while a build animation is running — partial mesh visibility during the
    // intro/outro phase produces a wrong AABB and visually noisy bracket positions.
    const buildActive = this.renderObject.isBuildAnimationActive();
    const desired: 'select' | 'hover' | null = buildActive ? null
      : (this.selectActive ? 'select' : (this.hoverActive ? 'hover' : null));
    if (desired === this.highlightActive) {
      return;
    }
    this.removeHighlight();
    if (!desired) {
      return;
    }
    const baseColor = BabylonRenderServiceAccessImpl.color4Diplomacy(this.diplomacy);
    const color: Color3 = desired === 'select'
      ? baseColor
      : baseColor.scale(BabylonItemImpl.HIGHLIGHT_HOVER_INTENSITY);
    this.createBrackets(color);
    this.highlightActive = desired;
  }

  private createBrackets(color: Color3): void {
    const root = this.renderObject.getModel3D();
    const aabb = this.computeLocalAABB(root);
    if (!aabb) {
      return;
    }
    const {min, max} = aabb;
    const sizeX = max.x - min.x;
    const sizeY = max.y - min.y;
    const sizeZ = max.z - min.z;
    if (sizeX <= 0 || sizeY <= 0 || sizeZ <= 0) {
      return;
    }
    const minDim = Math.min(sizeX, sizeY, sizeZ);
    const arm = Math.max(BabylonItemImpl.BRACKET_ARM_MIN,
      Math.min(BabylonItemImpl.BRACKET_ARM_MAX, minDim * BabylonItemImpl.BRACKET_ARM_FRACTION));

    const lines: Vector3[][] = [];
    for (let i = 0; i < 8; i++) {
      const cx = (i & 1) ? max.x : min.x;
      const cy = (i & 2) ? max.y : min.y;
      const cz = (i & 4) ? max.z : min.z;
      // Each arm grows from the corner toward the inside of the box.
      const sx = (i & 1) ? -1 : 1;
      const sy = (i & 2) ? -1 : 1;
      const sz = (i & 4) ? -1 : 1;
      const corner = new Vector3(cx, cy, cz);
      lines.push([corner, new Vector3(cx + sx * arm, cy, cz)]);
      lines.push([corner, new Vector3(cx, cy + sy * arm, cz)]);
      lines.push([corner, new Vector3(cx, cy, cz + sz * arm)]);
    }
    const brackets = MeshBuilder.CreateLineSystem(`Selection brackets '${this.id}'`,
      {lines, updatable: false}, this.rendererService.getScene());
    brackets.color = color;
    brackets.isPickable = false;
    brackets.parent = root;
    // Render after the regular scene so brackets stay visible against the unit and terrain bumps.
    brackets.renderingGroupId = 1;
    this.bracketMesh = brackets;
  }

  // Local-space AABB of the model hierarchy: for each descendant mesh, take its local bounding
  // box corners, transform them into root-local space, and accumulate min/max. Walking corners
  // (rather than relying on world-space vectorsWorld) keeps the box tight regardless of any
  // sub-node rotations.
  private computeLocalAABB(root: TransformNode): { min: Vector3, max: Vector3 } | null {
    root.computeWorldMatrix(true);
    const rootInverse = Matrix.Invert(root.getWorldMatrix());
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let any = false;
    const meshes: AbstractMesh[] = [];
    if (root instanceof AbstractMesh) {
      meshes.push(root);
    }
    root.getChildMeshes(false).forEach(m => meshes.push(m));
    meshes.forEach(mesh => {
      if (!(mesh instanceof Mesh) || mesh.getTotalVertices() === 0) {
        return;
      }
      mesh.computeWorldMatrix(true);
      const bb = mesh.getBoundingInfo().boundingBox;
      const meshToRoot = mesh.getWorldMatrix().multiply(rootInverse);
      for (let i = 0; i < 8; i++) {
        const lx = (i & 1) ? bb.maximum.x : bb.minimum.x;
        const ly = (i & 2) ? bb.maximum.y : bb.minimum.y;
        const lz = (i & 4) ? bb.maximum.z : bb.minimum.z;
        const corner = Vector3.TransformCoordinates(new Vector3(lx, ly, lz), meshToRoot);
        if (corner.x < minX) minX = corner.x;
        if (corner.y < minY) minY = corner.y;
        if (corner.z < minZ) minZ = corner.z;
        if (corner.x > maxX) maxX = corner.x;
        if (corner.y > maxY) maxY = corner.y;
        if (corner.z > maxZ) maxZ = corner.z;
        any = true;
      }
    });
    return any ? {min: new Vector3(minX, minY, minZ), max: new Vector3(maxX, maxY, maxZ)} : null;
  }

  private removeHighlight(): void {
    if (this.bracketMesh) {
      this.bracketMesh.dispose();
      this.bracketMesh = null;
    }
    this.highlightActive = null;
  }

  /**
   * Acts as if the player had hit this item's mesh. Used by the terrain click path when the click
   * landed on the ground this item is standing on.
   */
  triggerClick(): void {
    this.fireItemClick();
  }

  /** Whether this mesh is one of this item's - every mesh of an item carries its ActionManager. */
  ownsMesh(mesh: AbstractMesh | null | undefined): boolean {
    return !!mesh && !!this.actionManager && mesh.actionManager === this.actionManager;
  }

  getRadius(): number {
    if ((<BaseItemType>this.itemType).getPhysicalAreaConfig !== undefined) {
      return (<BaseItemType>this.itemType).getPhysicalAreaConfig().getRadius();
    } else if ((<ResourceItemType>this.itemType).getRadius !== undefined) {
      return (<ResourceItemType>this.itemType).getRadius();
    } else if ((<BoxItemType>this.itemType).getRadius !== undefined) {
      return (<BoxItemType>this.itemType).getRadius();
    } else {
      console.warn(`No radius for ${this.itemType.getInternalName()} '${this.itemType.getId()}'`)
      return 3;
    }
  }
}
