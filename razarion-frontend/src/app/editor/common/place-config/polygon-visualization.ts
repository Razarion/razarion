import {SimpleMaterial} from "@babylonjs/materials/simple/simpleMaterial";
import {Constants} from "@babylonjs/core/Engines/constants";
import {PointerEventTypes, PointerInfo} from "@babylonjs/core/Events/pointerEvents";
import {PlaneDragGizmo} from "@babylonjs/core/Gizmos/planeDragGizmo";
import {Vector2, Vector3} from "@babylonjs/core/Maths/math.vector";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {MeshBuilder} from "@babylonjs/core/Meshes/meshBuilder";
import {PolygonMeshBuilder} from "@babylonjs/core/Meshes/polygonMesh";
import {Observer} from "@babylonjs/core/Misc/observable";
import {Node} from "@babylonjs/core/node";
import {UtilityLayerRenderer} from "@babylonjs/core/Rendering/utilityLayerRenderer";
import {Nullable} from "@babylonjs/core/types";
import { BabylonRenderServiceAccessImpl } from "../../../game/renderer/babylon-render-service-access-impl.service";
import { EventEmitter } from "@angular/core";
import { DecimalPosition, PlaceConfig } from "../../../generated/razarion-share";
import { PlaceConfigComponent } from "./place-config.component";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Geometry } from "src/app/common/geometry";
import { LocationVisualization } from "./location-visualization";
import earcut from 'earcut';

export class PolygonVisualization {
  static polygonMarkerMaterial: SimpleMaterial;
  polygonMarker?: Mesh;
  vertexAddMode: any = false;
  vertexDeleteMode: any = false;
  private mouseObservable: Nullable<Observer<PointerInfo>> = null;
  private draggableCorners: DraggableCorner[] = [];
  private pointerObservable: Nullable<Observer<PointerInfo>> = null;

  constructor(private placeConfigComponent: PlaceConfigComponent, private renderService: BabylonRenderServiceAccessImpl, private placeConfigChange: EventEmitter<PlaceConfig | null>) {
    if (!PolygonVisualization.polygonMarkerMaterial) {
      PolygonVisualization.polygonMarkerMaterial = new SimpleMaterial(`Location marker`, renderService.getScene());
      PolygonVisualization.polygonMarkerMaterial.diffuseColor.r = 1;
      PolygonVisualization.polygonMarkerMaterial.diffuseColor.g = 1;
      PolygonVisualization.polygonMarkerMaterial.diffuseColor.b = 0;
      PolygonVisualization.polygonMarkerMaterial.alpha = 0.66;
      PolygonVisualization.polygonMarkerMaterial.depthFunction = Constants.ALWAYS;
    }
    if (placeConfigComponent.visible && placeConfigComponent.placeConfig?.polygon2D?.corners && placeConfigComponent.placeConfig.polygon2D.corners.length > 2) {
      this.setupPolygonMesh();
    }
  }

  onVisibilityChange() {
    if (this.placeConfigComponent.visible && ((this.placeConfigComponent.placeConfig!.polygon2D?.corners?.length || 0) > 2) && !this.polygonMarker) {
      this.setupPolygonMesh();
    } else {
      this.dispose();
    }
  }

