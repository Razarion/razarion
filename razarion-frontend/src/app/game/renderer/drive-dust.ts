import {Color4} from "@babylonjs/core/Maths/math.color";
import {Vector3} from "@babylonjs/core/Maths/math.vector";
import {DynamicTexture} from "@babylonjs/core/Materials/Textures/dynamicTexture";
import {ParticleSystem} from "@babylonjs/core/Particles/particleSystem";
import {Scene} from "@babylonjs/core/scene";

const CAPACITY = 400;
const TEXTURE_SIZE = 64;

/**
 * The dust behind driving land units: one particle system for all of them, so it is one draw call
 * however many drive, and none while nobody does. The units hand in their puffs, see BabylonBaseItemImpl.showDriving().
 *
 * It is created with the first land unit, long before that one drives off, so the shader is ready by then.
 */
export class DriveDust {
  private static current: DriveDust | null = null;
  private readonly particleSystem: ParticleSystem;
  /** x, y, z of the puffs the next frame emits */
  private readonly pending: number[] = [];

  static get(scene: Scene): DriveDust {
    if (DriveDust.current?.scene !== scene) {
      DriveDust.current = new DriveDust(scene);
    }
    return DriveDust.current!;
  }

  private constructor(private readonly scene: Scene) {
    const ps = new ParticleSystem("driveDust", CAPACITY, scene);
    ps.particleTexture = DriveDust.createTexture(scene);
    ps.emitter = Vector3.Zero();
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.updateSpeed = 1 / 60; // life times in seconds
    ps.manualEmitCount = 0;
    ps.startPositionFunction = (_worldMatrix, position) => {
      const z = this.pending.pop() ?? 0, y = this.pending.pop() ?? 0, x = this.pending.pop() ?? 0;
      position.set(x, y, z);
    };
    ps.direction1 = new Vector3(-0.35, 0.3, -0.35);
    ps.direction2 = new Vector3(0.35, 0.8, 0.35);
    ps.minEmitPower = 0.6;
    ps.maxEmitPower = 1;
    ps.minLifeTime = 0.8;
    ps.maxLifeTime = 1.3;
    ps.minInitialRotation = 0;
    ps.maxInitialRotation = 2 * Math.PI;
    ps.addSizeGradient(0, 0.45, 0.65);
    ps.addSizeGradient(1, 1.4, 2);
    ps.addColorGradient(0, new Color4(0.74, 0.69, 0.6, 0));
    ps.addColorGradient(0.12, new Color4(0.74, 0.69, 0.6, 0.6));
    ps.addColorGradient(1, new Color4(0.78, 0.75, 0.7, 0));
    ps.start();
    this.particleSystem = ps;
  }

  puff(x: number, y: number, z: number): void {
    // Without a frame in between (hidden tab) nothing takes them out again
    if (this.pending.length < CAPACITY * 3) {
      this.pending.push(x, y, z);
      this.particleSystem.manualEmitCount = this.pending.length / 3;
    }
  }

  /** Called before the puffs of a frame: what found no room in the last one is gone, not late. */
  beginFrame(): void {
    this.pending.length = 0;
    this.particleSystem.manualEmitCount = 0;
  }

  /** With many units driving each leaves fewer puffs, instead of some leaving none. */
  isCrowded(): boolean {
    return this.particleSystem.particles.length > CAPACITY / 2;
  }

  static beginFrame(): void {
    DriveDust.current?.beginFrame();
  }

  private static createTexture(scene: Scene): DynamicTexture {
    const texture = new DynamicTexture("driveDust", TEXTURE_SIZE, scene, false);
    texture.hasAlpha = true;
    const context = texture.getContext() as unknown as CanvasRenderingContext2D;
    const blob = (x: number, y: number, radius: number, alpha: number) => {
      const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    };
    blob(32, 32, 30, 0.7);
    blob(22, 26, 18, 0.5);
    blob(41, 28, 16, 0.45);
    blob(33, 42, 18, 0.45);
    texture.update();
    return texture;
  }
}
