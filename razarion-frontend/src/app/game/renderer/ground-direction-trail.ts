import {Color3} from "@babylonjs/core/Maths/math.color";
import {DynamicTexture} from "@babylonjs/core/Materials/Textures/dynamicTexture";
import {StandardMaterial} from "@babylonjs/core/Materials/standardMaterial";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder";
import {Observer} from "@babylonjs/core/Misc/observable";
import {Nullable} from "@babylonjs/core/types";
import {Scene} from "@babylonjs/core/scene";

export interface GroundPoint {
  x: number;
  y: number;
}

export interface TrailLayout {
  /** The chevrons' centres on the ground, nearest the view centre first. */
  points: GroundPoint[];
  /** Unit vector toward the target. */
  direction: GroundPoint;
  /** Chevron size on the ground, in world units. */
  size: number;
  /** Just past the last chevron: where the "go there" chip goes. */
  end: GroundPoint;
}

/** The trail stays inside this share of the view field, measured from its centre. */
export const TRAIL_VIEW_SHARE = 0.72;
/** The trail starts this far out (share of the way to the view field's edge), leaving the middle free. */
export const TRAIL_START_SHARE = 0.22;
export const TRAIL_CHEVRONS = 5;

/**
 * Where the chevrons go: on the ground, from near the view centre toward the target, ending before
 * the edge of the view field (or at the target, should that be closer). Pure, for the spec.
 *
 * @param corners the view field on the ground, in order (convex quadrilateral)
 */
export function layoutTrail(center: GroundPoint, target: GroundPoint, corners: GroundPoint[]): TrailLayout | null {
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-6 || corners.length < 3) {
    return null;
  }
  const direction = {x: dx / distance, y: dy / distance};
  const exit = rayExit(center, direction, corners);
  if (exit === null || exit <= 0) {
    return null;
  }
  const reach = Math.min(exit * TRAIL_VIEW_SHARE, distance);
  const start = exit * TRAIL_START_SHARE;
  if (reach <= start) {
    return null;
  }
  const spacing = (reach - start) / (TRAIL_CHEVRONS - 1);
  const points: GroundPoint[] = [];
  for (let i = 0; i < TRAIL_CHEVRONS; i++) {
    const t = start + i * spacing;
    points.push({x: center.x + direction.x * t, y: center.y + direction.y * t});
  }
  // Big enough to read from the usual camera height, never so big that neighbours overlap.
  const size = Math.min(spacing * 0.8, exit * 0.16);
  const endT = reach + spacing * 0.9;
  return {
    points, direction, size,
    end: {x: center.x + direction.x * endT, y: center.y + direction.y * endT}
  };
}

/** How far along the ray it leaves the polygon; null when it starts outside. */
function rayExit(origin: GroundPoint, direction: GroundPoint, corners: GroundPoint[]): number | null {
  let best: number | null = null;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denominator = direction.x * ey - direction.y * ex;
    if (Math.abs(denominator) < 1e-9) {
      continue;
    }
    const ax = a.x - origin.x;
    const ay = a.y - origin.y;
    const t = (ax * ey - ay * ex) / denominator;
    const u = (ax * direction.y - ay * direction.x) / denominator;
    if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9 && (best === null || t < best)) {
      best = t;
    }
  }
  return best;
}

/**
 * Chevrons on the ground that lead toward a target out of view: ">  >  >  >  >", with a glow that
 * runs along them toward the target.
 *
 * Replaces the arrow that sat on a plane in front of the camera, in the middle of the picture. That
 * one covered the very units the player was steering, and said "that way" in a different language
 * from the world below it. A path drawn on the ground reads as "walk there" at a glance.
 *
 * Drawn in rendering group 1, like the command markers: over the terrain, the grass and a hill in
 * between, so a slope never swallows half the trail.
 */
export class GroundDirectionTrail {
  private static readonly TEXTURE_SIZE = 128;
  /** One glow runs the whole trail in this time. */
  private static readonly PERIOD_MS = 1300;
  private static readonly LIFT = 0.25;
  private static readonly MIN_VISIBILITY = 0.38;

  private readonly meshes: Mesh[] = [];
  private material: StandardMaterial | null = null;
  private texture: DynamicTexture | null = null;
  private observer: Nullable<Observer<Scene>> = null;
  private elapsed = 0;

