import {Constants} from "@babylonjs/core/Engines/constants";
import {StandardMaterial} from "@babylonjs/core/Materials/standardMaterial";
import {FresnelParameters} from "@babylonjs/core/Materials/fresnelParameters";
import {DynamicTexture} from "@babylonjs/core/Materials/Textures/dynamicTexture";
import {Texture} from "@babylonjs/core/Materials/Textures/texture";
import {Color3} from "@babylonjs/core/Maths/math.color";
import {Vector3} from "@babylonjs/core/Maths/math.vector";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder";
import {Nullable} from "@babylonjs/core/types";
import {Observer} from "@babylonjs/core/Misc/observable";
import {Scene} from "@babylonjs/core/scene";

/**
 * A unit warping in: a beam of light shoots down from the sky and strikes the spot - a bright core
 * with bands of light running down it inside a turning, streaked sleeve - two rings run out over
 * the ground from the strike, and when the beam has narrowed and gone a small flash marks the unit
 * standing there.
 * <p>
 * It replaces the node particle set "Spawn" (2026-12-23). That one rebuilt four particle systems
 * with up to 3400 particles and two base64 textures (one 512x512) on every spawn; its column fell at
 * 20 m/s, so every frame a phone missed showed as a jump, and a phone at 90 Hz misses about every
 * seventh frame even without it (78 fps measured, 70 with the effect). This is five meshes on four
 * small materials made once, animated on the clock, so a missed frame changes where it is in the
 * timeline but never makes it jump or slow down.
 */
export class BabylonSpawnEffect {
  private static readonly COLUMN_HEIGHT = 26;
  private static readonly SLEEVE_RADIUS = 2.8;
  private static readonly CORE_RADIUS = 1.0;
  /** The beam shoots down from the sky in this time and strikes the ground. */
  private static readonly DESCEND_MS = 120;
  /** After the strike the sleeve widens to its full radius in this time. */
  private static readonly WIDEN_MS = 200;
  /**
   * The beam holds until the unit is there - the client draws a unit only once its spawn is over
   * (BaseItemUiService skips spawning items), 2.5 s for builder and Viper at first, 0.7 s since 2026-12-24, plus the way of the tick.
   * A beam on a clock of its own was gone 0.8 s before the unit came (phone test 2026-12-24). It
   * holds at least MIN_HOLD_MS, so a unit already drawn does not cut it short, and at most
   * MAX_HOLD_MS, for a unit that never comes (out of view, removed).
   */
  private static readonly MIN_HOLD_MS = 500;
  private static readonly MAX_HOLD_MS = 4000;
  /** After the unit came the beam narrows to a thread and goes out in this time. */
  private static readonly COLLAPSE_MS = 250;
  private static readonly END_AFTER_ARRIVAL_MS = 300;
  /** Turns per second of the streaked sleeve. */
  private static readonly SLEEVE_SPIN = 0.35;
  /** Bands running down the core, in texture repeats per second. */
  private static readonly CORE_FLOW = 2.2;
  private static readonly RING_DELAYS_MS = [0, 250];
  private static readonly RING_MS = 800;
  private static readonly RING_RADIUS = 9;
  private static readonly STRIKE_FLASH_MS = 380;
  private static readonly STRIKE_FLASH_SIZE = 9;
  private static readonly ARRIVAL_FLASH_MS = 300;
  private static readonly ARRIVAL_FLASH_SIZE = 6;
  private static readonly COLOR = new Color3(1, 0.82, 0.45);

  private static sleeveMaterial: StandardMaterial | null = null;
  private static coreMaterial: StandardMaterial | null = null;
  private static ringMaterial: StandardMaterial | null = null;
  private static flashMaterial: StandardMaterial | null = null;

  private readonly sleeve: Mesh;
  private readonly core: Mesh;
  private readonly rings: Mesh[];
  private readonly flash: Mesh;
  private readonly start = performance.now();
  private observer: Nullable<Observer<Scene>> = null;
  /** Elapsed millis when the unit came, null before. */
  private arrivedAt: number | null = null;

  /** Builds the materials and compiles their shaders out of sight, so the first deploy does not wait for them. */
  static preWarm(scene: Scene): void {
    BabylonSpawnEffect.play(scene, new Vector3(0, -1000, 0), () => true, 0);
  }

  /**
   * @param arrived whether the unit is drawn now; asked every frame until it says yes
   * @param delayMs the beam comes down this long after the spawn started. 0 for a spawn: a delay
   *                left the player with nothing to see after his click (phone test 2026-12-24)
   */
  static play(scene: Scene, ground: Vector3, arrived: () => boolean, delayMs: number): BabylonSpawnEffect {
    return new BabylonSpawnEffect(scene, ground, arrived, delayMs, false);
  }

