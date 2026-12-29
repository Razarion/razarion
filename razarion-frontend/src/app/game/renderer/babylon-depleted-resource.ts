import {StandardMaterial} from "@babylonjs/core/Materials/standardMaterial";
import {Color3} from "@babylonjs/core/Maths/math.color";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder";
import {Scene} from "@babylonjs/core/scene";
import {BabylonRenderServiceAccessImpl} from "./babylon-render-service-access-impl.service";
import {BabylonResourceDecal} from "./babylon-resource-decal";
import {DepletedResourceView} from "./depleted-resources";

const STUMPS = 7;

/**
 * A Razarion field harvested empty: the dry crater with a few dull stumps of crystal, see DepletedResources.
 * No mesh of it is pickable, so a click means the ground below.
 */
export class BabylonDepletedResource implements DepletedResourceView {
  private static stumpMaterial: StandardMaterial | null = null;
  private stumps: Mesh | null = null;

  private constructor(private decal: BabylonResourceDecal, private rendererService: BabylonRenderServiceAccessImpl) {
  }

  /** x and y in game coordinates. Null while the ground there is not loaded. */
  static create(scene: Scene, x: number, y: number, radius: number, rendererService: BabylonRenderServiceAccessImpl): BabylonDepletedResource | null {
    const decal = new BabylonResourceDecal(scene, radius, rendererService, true);
    decal.updatePosition(x, 0, y);
    const height = decal.getGroundHeight();
    if (height === null) {
      decal.dispose();
      return null;
    }
    const depleted = new BabylonDepletedResource(decal, rendererService);
    depleted.stumps = depleted.createStumps(scene, x, height, y, radius);
    return depleted;
  }

  setVisibility(visibility: number): void {
    this.decal.setVisibility(visibility);
    if (this.stumps) {
      this.stumps.visibility = visibility;
    }
  }

  dispose(): void {
    this.decal.dispose();
    if (this.stumps) {
      const lit = this.rendererService.directionalLight.includedOnlyMeshes;
      const index = lit.indexOf(this.stumps);
      if (index !== -1) {
        lit.splice(index, 1);
      }
      this.stumps.dispose();
      this.stumps = null;
    }
  }

  /** One mesh for all of them. */
  private createStumps(scene: Scene, x: number, height: number, z: number, radius: number): Mesh | null {
    const pieces: Mesh[] = [];
    for (let i = 0; i < STUMPS; i++) {
      // Different from spot to spot, the same when the player comes back to it
      const random = (n: number) => {
        const s = Math.sin(x * 12.9898 + z * 78.233 + i * 37.719 + n * 4.581) * 43758.5453;
        return s - Math.floor(s);
      };
      const tall = radius * (0.18 + random(1) * 0.3);
      const wide = radius * (0.2 + random(2) * 0.16);
      const piece = MeshBuilder.CreateCylinder("depletedResourceStump", {
        height: tall, diameterBottom: wide, diameterTop: wide * (0.35 + random(3) * 0.4), tessellation: 5
      }, scene);
      const angle = (i + random(4) * 0.7) / STUMPS * Math.PI * 2;
      const distance = radius * (0.2 + random(5) * 0.55);
      piece.position.set(Math.cos(angle) * distance, tall * 0.35, Math.sin(angle) * distance);
      piece.rotation.set((random(6) - 0.5) * 0.9, random(7) * Math.PI, (random(8) - 0.5) * 0.9);
      pieces.push(piece);
    }
    const stumps = Mesh.MergeMeshes(pieces, true);
    if (!stumps) {
      return null;
    }
    stumps.convertToFlatShadedMesh();
    stumps.name = "depletedResourceStumps";
    stumps.position.set(x, height, z);
    stumps.isPickable = false;
    stumps.material = BabylonDepletedResource.getStumpMaterial(scene);
    this.rendererService.directionalLight.includedOnlyMeshes.push(stumps);
    return stumps;
  }

  private static getStumpMaterial(scene: Scene): StandardMaterial {
    if (BabylonDepletedResource.stumpMaterial?.getScene() !== scene) {
      const material = new StandardMaterial("depletedResourceStumpMat", scene);
      material.diffuseColor = new Color3(0.42, 0.43, 0.45);
      material.emissiveColor = new Color3(0.08, 0.08, 0.09);
      material.specularColor = new Color3(0.05, 0.05, 0.05);
      BabylonDepletedResource.stumpMaterial = material;
    }
    return BabylonDepletedResource.stumpMaterial!;
  }
}