  editMode(active: boolean) {
    if (active) {
      this.mouseObservable = this.renderService.getScene().onPointerObservable.add((pointerInfo) => {
        if (pointerInfo.type === PointerEventTypes.POINTERDOWN) {
          let pickingInfo = this.renderService.setupMeshPickPoint();
          if (pickingInfo.hit) {
            if (this.placeConfigComponent.placeConfig?.polygon2D?.corners && this.placeConfigComponent.placeConfig.polygon2D.corners.length > 2) {
              if (this.vertexAddMode) {
                let polygon = PlaceConfigComponent.toVertex2Array(this.placeConfigComponent.placeConfig.polygon2D.corners);
                PolygonVisualization.addPointToPolygon(new Vector2(pickingInfo.pickedPoint!.x - this.placeConfigComponent.originX, pickingInfo.pickedPoint!.z - this.placeConfigComponent.originY), polygon);
                this.placeConfigComponent.placeConfig.polygon2D.corners = PlaceConfigComponent.toArray2Vertex(polygon);
                if (this.polygonMarker) {
                  this.polygonMarker.dispose();
                }
              }
            } else {
              const px = pickingInfo.pickedPoint!.x - this.placeConfigComponent.originX;
              const pz = pickingInfo.pickedPoint!.z - this.placeConfigComponent.originY;
              this.placeConfigComponent.placeConfig!.polygon2D = { corners: [], lines: [] };
              this.placeConfigComponent.placeConfig!.polygon2D!.corners = [
                {
                  x: px - PlaceConfigComponent.NEW_POLYGON_HALF_LENGTH,
                  y: pz - PlaceConfigComponent.NEW_POLYGON_HALF_LENGTH
                },
                {
                  x: px + PlaceConfigComponent.NEW_POLYGON_HALF_LENGTH,
                  y: pz - PlaceConfigComponent.NEW_POLYGON_HALF_LENGTH
                },
                {
                  x: px + PlaceConfigComponent.NEW_POLYGON_HALF_LENGTH,
                  y: pz + PlaceConfigComponent.NEW_POLYGON_HALF_LENGTH
                },
                {
                  x: px - PlaceConfigComponent.NEW_POLYGON_HALF_LENGTH,
                  y: pz + PlaceConfigComponent.NEW_POLYGON_HALF_LENGTH
                }
              ];
            }
            this.setupPolygonMesh();
            this.rebuildDraggableCorners();
            this.placeConfigChange.emit(this.placeConfigComponent.placeConfig)
          }
        }
      });
      this.pointerObservable = UtilityLayerRenderer.DefaultUtilityLayer.utilityLayerScene.onPointerObservable.add(pointerInfo => {
        if (pointerInfo.type === PointerEventTypes.POINTERDOWN) {
          if (this.vertexDeleteMode) {
            let pickingInfo = UtilityLayerRenderer.DefaultUtilityLayer.utilityLayerScene.pick(UtilityLayerRenderer.DefaultUtilityLayer.utilityLayerScene.pointerX, UtilityLayerRenderer.DefaultUtilityLayer.utilityLayerScene.pointerY);
            let draggableCorner = this.recursivelyFindDraggableCorner(pickingInfo.pickedMesh);
            if (draggableCorner) {
              this.placeConfigComponent.placeConfig!.polygon2D?.corners.splice(draggableCorner.index, 1);
              this.setupPolygonMesh();
              this.rebuildDraggableCorners();
              this.placeConfigChange.emit(this.placeConfigComponent.placeConfig)
            }

          }
        }
      });
      this.rebuildDraggableCorners();
    } else {
      this.vertexAddMode = false;
      this.vertexDeleteMode = false;
      if (this.mouseObservable) {
        this.renderService.getScene().onPointerObservable.remove(this.mouseObservable);
        this.mouseObservable = null;
      }
      if (this.pointerObservable) {
        UtilityLayerRenderer.DefaultUtilityLayer.utilityLayerScene.onPointerObservable.remove(this.pointerObservable)
        this.pointerObservable = null;
      }
      this.draggableCorners.forEach(draggableCorner => draggableCorner.dispose());
      this.draggableCorners = [];
    }
  }

  dispose() {
    if (this.mouseObservable) {
      this.renderService.getScene().onPointerObservable.remove(this.mouseObservable);
      this.mouseObservable = null;
    }
    if (this.pointerObservable) {
      UtilityLayerRenderer.DefaultUtilityLayer.utilityLayerScene.onPointerObservable.remove(this.pointerObservable)
      this.pointerObservable = null;
    }
    if (this.polygonMarker) {
      this.polygonMarker.dispose();
      this.polygonMarker = undefined;
    }
    this.draggableCorners.forEach(draggableCorner => draggableCorner.dispose());
    this.draggableCorners = [];
  }

