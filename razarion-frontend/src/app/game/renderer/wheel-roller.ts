import {Quaternion, Vector3} from "@babylonjs/core/Maths/math.vector";
import {AbstractMesh} from "@babylonjs/core/Meshes/abstractMesh";
import {TransformNode} from "@babylonjs/core/Meshes/transformNode";
import {WheelContact} from "./drive-tracks";

/**
 * The most a wheel turns from one frame to the next (radians). A Viper's wheel really turns ten
 * times a second; with up to ten spokes it would seem to stand or to run backwards on the screen.
 * Below half a spoke (0.31) the eye follows the right way.
 */
export const MAX_WHEEL_STEP = 0.25;

/** How far a wheel of this radius is turned for the distance driven since the last frame. */
export function wheelStep(distance: number, radius: number): number {
  return Math.max(-MAX_WHEEL_STEP, Math.min(MAX_WHEEL_STEP, distance / radius));
}

/**
 * Turns the wheels of a unit's model. In the glbs every wheel is a mesh "Wheel..." of its own with
 * the axle along its local Y; a model without such meshes (ships, buildings) has nothing to turn.
 */
export class WheelRoller {
  private readonly wheels: { mesh: AbstractMesh, rest: Quaternion, radius: number }[] = [];
  private readonly spin = new Quaternion();
  private angle = 0;
  /** The rearmost wheel of either side: the others run in its track */
  private readonly rear: { mesh: AbstractMesh, radius: number, contact: WheelContact }[] = [];

  constructor(model: TransformNode) {
    const toModel = model.computeWorldMatrix(true).clone().invert();
    const rearZ = [Infinity, Infinity];
    model.getChildMeshes(false, node => node.name.startsWith("Wheel")).forEach(mesh => {
      const box = mesh.getBoundingInfo().boundingBox;
      const axisX = Vector3.TransformNormal(Vector3.Right(), mesh.computeWorldMatrix(true));
      const radius = box.extendSize.x * axisX.length();
      if (radius > 0) {
        mesh.rotationQuaternion ??= mesh.rotation.toQuaternion();
        this.wheels.push({mesh, rest: mesh.rotationQuaternion.clone(), radius});
        const inModel = Vector3.TransformCoordinates(Vector3.TransformCoordinates(box.center, mesh.getWorldMatrix()), toModel);
        const side = inModel.x < 0 ? 0 : 1;
        if (inModel.z < rearZ[side]) {
          rearZ[side] = inModel.z;
          const halfWidth = box.extendSize.y * Vector3.TransformNormal(Vector3.Up(), mesh.getWorldMatrix()).length();
          this.rear[side] = {mesh, radius, contact: {position: new Vector3(), halfWidth}};
        }
      }
    });
  }

  /** Where the rear wheels touch the ground; none if the model has no wheels on both sides. */
  rearContacts(): WheelContact[] {
    if (!this.rear[0] || !this.rear[1]) {
      return [];
    }
    return this.rear.map(({mesh, radius, contact}) => {
      Vector3.TransformCoordinatesToRef(mesh.getBoundingInfo().boundingBox.center, mesh.getWorldMatrix(), contact.position);
      contact.position.y -= radius;
      return contact;
    });
  }

  roll(distance: number): void {
    if (this.wheels.length === 0) {
      return;
    }
    this.angle = (this.angle + wheelStep(distance, this.wheels[0].radius)) % (2 * Math.PI);
    Quaternion.RotationAxisToRef(Vector3.UpReadOnly, this.angle, this.spin);
    // A unit destroyed in this frame can still be interpolated once after its model was disposed;
    // disposing sets rotationQuaternion to null, and the exception stopped the whole render loop.
    this.wheels.forEach(wheel => {
      if (wheel.mesh.rotationQuaternion && !wheel.mesh.isDisposed()) {
        wheel.rest.multiplyToRef(this.spin, wheel.mesh.rotationQuaternion);
      }
    });
  }
}
