import {AfterViewInit, Component, ElementRef, OnDestroy, ViewChild} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {Button} from 'primeng/button';
import {CheckboxModule} from 'primeng/checkbox';
import {InputNumberModule} from 'primeng/inputnumber';
import {EditorPanel} from '../editor-model';
import {EditorService, ServerCommand} from '../editor-service';
import {MessageService} from 'primeng/api';
import {ServerGameEngineConfig} from '../../generated/razarion-share';
import {GwtAngularService} from 'src/app/gwtangular/GwtAngularService';
import {BabylonRenderServiceAccessImpl} from '../../game/renderer/babylon-render-service-access-impl.service';
import {getMiniMapPlanetUrl} from '../../common';
import {
  collectRegionFeatures,
  featureBounds,
  featureContains,
  insertCornerOnNearestEdge,
  nearestCorner,
  Point,
  REGION_LAYERS,
  RegionFeature,
  RegionLayer,
  selfIntersections,
  startRegionForLevel
} from './region-map-model';

/**
 * 2D map of all regions of the server game engine config over the planet minimap: start, resource, box, bot
 * and quest regions as layers, a level filter for the start region a player of level N gets, and the regions
 * under the mouse. Clicking pins a point; the camera can be moved there.
 * The polygon of a start, resource or box region can be edited: drag a corner, double-click an edge for a new
 * corner, Alt+click a corner to remove it; Save writes it through the region type's update endpoint.
 */
@Component({
  selector: 'region-map',
  imports: [FormsModule, Button, CheckboxModule, InputNumberModule],
  templateUrl: './region-map.component.html'
})
export class RegionMapComponent extends EditorPanel implements AfterViewInit, OnDestroy {
  static readonly CANVAS_SIZE = 760;
  /** How near (in canvas pixels) the mouse must be to grab a corner or an edge */
  static readonly HANDLE_PIXELS = 8;
  readonly canvasSize = RegionMapComponent.CANVAS_SIZE;
  readonly layers = REGION_LAYERS;
  @ViewChild('canvas')
  canvasRef!: ElementRef<HTMLCanvasElement>;
  visibleLayers: Record<RegionLayer, boolean> = {start: true, resource: false, box: false, bot: false, quest: false};
  levelFilter = false;
  levelNumber = 1;
  features: RegionFeature[] = [];
  hoverPoint: Point | null = null;
  hoverFeatures: RegionFeature[] = [];
  pinnedPoint: Point | null = null;
  pinnedFeatures: RegionFeature[] = [];
  levelStartRegion: RegionFeature | null = null;
  loading = true;
  /** The feature whose polygon is being edited */
  editing: RegionFeature | null = null;
  dirty = false;
  saving = false;
  /** After a save: the server command that makes the change live */
  restartCommand: ServerCommand | null = null;
  private config: ServerGameEngineConfig | null = null;
  private cornerDrag: number | null = null;
  private planetSize = 0;
  private minimap: HTMLImageElement | null = null;
  // View: game coordinate at the canvas's left/bottom edge and pixels per metre
  private viewX = 0;
  private viewY = 0;
  private scale = 1;
  private drag: { x: number, y: number, viewX: number, viewY: number, moved: boolean } | null = null;

  constructor(private editorService: EditorService,
              private messageService: MessageService,
              private gwtAngularService: GwtAngularService,
              private renderService: BabylonRenderServiceAccessImpl) {
    super();
  }

  ngAfterViewInit(): void {
    const planetConfig = this.gwtAngularService.gwtAngularFacade.gameUiControl.getPlanetConfig();
    this.planetSize = Math.max(planetConfig.getSize().getX(), planetConfig.getSize().getY());
    this.minimap = new Image();
    this.minimap.onload = () => this.draw();
    this.minimap.src = getMiniMapPlanetUrl(planetConfig.getId());
    this.load();
  }

  ngOnDestroy(): void {
    this.minimap = null;
  }