  constructor(private readonly scene: Scene) {
  }

  /**
   * @param heightAt the ground height at a point; null where it is unknown
   */
  show(layout: TrailLayout, heightAt: (x: number, y: number) => number | null, fallbackHeight: number): void {
    this.ensureMeshes();
    // Babylon is left-handed: rotation.y = θ turns +x to (cos θ, -sin θ) on the ground.
    const rotation = Math.atan2(-layout.direction.y, layout.direction.x);
    layout.points.forEach((point, i) => {
      const mesh = this.meshes[i];
      if (!mesh) {
        return;
      }
      const height = heightAt(point.x, point.y) ?? fallbackHeight;
      mesh.position.set(point.x, height + GroundDirectionTrail.LIFT, point.y);
      mesh.rotation.y = rotation;
      mesh.scaling.setAll(layout.size);
      mesh.setEnabled(true);
    });
    for (let i = layout.points.length; i < this.meshes.length; i++) {
      this.meshes[i].setEnabled(false);
    }
  }

  isShown(): boolean {
    return this.meshes.length > 0;
  }

  dispose(): void {
    if (this.observer) {
      this.scene.onBeforeRenderObservable.remove(this.observer);
      this.observer = null;
    }
    this.meshes.forEach(mesh => mesh.dispose());
    this.meshes.length = 0;
    this.material?.dispose();
    this.material = null;
    this.texture?.dispose();
    this.texture = null;
    this.elapsed = 0;
  }

  private ensureMeshes(): void {
    if (this.meshes.length > 0) {
      return;
    }
    this.texture = GroundDirectionTrail.createTexture(this.scene);
    const material = new StandardMaterial("Direction trail", this.scene);
    material.diffuseTexture = this.texture;
    material.diffuseTexture.hasAlpha = true;
    material.useAlphaFromDiffuseTexture = true;
    material.emissiveColor = Color3.White();
    material.disableLighting = true;
    material.backFaceCulling = false;
    this.material = material;
    for (let i = 0; i < TRAIL_CHEVRONS; i++) {
      // A 1x1 ground plane, scaled per layout; the chevron in the texture points to +x.
      const mesh = MeshBuilder.CreateGround(`Direction trail ${i}`, {width: 1, height: 1}, this.scene);
      mesh.material = material;
      mesh.isPickable = false;
      mesh.renderingGroupId = 1;
      mesh.setEnabled(false);
      this.meshes.push(mesh);
    }
    this.observer = this.scene.onBeforeRenderObservable.add(() => this.animate());
  }

  /** A glow that runs out along the chevrons, toward the target, and starts over. */
  private animate(): void {
    this.elapsed += this.scene.getEngine().getDeltaTime();
    const phase = (this.elapsed % GroundDirectionTrail.PERIOD_MS) / GroundDirectionTrail.PERIOD_MS;
    // The head runs a little past both ends, so the trail rests dim for a moment between runs.
    const head = phase * (this.meshes.length + 2) - 1;
    this.meshes.forEach((mesh, i) => {
      const glow = Math.exp(-((i - head) * (i - head)) / 0.9);
      mesh.visibility = GroundDirectionTrail.MIN_VISIBILITY + (1 - GroundDirectionTrail.MIN_VISIBILITY) * glow;
    });
  }

  /** A fat chevron pointing right: warm white with a dark rim, so it reads on sand and on grass alike. */
  private static createTexture(scene: Scene): DynamicTexture {
    const size = GroundDirectionTrail.TEXTURE_SIZE;
    const texture = new DynamicTexture("Direction trail chevron", {width: size, height: size}, scene, true);
    texture.hasAlpha = true;
    const context = texture.getContext();
    context.clearRect(0, 0, size, size);
    const s = size / 128;
    context.beginPath();
    context.moveTo(30 * s, 18 * s);
    context.lineTo(68 * s, 18 * s);
    context.lineTo(108 * s, 64 * s);
    context.lineTo(68 * s, 110 * s);
    context.lineTo(30 * s, 110 * s);
    context.lineTo(70 * s, 64 * s);
    context.closePath();
    context.lineJoin = 'round';
    context.lineWidth = 9 * s;
    context.strokeStyle = 'rgba(20, 16, 8, 0.55)';
    context.stroke();
    context.fillStyle = '#fff6d8';
    context.fill();
    texture.update();
    return texture;
  }
}
