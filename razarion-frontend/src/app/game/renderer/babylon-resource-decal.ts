import {Ray} from "@babylonjs/core/Culling/ray.core";
import {Material} from "@babylonjs/core/Materials/material";
import {StandardMaterial} from "@babylonjs/core/Materials/standardMaterial";
import {DynamicTexture} from "@babylonjs/core/Materials/Textures/dynamicTexture";
import {Texture} from "@babylonjs/core/Materials/Textures/texture";
import {Color3} from "@babylonjs/core/Maths/math.color";
import {Vector3} from "@babylonjs/core/Maths/math.vector";
import {AbstractMesh} from "@babylonjs/core/Meshes/abstractMesh";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder";
import {Scene} from "@babylonjs/core/scene";
import {BabylonRenderServiceAccessImpl, RazarionMetadataType} from "./babylon-render-service-access-impl.service";

export class BabylonResourceDecal {
  private decalMesh: Mesh | null = null;
  private decalMaterial: StandardMaterial | null = null;
  private groundHeight: number | null = null;

  /** @param depleted the field is harvested empty: dry and grey, nothing blue left */
  constructor(private scene: Scene, private radius: number, private rendererService: BabylonRenderServiceAccessImpl, private depleted = false) {
  }

  /** Height of the ground below, null when there was none at the last updatePosition. */
  getGroundHeight(): number | null {
    return this.groundHeight;
  }

  setVisibility(visibility: number): void {
    if (this.decalMesh) {
      this.decalMesh.visibility = visibility;
    }
  }

  updatePosition(x: number, y: number, z: number): void {
    this.dispose();

    const ray = new Ray(new Vector3(x, 100, z), new Vector3(0, -1, 0), 200);
    const pick = this.scene.pickWithRay(ray, (mesh: AbstractMesh) => {
      const meta = BabylonRenderServiceAccessImpl.getRazarionMetadata(mesh);
      if (!meta) return false;
      return meta.type === RazarionMetadataType.GROUND || meta.type === RazarionMetadataType.BOT_GROUND;
    });

    this.groundHeight = pick?.pickedPoint?.y ?? null;

    const decalSize = this.radius * 2.5;

    if (pick?.pickedMesh && pick.pickedPoint) {
      const meta = BabylonRenderServiceAccessImpl.getRazarionMetadata(pick.pickedMesh);
      const isBotGround = meta?.type === RazarionMetadataType.BOT_GROUND;

      if (!isBotGround) {
        try {
          const normal = pick.getNormal(true) ?? new Vector3(0, 1, 0);
          const decal = MeshBuilder.CreateDecal("resourceDecal", pick.pickedMesh as Mesh, {
            position: pick.pickedPoint.clone(),
            normal: normal,
            size: new Vector3(decalSize, decalSize, decalSize),
          });
          if (decal && decal.getTotalVertices() > 0) {
            this.decalMesh = decal;
          } else {
            decal?.dispose();
          }
        } catch (_) {
          // Decal creation failed — fall through to disc fallback
        }
      }
    }

    // Fallback: flat disc on ground
    if (!this.decalMesh) {
      this.decalMesh = MeshBuilder.CreateDisc("resourceDecalDisc", {
        radius: decalSize / 2,
        tessellation: 32
      }, this.scene);
      this.decalMesh.position = new Vector3(x, (pick?.pickedPoint?.y ?? y) + 0.05, z);
      this.decalMesh.rotation.x = Math.PI / 2;
    }

    this.decalMesh.isPickable = false;
    this.rendererService.directionalLight.includedOnlyMeshes.push(this.decalMesh);
    this.decalMaterial = new StandardMaterial("resourceDecalMat", this.scene);

    const diffuseTex = this.depleted
      ? BabylonResourceDecal.createDepletedTexture(this.scene)
      : new Texture("renderer/textures/resource-decal-diffuse.webp", this.scene);
    diffuseTex.hasAlpha = true;
    this.decalMaterial.diffuseTexture = diffuseTex;
    this.decalMaterial.emissiveTexture = diffuseTex;
    const bumpTex = new Texture("renderer/textures/resource-decal-normal.webp", this.scene);
    bumpTex.level = 2.0;
    this.decalMaterial.bumpTexture = bumpTex;
    this.decalMaterial.useAlphaFromDiffuseTexture = true;
    this.decalMaterial.transparencyMode = Material.MATERIAL_ALPHABLEND;
    this.decalMaterial.backFaceCulling = false;
    this.decalMaterial.specularColor = new Color3(0.08, 0.08, 0.08);
    this.decalMaterial.specularPower = 64;
    this.decalMaterial.zOffset = -2;

    this.decalMesh.material = this.decalMaterial;
  }

  /** Dry earth with a dark hollow and cracks, where the full field glows blue. */
  private static createDepletedTexture(scene: Scene): DynamicTexture {
    const size = 256;
    const half = size / 2;
    const texture = new DynamicTexture("resourceDecalDepletedTex", size, scene, true);
    const ctx = texture.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, size, size);
    const rim = (angle: number) => half * (0.88 + 0.05 * Math.sin(angle * 5) + 0.04 * Math.sin(angle * 11 + 1));
    ctx.beginPath();
    for (let i = 0; i <= 72; i++) {
      const angle = i / 72 * Math.PI * 2;
      ctx.lineTo(half + Math.cos(angle) * rim(angle), half + Math.sin(angle) * rim(angle));
    }
    ctx.closePath();
    const earth = ctx.createRadialGradient(half, half, 0, half, half, half * 0.95);
    earth.addColorStop(0, "rgb(38, 35, 33)");
    earth.addColorStop(0.45, "rgb(58, 53, 49)");
    earth.addColorStop(0.7, "rgb(104, 95, 86)");
    earth.addColorStop(1, "rgb(84, 74, 64)");
    ctx.fillStyle = earth;
    ctx.fill();
    ctx.strokeStyle = "rgba(24, 21, 19, 0.8)";
    for (let i = 0; i < 11; i++) {
      let angle = i / 11 * Math.PI * 2;
      ctx.lineWidth = 2 + i % 3;
      ctx.beginPath();
      ctx.moveTo(half + Math.cos(angle) * half * 0.15, half + Math.sin(angle) * half * 0.15);
      for (let step = 1; step <= 4; step++) {
        angle += 0.16 * Math.sin(i * 7 + step * 5);
        const distance = half * (0.15 + step * (0.13 + (i % 4) * 0.015));
        ctx.lineTo(half + Math.cos(angle) * distance, half + Math.sin(angle) * distance);
      }
      ctx.stroke();
    }
    texture.update();
    return texture;
  }

  dispose(): void {
    if (this.decalMesh) {
      const index = this.rendererService.directionalLight.includedOnlyMeshes.indexOf(this.decalMesh);
      if (index !== -1) {
        this.rendererService.directionalLight.includedOnlyMeshes.splice(index, 1);
      }
      this.decalMesh.dispose();
      this.decalMesh = null;
    }
    if (this.decalMaterial) {
      this.decalMaterial.dispose();
      this.decalMaterial = null;
    }
  }
}