  load(): void {
    this.loading = true;
    const editedLayer = this.editing?.layer;
    const editedId = this.editing?.id;
    Promise.all([this.editorService.readServerGameEngineConfig(), this.editorService.readLevelNumbers()])
      .then(([config, levelNumbers]) => {
        this.config = config;
        this.features = collectRegionFeatures(config, levelNumbers);
        this.loading = false;
        // Keep editing the same region with the fresh data
        this.editing = editedLayer ? this.features.find(f => f.layer === editedLayer && f.id === editedId) ?? null : null;
        this.dirty = false;
        this.updateHits();
        if (this.editing) {
          this.draw();
        } else {
          this.onFit();
        }
      });
  }

  onEdit(feature: RegionFeature): void {
    this.restartCommand = null;
    this.visibleLayers[feature.layer] = true;
    if (this.dirty) {
      if (!confirmDiscard()) {
        return;
      }
      // Read the regions again (drops the unsaved edit) and edit the fresh copy of this feature
      this.editing = feature;
      this.load();
      return;
    }
    this.editing = feature;
    this.draw();
  }

  onStopEditing(): void {
    if (this.dirty) {
      if (!confirmDiscard()) {
        return;
      }
      this.editing = null;
      this.load();
      return;
    }
    this.editing = null;
    this.draw();
  }

  /** Throws the unsaved changes away: reads the regions from the server again */
  onDiscard(): void {
    this.load();
  }

  onSave(): void {
    if (!this.editing || !this.config || this.saving) {
      return;
    }
    const feature = this.editing;
    // Write the edited corners back into the config's own place object
    feature.place.polygon2D = {
      corners: feature.polygons[0].map(c => ({x: c.x, y: c.y}) as any),
      lines: []
    };
    let save: Promise<unknown>;
    let restart: ServerCommand;
    switch (feature.layer) {
      case 'start':
        save = this.editorService.updateStartRegionConfig(this.config.startRegionConfigs);
        restart = EditorService.RESTART_PLANET_WARM;
        break;
      case 'resource':
        save = this.editorService.updateResourceRegionConfig(this.config.resourceRegionConfigs);
        restart = EditorService.RESTART_RESOURCE_REGIONS;
        break;
      case 'box':
        save = this.editorService.updateBoxRegionConfig(this.config.boxRegionConfigs);
        restart = EditorService.RESTART_BOX_REGIONS;
        break;
      default:
        return;
    }
    this.saving = true;
    // The update promises resolve on success only (a failure shows an error message)
    save.then(() => {
      this.saving = false;
      this.dirty = false;
      this.restartCommand = restart;
      this.messageService.add({severity: 'success', life: 3000, summary: `Saved ${feature.name}`, detail: `Live after "${restart.name}"`});
    });
    setTimeout(() => this.saving = false, 15000);
  }

  onRestart(): void {
    if (this.restartCommand) {
      this.editorService.executeServerCommand(this.restartCommand);
      this.restartCommand = null;
    }
  }

  editedCornerCount(): number {
    return this.editing?.polygons[0]?.length ?? 0;
  }

  editedCrossings(): number {
    return this.editing ? selfIntersections(this.editing.polygons[0]) : 0;
  }

  onFit(): void {
    const bounds = featureBounds(this.shownFeatures()) ?? {x1: 0, y1: 0, x2: this.planetSize, y2: this.planetSize};
    const margin = 50;
    const width = Math.max(bounds.x2 - bounds.x1, bounds.y2 - bounds.y1) + 2 * margin;
    this.scale = this.canvasSize / width;
    this.viewX = (bounds.x1 + bounds.x2) / 2 - width / 2;
    this.viewY = (bounds.y1 + bounds.y2) / 2 - width / 2;
    this.draw();
  }

  onWholePlanet(): void {
    this.scale = this.canvasSize / this.planetSize;
    this.viewX = 0;
    this.viewY = 0;
    this.draw();
  }

  onFilterChange(): void {
    this.updateLevelStartRegion();
    this.updateHits();
    this.draw();
  }

  onCameraToPin(): void {
    if (this.pinnedPoint) {
      this.renderService.setViewFieldCenter(this.pinnedPoint.x, this.pinnedPoint.y);
    }
  }

  layerColor(layer: RegionLayer): string {
    return REGION_LAYERS.find(l => l.layer === layer)!.color;
  }

