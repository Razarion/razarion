import {Constants} from "@babylonjs/core/Engines/constants";
import {StandardMaterial} from "@babylonjs/core/Materials/standardMaterial";
import {Color3} from "@babylonjs/core/Maths/math.color";
import {Quaternion, Vector3} from "@babylonjs/core/Maths/math.vector";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder";
import {TransformNode} from "@babylonjs/core/Meshes/transformNode";
import {Observer} from "@babylonjs/core/Misc/observable";
import {Scene} from "@babylonjs/core/scene";

const BASE_MILLIS = 800;
const MILLIS_PER_METRE = 30;
/** Units unloaded together come out one after the other. */
const DEPARTURE_GAP_MILLIS = 200;
/** Where in the transporter a unit disappears, above its origin. */
const HOLD_HEIGHT = 0.7;
const HOLD_SCALE = 0.2;
const BEAM_COLOR = new Color3(0.35, 0.75, 1);
const BEAM_ALPHA = 0.22;

/** On the way between the ground (0) and the hold (1): how far across, how high over the straight line, how big. */
export function transferPose(way: number, distance: number): { across: number, lift: number, scale: number } {
  const across = smooth(way);
  return {
    across,
    lift: Math.sin(Math.PI * across) * (1 + 0.12 * distance),
    // Small by the time it is there: the transporter is hardly bigger than what it takes in
    scale: 1 - (1 - HOLD_SCALE) * smooth((way - 0.3) / 0.55)
  };
}

function smooth(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped * clamped * (3 - 2 * clamped);
}

/**
 * A transporter's beam pulls a unit into the hold, or sets it down on the shore. Units are loaded from
 * up to 20 m away, over water, so they cannot drive aboard.
 *
 * The model hangs under a node of its own meanwhile and only that node is moved: the model's position
 * stays the one the game engine gives it, and an unloaded unit can be ordered about at once.
 */
export class ContainerTransfer {
  private static beamMaterial: StandardMaterial | null = null;
  private static readonly nextDeparture = new WeakMap<TransformNode, number>();
  private readonly pivot: TransformNode;
  private readonly beam: Mesh;
  private readonly observer: Observer<Scene>;
  private readonly start: number;
  private readonly millis: number;

  constructor(scene: Scene,
              private readonly model: TransformNode,
              private readonly transporter: TransformNode,
              private readonly unitRadius: number,
              private readonly direction: 'load' | 'unload',
              private readonly onDone: () => void) {
    const now = Date.now();
    this.start = now;
    if (direction === 'unload') {
      this.start = Math.max(now, ContainerTransfer.nextDeparture.get(transporter) ?? 0);
      ContainerTransfer.nextDeparture.set(transporter, this.start + DEPARTURE_GAP_MILLIS);
    }
    this.millis = BASE_MILLIS + MILLIS_PER_METRE * Vector3.Distance(model.position, transporter.position);

    this.pivot = new TransformNode("containerTransfer", scene);
    this.pivot.parent = model.parent;
    model.parent = this.pivot;

    this.beam = MeshBuilder.CreateCylinder("containerTransferBeam",
      {height: 1, diameterTop: 0.15, diameterBottom: 1, tessellation: 16, cap: Mesh.NO_CAP}, scene);
    this.beam.isPickable = false;
    this.beam.material = ContainerTransfer.getBeamMaterial(scene);
    this.beam.rotationQuaternion = new Quaternion();

    this.observer = scene.onBeforeRenderObservable.add(() => this.update());
    this.update();
  }

  /** Ends it where it is: the model is back in its place. */
  cancel(): void {
    this.observer.remove();
    if (!this.model.isDisposed()) {
      this.model.parent = this.pivot.parent;
    }
    this.beam.dispose();
    this.pivot.dispose();
  }

  private update(): void {
    const t = (Date.now() - this.start) / this.millis;
    if (t >= 1) {
      this.cancel();
      this.onDone();
      return;
    }
    // Waiting in the hold for its turn
    this.pivot.setEnabled(t >= 0);
    this.beam.setEnabled(t >= 0);
    if (t < 0) {
      return;
    }

    const ground = this.model.position;
    const hold = this.transporter.position.add(new Vector3(0, HOLD_HEIGHT, 0));
    const pose = transferPose(this.direction === 'load' ? t : 1 - t, Vector3.Distance(ground, hold));
    const position = Vector3.Lerp(ground, hold, pose.across);
    position.y += pose.lift;
    this.pivot.scaling.setAll(pose.scale);
    this.pivot.position = position.subtract(ground.scale(pose.scale));

    const toHold = hold.subtract(position);
    const length = toHold.length();
    if (length > 0.01) {
      const width = 1.4 * this.unitRadius * pose.scale;
      this.beam.scaling.set(width, length, width);
      Vector3.CenterToRef(position, hold, this.beam.position);
      Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, toHold.scale(1 / length), this.beam.rotationQuaternion!);
    }
    this.beam.visibility = Math.min(1, 6 * t, 6 * (1 - t));
  }

  private static getBeamMaterial(scene: Scene): StandardMaterial {
    if (ContainerTransfer.beamMaterial?.getScene() !== scene) {
      const material = new StandardMaterial("containerTransferBeam", scene);
      material.emissiveColor = BEAM_COLOR;
      material.diffuseColor = Color3.Black();
      material.specularColor = Color3.Black();
      material.disableLighting = true;
      material.alpha = BEAM_ALPHA;
      material.alphaMode = Constants.ALPHA_ADD;
      material.backFaceCulling = false;
      ContainerTransfer.beamMaterial = material;
    }
    return ContainerTransfer.beamMaterial!;
  }
}