  /**
   * The same beam the other way round: it strikes the unit, holds while the unit is drawn up in it
   * and narrows once it is gone. The light runs up instead of down.
   */
  static playPickUp(scene: Scene, ground: Vector3, gone: () => boolean): BabylonSpawnEffect {
    return new BabylonSpawnEffect(scene, ground, gone, 0, true);
  }

  private constructor(private readonly scene: Scene, private readonly ground: Vector3,
                      private readonly arrived: () => boolean, private readonly delayMs: number,
                      private readonly upward: boolean) {
    this.sleeve = BabylonSpawnEffect.createColumn("Spawn sleeve", scene, BabylonSpawnEffect.getSleeveMaterial(scene), 16);
    // Every spawn starts the sleeve at another angle, so two spawns side by side do not turn in step
    this.sleeve.rotation.y = Math.random() * Math.PI * 2;
    this.core = BabylonSpawnEffect.createColumn("Spawn core", scene, BabylonSpawnEffect.getCoreMaterial(scene), 12);

    const ringMaterial = BabylonSpawnEffect.getRingMaterial(scene);
    this.rings = BabylonSpawnEffect.RING_DELAYS_MS.map((_, i) => {
      const ring = MeshBuilder.CreateDisc(`Spawn ring ${i}`, {radius: 1, tessellation: 40}, scene);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(ground.x, ground.y + 0.25, ground.z);
      BabylonSpawnEffect.prepare(ring, ringMaterial);
      return ring;
    });

    this.flash = MeshBuilder.CreatePlane("Spawn flash", {size: 1}, scene);
    this.flash.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.flash.position.set(ground.x, ground.y + 1.5, ground.z);
    BabylonSpawnEffect.prepare(this.flash, BabylonSpawnEffect.getFlashMaterial(scene));

    this.update(0);
    this.observer = scene.onBeforeRenderObservable.add(() => {
      const E = BabylonSpawnEffect;
      const elapsed = performance.now() - this.start - this.delayMs;
      if (elapsed < 0) {
        return;
      }
      if (this.arrivedAt === null && elapsed >= E.MIN_HOLD_MS && (elapsed >= E.MAX_HOLD_MS || this.arrived())) {
        this.arrivedAt = elapsed;
      }
      if (this.arrivedAt !== null && elapsed >= this.arrivedAt + E.END_AFTER_ARRIVAL_MS) {
        this.dispose();
      } else {
        this.update(elapsed);
      }
    });
  }

  private update(elapsed: number): void {
    const E = BabylonSpawnEffect;
    // Beam: the top stays in the sky, the foot shoots down and strikes the ground
    const reach = E.easeIn(E.clamp01(elapsed / E.DESCEND_MS));
    const sinceStrike = elapsed - E.DESCEND_MS;
    const widen = E.easeOut(E.clamp01(sinceStrike / E.WIDEN_MS));
    const sinceArrival = this.arrivedAt === null ? -1 : elapsed - this.arrivedAt;
    const collapse = E.easeIn(E.clamp01(sinceArrival / E.COLLAPSE_MS));
    const flicker = 0.85 + 0.15 * Math.sin(elapsed * 0.05) * Math.sin(elapsed * 0.017);
    this.setColumn(this.sleeve, reach, E.SLEEVE_RADIUS * (0.35 + 0.65 * widen) * (1 - collapse),
      (1 - collapse) * flicker);
    this.setColumn(this.core, reach, E.CORE_RADIUS * (1 - collapse), 1 - collapse * collapse);
    this.sleeve.rotation.y += E.SLEEVE_SPIN * 2 * Math.PI * this.scene.getEngine().getDeltaTime() / 1000;
    // One offset for the shared material: every beam on screen flows the same way at the same speed
    (E.coreMaterial!.emissiveTexture as Texture).vOffset = (this.upward ? -1 : 1) * (elapsed / 1000 * E.CORE_FLOW) % 1;

    // Rings: run out over the ground from the strike and fade as they go
    this.rings.forEach((ring, i) => {
      const t = E.clamp01((sinceStrike - E.RING_DELAYS_MS[i]) / E.RING_MS);
      const radius = 0.5 + E.RING_RADIUS * E.easeOut(t);
      ring.scaling.set(radius, radius, 1);
      ring.visibility = t <= 0 || t >= 1 ? 0 : (1 - t) * (1 - t);
    });

    // Flash: one where the beam strikes, a smaller one as the unit appears in it
    const strike = E.pulse(sinceStrike, E.STRIKE_FLASH_MS);
    const arrival = E.pulse(sinceArrival, E.ARRIVAL_FLASH_MS);
    const size = Math.max(strike * E.STRIKE_FLASH_SIZE, arrival * E.ARRIVAL_FLASH_SIZE);
    this.flash.scaling.set(Math.max(0.001, size), Math.max(0.001, size), 1);
    this.flash.visibility = Math.max(strike > 0 ? 1 - E.clamp01(sinceStrike / E.STRIKE_FLASH_MS) : 0,
      arrival > 0 ? 0.8 * (1 - E.clamp01(sinceArrival / E.ARRIVAL_FLASH_MS)) : 0);
  }