  private setupPolygonMesh() {
    let polygon = PlaceConfigComponent.toVertex2Array(this.placeConfigComponent.placeConfig!.polygon2D!.corners)
      .map(v => new Vector2(v.x + this.placeConfigComponent.originX, v.y + this.placeConfigComponent.originY));
    // Must be called before dispose because it triggers an observable call due to matrix change
    let height = this.placeConfigComponent.heightOverride != null
      ? this.placeConfigComponent.heightOverride
      : LocationVisualization.getHeightFromTerrain(polygon[0].x, polygon[0].y, this.renderService);
    if (this.polygonMarker) {
      this.polygonMarker.dispose();
    }
    const polygonMeshBuilder = new PolygonMeshBuilder(`Polygon marker`, polygon, this.renderService.getScene(), earcut);
    this.polygonMarker = polygonMeshBuilder.build();
    this.polygonMarker.position.y = height;
    this.polygonMarker.material = PolygonVisualization.polygonMarkerMaterial;
  }

  public static addPointToPolygon(point: Vector2, polygon: Vector2[]) {
    let index = Geometry.projectPointToPolygon(point, polygon);
    if (!index && index !== 0) {
      throw new Error("Invalid Polygon");
    }
    polygon.splice(index, 0, point);
  }

  private rebuildDraggableCorners() {
    this.draggableCorners.forEach(draggableCorner => draggableCorner.dispose());
    this.draggableCorners = [];
    if ((this.placeConfigComponent.placeConfig!.polygon2D?.corners?.length || 0) < 3) {
      return;
    }
    for (let i = 0; i < this.placeConfigComponent.placeConfig!.polygon2D!.corners.length; i++) {
      this.draggableCorners.push(new DraggableCorner(this.renderService, this.placeConfigComponent!.placeConfig!.polygon2D!.corners!, i, () => {
        this.setupPolygonMesh();
      }, this.placeConfigComponent.heightOverride, this.placeConfigComponent.originX, this.placeConfigComponent.originY));
    }
  }

  private recursivelyFindDraggableCorner(pickedMesh: Nullable<Node>): DraggableCorner | undefined {
    if (!pickedMesh) {
      return undefined;
    }
    if (pickedMesh.metadata?.DRAGGABLE_CORNER) {
      return pickedMesh.metadata.DRAGGABLE_CORNER;
    }
    return this.recursivelyFindDraggableCorner(pickedMesh.parent);
  }
}

class DraggableCorner {
  static cornerDiscMaterial: SimpleMaterial;
  private readonly planeDragGizmo;
  public readonly box;

  constructor(renderService: BabylonRenderServiceAccessImpl, corners: DecimalPosition[], public readonly index: number, onChange: () => any, heightOverride: number | null = null, originX: number = 0, originY: number = 0) {
    if (!DraggableCorner.cornerDiscMaterial) {
      DraggableCorner.cornerDiscMaterial = new SimpleMaterial(`Location marker disc`, renderService.getScene());
      DraggableCorner.cornerDiscMaterial.diffuseColor.r = 1;
      DraggableCorner.cornerDiscMaterial.diffuseColor.g = 1;
      DraggableCorner.cornerDiscMaterial.diffuseColor.b = 0.5;
      DraggableCorner.cornerDiscMaterial.depthFunction = Constants.ALWAYS;
    }
    this.box = MeshBuilder.CreateBox("Polygon editor corner", { size: 0.1 });
    this.box.material = DraggableCorner.cornerDiscMaterial;
    this.box.position.x = originX + corners[index].x;
    this.box.position.y = heightOverride != null ? heightOverride : LocationVisualization.getHeightFromTerrain(originX + corners[0].x, originY + corners[0].y, renderService);
    this.box.position.z = originY + corners[index].y;

    this.planeDragGizmo = new PlaneDragGizmo(new Vector3(0, 1, 0), new Color3(1, 0, 0));
    this.planeDragGizmo.attachedMesh = this.box;
    if (!this.planeDragGizmo._rootMesh.metadata) {
      this.planeDragGizmo._rootMesh.metadata = {};
    }
    this.planeDragGizmo._rootMesh.metadata.DRAGGABLE_CORNER = this;


    this.box.onAfterWorldMatrixUpdateObservable.add(() => {
      corners[index].x = this.box.position.x - originX;
      corners[index].y = this.box.position.z - originY;
      onChange();
    });
  }

  dispose(): void {
    this.box.dispose();
    this.planeDragGizmo.dispose();
  }

}
