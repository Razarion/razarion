import {Vector3} from "@babylonjs/core/Maths/math.vector";
import {AbstractObjectBrush, BrushObject, ObjectBrushContext} from "./abstract-object-brush";

/**
 * Removes terrain objects under the brush. Paint over an area to delete every object whose root sits
 * within the radius.
 */
export class DeleteObjectBrush<O extends BrushObject> extends AbstractObjectBrush<O> {
  constructor(ctx: ObjectBrushContext<O>) {
    super(ctx);
  }

  apply(center: Vector3): void {
    for (const node of this.ctx.objectsNear(center.x, center.z, this.radius)) {
      this.ctx.deleteObjectNode(node);
    }
  }
}