  format(point: Point): string {
    return `${point.x.toFixed(0)}, ${point.y.toFixed(0)}`;
  }

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    const m = this.mouse(event);
    const before = this.toGame(m.x, m.y);
    const factor = event.deltaY < 0 ? 1.25 : 0.8;
    this.scale = Math.min(20, Math.max(this.canvasSize / this.planetSize / 2, this.scale * factor));
    // Keep the point under the mouse where it is
    this.viewX = before.x - m.x / this.scale;
    this.viewY = before.y - (this.canvasSize - m.y) / this.scale;
    this.draw();
  }

  onMouseDown(event: MouseEvent): void {
    const m = this.mouse(event);
    if (this.editing && event.button === 0) {
      const polygon = this.editing.polygons[0];
      const corner = nearestCorner(polygon, this.toGame(m.x, m.y), RegionMapComponent.HANDLE_PIXELS / this.scale);
      if (corner !== null) {
        if (event.altKey) {
          if (polygon.length > 3) {
            polygon.splice(corner, 1);
            this.dirty = true;
            this.draw();
          }
        } else {
          this.cornerDrag = corner;
        }
        return;
      }
    }
    this.drag = {x: m.x, y: m.y, viewX: this.viewX, viewY: this.viewY, moved: false};
  }

  onDoubleClick(event: MouseEvent): void {
    if (!this.editing) {
      return;
    }
    const m = this.mouse(event);
    const point = RegionMapComponent.round(this.toGame(m.x, m.y));
    if (insertCornerOnNearestEdge(this.editing.polygons[0], point, RegionMapComponent.HANDLE_PIXELS / this.scale) !== null) {
      this.dirty = true;
      this.draw();
    }
  }

  onMouseMove(event: MouseEvent): void {
    const m = this.mouse(event);
    if (this.editing && this.cornerDrag !== null) {
      this.editing.polygons[0][this.cornerDrag] = RegionMapComponent.round(this.toGame(m.x, m.y));
      this.dirty = true;
    }
    if (this.drag) {
      const dx = m.x - this.drag.x;
      const dy = m.y - this.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) {
        this.drag.moved = true;
      }
      if (this.drag.moved) {
        this.viewX = this.drag.viewX - dx / this.scale;
        this.viewY = this.drag.viewY + dy / this.scale;
      }
    }
    this.hoverPoint = this.toGame(m.x, m.y);
    this.hoverFeatures = this.hits(this.hoverPoint);
    this.draw();
  }

  onMouseUp(event: MouseEvent): void {
    if (this.cornerDrag !== null) {
      this.cornerDrag = null;
      this.updateHits();
      this.draw();
      return;
    }
    if (this.drag && !this.drag.moved) {
      const m = this.mouse(event);
      this.pinnedPoint = this.toGame(m.x, m.y);
      this.pinnedFeatures = this.hits(this.pinnedPoint);
      this.draw();
    }
    this.drag = null;
  }

  onMouseLeave(): void {
    this.drag = null;
    this.cornerDrag = null;
    this.hoverPoint = null;
    this.hoverFeatures = [];
    this.draw();
  }

  /** The features drawn: the visible layers, and with the level filter only the start region of that level */
  private shownFeatures(): RegionFeature[] {
    return this.features.filter(f => {
      if (f === this.editing) {
        return true;
      }
      if (!this.visibleLayers[f.layer]) {
        return false;
      }
      return !(this.levelFilter && f.layer === 'start' && f !== this.levelStartRegion);
    });
  }

  private hits(point: Point): RegionFeature[] {
    return this.shownFeatures().filter(f => featureContains(f, point));
  }

  private updateLevelStartRegion(): void {
    this.levelStartRegion = startRegionForLevel(this.features, this.levelNumber ?? 1);
  }

  private updateHits(): void {
    this.hoverFeatures = this.hoverPoint ? this.hits(this.hoverPoint) : [];
    this.pinnedFeatures = this.pinnedPoint ? this.hits(this.pinnedPoint) : [];
  }

  /** Mouse position in canvas pixels: the panel may show the canvas smaller than its pixel size */
  private mouse(event: MouseEvent): Point {
    const canvas = this.canvasRef.nativeElement;
    return {
      x: event.offsetX * this.canvasSize / (canvas.clientWidth || this.canvasSize),
      y: event.offsetY * this.canvasSize / (canvas.clientHeight || this.canvasSize)
    };
  }

  private toGame(px: number, py: number): Point {
    return {x: this.viewX + px / this.scale, y: this.viewY + (this.canvasSize - py) / this.scale};
  }

  private toCanvas(point: Point): Point {
    return {x: (point.x - this.viewX) * this.scale, y: this.canvasSize - (point.y - this.viewY) * this.scale};
  }

  private draw(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) {
      return;
    }
    if (this.levelFilter) {
      this.updateLevelStartRegion();
    }
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#20242a';
    ctx.fillRect(0, 0, this.canvasSize, this.canvasSize);
    if (this.minimap?.complete && this.minimap.naturalWidth > 0) {
      const topLeft = this.toCanvas({x: 0, y: this.planetSize});
      const size = this.planetSize * this.scale;
      ctx.drawImage(this.minimap, topLeft.x, topLeft.y, size, size);
    }
    // Planet border
    const origin = this.toCanvas({x: 0, y: 0});
    ctx.strokeStyle = '#888';
    ctx.lineWidth = 1;
    ctx.strokeRect(origin.x, origin.y - this.planetSize * this.scale, this.planetSize * this.scale, this.planetSize * this.scale);

    const shown = this.shownFeatures();
    const highlighted = new Set([...this.hoverFeatures, ...this.pinnedFeatures]);
    for (const feature of shown) {
      const color = this.layerColor(feature.layer);
      const strong = highlighted.has(feature) || feature === this.levelStartRegion;
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      ctx.lineWidth = strong ? 3 : 1.5;
      ctx.beginPath();
      for (const polygon of feature.polygons) {
        polygon.forEach((corner, i) => {
          const c = this.toCanvas(corner);
          i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y);
        });
        ctx.closePath();
      }
      for (const circle of feature.circles) {
        const c = this.toCanvas(circle.center);
        ctx.moveTo(c.x + Math.max(2, circle.radius * this.scale), c.y);
        ctx.arc(c.x, c.y, Math.max(2, circle.radius * this.scale), 0, 2 * Math.PI);
      }
      ctx.globalAlpha = strong ? 0.35 : 0.18;
      ctx.fill('evenodd');
      ctx.globalAlpha = 1;
      ctx.stroke();
    }
    if (this.editing) {
      const polygon = this.editing.polygons[0];
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      polygon.forEach((corner, i) => {
        const c = this.toCanvas(corner);
        i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y);
      });
      ctx.closePath();
      ctx.stroke();
      polygon.forEach((corner, i) => {
        const c = this.toCanvas(corner);
        ctx.fillStyle = i === this.cornerDrag ? '#ff3b5c' : '#ffffff';
        ctx.fillRect(c.x - 4, c.y - 4, 8, 8);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.strokeRect(c.x - 4, c.y - 4, 8, 8);
      });
    }
    // Labels
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    for (const feature of shown) {
      const anchor = RegionMapComponent.labelAnchor(feature);
      if (!anchor) {
        continue;
      }
      const c = this.toCanvas(anchor);
      const text = feature.layer === 'start' && feature.minimalLevel != null
        ? `${feature.name} (L${feature.minimalLevel}+)`
        : feature.name;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText(text, c.x, c.y);
      ctx.fillStyle = this.layerColor(feature.layer);
      ctx.fillText(text, c.x, c.y);
    }
    if (this.pinnedPoint) {
      const c = this.toCanvas(this.pinnedPoint);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(c.x - 8, c.y);
      ctx.lineTo(c.x + 8, c.y);
      ctx.moveTo(c.x, c.y - 8);
      ctx.lineTo(c.x, c.y + 8);
      ctx.stroke();
    }
  }

  private static round(point: Point): Point {
    return {x: Math.round(point.x), y: Math.round(point.y)};
  }

  /** Label position: the middle of the bounding box of the first polygon, or the circle centre */
  private static labelAnchor(feature: RegionFeature): Point | null {
    if (feature.polygons.length > 0) {
      const xs = feature.polygons[0].map(c => c.x);
      const ys = feature.polygons[0].map(c => c.y);
      return {x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2};
    }
    return feature.circles.length > 0 ? feature.circles[0].center : null;
  }
}

function confirmDiscard(): boolean {
  return window.confirm('Discard the unsaved changes of the region being edited?');
}