  private dispose(): void {
    if (this.observer) {
      this.scene.onBeforeRenderObservable.remove(this.observer);
      this.observer = null;
    }
    // The materials are shared by every spawn and stay
    [this.sleeve, this.core, ...this.rings, this.flash].forEach(mesh => mesh.dispose(false, false));
  }

  private static createColumn(name: string, scene: Scene, material: StandardMaterial, tessellation: number): Mesh {
    const column = MeshBuilder.CreateCylinder(name, {
      height: BabylonSpawnEffect.COLUMN_HEIGHT, diameter: 2, tessellation, cap: Mesh.NO_CAP
    }, scene);
    BabylonSpawnEffect.prepare(column, material);
    return column;
  }

  /** reach 0..1: how far the foot has come down from the top; the top stays at COLUMN_HEIGHT. */
  private setColumn(column: Mesh, reach: number, radius: number, visibility: number): void {
    const height = BabylonSpawnEffect.COLUMN_HEIGHT;
    const length = Math.max(0.001, reach);
    column.scaling.set(Math.max(0.001, radius), length, Math.max(0.001, radius));
    column.position.set(this.ground.x, this.ground.y + height - height * length / 2, this.ground.z);
    column.visibility = visibility;
  }

  /** 0 before and after, swelling from 0.3 to 1 over its time. */
  private static pulse(since: number, ms: number): number {
    if (since < 0 || since >= ms) {
      return 0;
    }
    return 0.3 + 0.7 * BabylonSpawnEffect.easeOut(since / ms);
  }

  private static prepare(mesh: Mesh, material: StandardMaterial): void {
    mesh.material = material;
    mesh.isPickable = false;
    mesh.doNotSyncBoundingInfo = true;
    mesh.receiveShadows = false;
    // The ring grows past its bounding box; nothing here is worth culling
    mesh.alwaysSelectAsActiveMesh = true;
  }

  private static createMaterial(name: string, scene: Scene, texture: Texture): StandardMaterial {
    const material = new StandardMaterial(name, scene);
    material.disableLighting = true;
    material.emissiveColor = BabylonSpawnEffect.COLOR;
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.opacityTexture = texture;
    material.alphaMode = Constants.ALPHA_ADD;
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    material.fogEnabled = false;
    return material;
  }

