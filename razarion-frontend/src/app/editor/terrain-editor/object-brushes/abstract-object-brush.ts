import {Vector3} from "@babylonjs/core/Maths/math.vector";

/** A placed terrain object as the brushes see it: an entry of the studio's draft */
export interface BrushObject {
  readonly position: { readonly x: number, readonly z: number };
}

/**
 * Everything an object brush needs from the editor it runs in. The editors (ObjectTerrainEditorComponent,
 * the studio's Planet tab) implement this so the brushes stay free of the renderer/REST wiring and only deal
 * with placement geometry. All coordinates are Babylon world coordinates (x, z = ground plane; y = height).
 */
export interface ObjectBrushContext<O extends BrushObject> {
  /** Ground height at world (x, z), or null if there is no ground there (e.g. water / off-map). */
  groundHeightAt(x: number, z: number): number | null;

  /** The placed terrain objects (persisted + pending-new) not further than reach from world (x, z). */
  objectsNear(x: number, z: number, reach: number): O[];

  /**
   * Config ids the scatter/mountain brush draws from; each placement picks one at random so a stroke
   * can mix several object types. Empty means nothing is selected (the brush places nothing).
   */
  scatterConfigIds(): number[];

  /**
   * Create one terrain object at world (x, z) with the given ground height, yaw (rad, around the
   * vertical axis) and uniform scale. If tiltNormal is given the object is additionally tilted so its
   * up-axis follows the terrain normal. Handles mesh creation and pending-list bookkeeping.
   */
  createObject(configId: number, x: number, z: number, height: number, yaw: number, scale: number, tiltNormal?: Vector3): void;

  /** Remove one terrain-object node, handling mesh dispose and pending-list bookkeeping. */
  deleteObjectNode(node: O): void;

  /**
   * Move one terrain-object node to world (x, z), re-snapping its height to the terrain, and register
   * the move so it is persisted on save (handles both persisted and pending-new objects).
   */
  moveObjectNode(node: O, x: number, z: number): void;
}

export abstract class AbstractObjectBrush<O extends BrushObject> {
  /** Brush radius in meters (also drives the cursor disc and the stroke dab spacing). */
  radius = 20;

  protected constructor(protected readonly ctx: ObjectBrushContext<O>) {
  }

  /** Apply the brush once, centred on the given world position (one "dab" of a stroke). */
  abstract apply(center: Vector3): void;

  /** Uniformly distributed random point inside the brush disc around `center` (x/z plane). */
  protected randomPointInDisc(center: Vector3): { x: number, z: number } {
    const angle = 2 * Math.PI * Math.random();
    const r = this.radius * Math.sqrt(Math.random()); // sqrt → uniform over area, not clustered at centre
    return {x: center.x + r * Math.cos(angle), z: center.z + r * Math.sin(angle)};
  }
}