  /** Bright at the foot, gone at the top. Painted without flipping, the top of the canvas is the foot. */
  private static paintFootGradient(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.15, "rgba(255,255,255,0.8)");
    gradient.addColorStop(0.6, "rgba(255,255,255,0.25)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }

  /** Uneven streaks of light up the sleeve; turning, they make the beam shimmer. */
  private static getSleeveMaterial(scene: Scene): StandardMaterial {
    if (!BabylonSpawnEffect.sleeveMaterial) {
      const texture = BabylonSpawnEffect.paint("Spawn sleeve texture", scene, 64, 64, (ctx, w, h) => {
        BabylonSpawnEffect.paintFootGradient(ctx, w, h);
        // Keep the gradient where the streaks are, take it away between them
        ctx.globalCompositeOperation = "destination-in";
        let seed = 7;
        const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        for (let x = 0; x < w; x++) {
          const streak = Math.pow(0.5 + 0.5 * Math.sin(x / w * Math.PI * 2 * 5 + random() * 1.5), 4);
          ctx.fillStyle = `rgba(255,255,255,${(0.05 + 0.95 * streak).toFixed(3)})`;
          ctx.fillRect(x, 0, 1, h);
        }
        ctx.globalCompositeOperation = "source-over";
      });
      texture.wrapU = Texture.WRAP_ADDRESSMODE;
      BabylonSpawnEffect.sleeveMaterial = BabylonSpawnEffect.createMaterial("Spawn sleeve", scene, texture);
      BabylonSpawnEffect.softenEdges(BabylonSpawnEffect.sleeveMaterial, 1.5);
    }
    return BabylonSpawnEffect.sleeveMaterial;
  }

  /**
   * Lets the light die away towards the silhouette, where the eye looks along the surface: a
   * cylinder shell otherwise ends in a hard line on both sides (phone test 2026-12-24, "zu klare
   * Kanten"). With additive blending dark is transparent, so darkening the emissive at the rim
   * blurs it. Faces turned away count the same (abs in computeFresnelTerm).
   */
  private static softenEdges(material: StandardMaterial, power: number): void {
    const fresnel = new FresnelParameters();
    fresnel.leftColor = Color3.Black();
    fresnel.rightColor = Color3.White();
    fresnel.bias = 0;
    fresnel.power = power;
    material.emissiveFresnelParameters = fresnel;
  }

  /** A bright thread with bands of light running down it. */
  private static getCoreMaterial(scene: Scene): StandardMaterial {
    if (!BabylonSpawnEffect.coreMaterial) {
      const opacity = BabylonSpawnEffect.paint("Spawn core texture", scene, 4, 64, (ctx, w, h) =>
        BabylonSpawnEffect.paintFootGradient(ctx, w, h));
      const material = BabylonSpawnEffect.createMaterial("Spawn core", scene, opacity);
      const bands = BabylonSpawnEffect.paint("Spawn core bands", scene, 4, 64, (ctx, w, h) => {
        for (let y = 0; y < h; y++) {
          const band = Math.pow(0.5 + 0.5 * Math.sin(y / h * Math.PI * 2 * 4), 2);
          const c = Math.round(255 * band);
          ctx.fillStyle = `rgb(${c},${Math.round(c * 0.9)},${Math.round(c * 0.7)})`;
          ctx.fillRect(0, y, w, 1);
        }
      });
      bands.wrapV = Texture.WRAP_ADDRESSMODE;
      bands.vScale = 2;
      material.emissiveTexture = bands;
      // The bands add to this: dim between them, white-hot on them
      material.emissiveColor = BabylonSpawnEffect.COLOR.scale(0.9);
      BabylonSpawnEffect.softenEdges(material, 1.2);
      BabylonSpawnEffect.coreMaterial = material;
    }
    return BabylonSpawnEffect.coreMaterial;
  }

  private static getRingMaterial(scene: Scene): StandardMaterial {
    if (!BabylonSpawnEffect.ringMaterial) {
      const texture = BabylonSpawnEffect.paint("Spawn ring texture", scene, 128, 128, (ctx, w) => {
        const r = w / 2;
        const gradient = ctx.createRadialGradient(r, r, 0, r, r, r);
        gradient.addColorStop(0, "rgba(255,255,255,0)");
        gradient.addColorStop(0.72, "rgba(255,255,255,0.05)");
        gradient.addColorStop(0.9, "rgba(255,255,255,1)");
        gradient.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, w);
      });
      BabylonSpawnEffect.ringMaterial = BabylonSpawnEffect.createMaterial("Spawn ring", scene, texture);
    }
    return BabylonSpawnEffect.ringMaterial;
  }

  private static getFlashMaterial(scene: Scene): StandardMaterial {
    if (!BabylonSpawnEffect.flashMaterial) {
      const texture = BabylonSpawnEffect.paint("Spawn flash texture", scene, 64, 64, (ctx, w) => {
        const r = w / 2;
        const gradient = ctx.createRadialGradient(r, r, 0, r, r, r);
        gradient.addColorStop(0, "rgba(255,255,255,1)");
        gradient.addColorStop(0.25, "rgba(255,255,255,0.6)");
        gradient.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, w);
      });
      BabylonSpawnEffect.flashMaterial = BabylonSpawnEffect.createMaterial("Spawn flash", scene, texture);
    }
    return BabylonSpawnEffect.flashMaterial;
  }

  private static paint(name: string, scene: Scene, width: number, height: number,
                       draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void): DynamicTexture {
    const texture = new DynamicTexture(name, {width, height}, scene, false);
    const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, width, height);
    draw(ctx, width, height);
    texture.hasAlpha = true;
    texture.getAlphaFromRGB = false;
    texture.wrapU = Texture.CLAMP_ADDRESSMODE;
    texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    texture.update(false);
    return texture;
  }

  private static clamp01(value: number): number {
    return Math.max(0, Math.min(1, value));
  }

  private static easeOut(t: number): number {
    return 1 - (1 - t) * (1 - t);
  }

  private static easeIn(t: number): number {
    return t * t;
  }
}
