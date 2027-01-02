import {computed, inject, Injectable, signal} from '@angular/core';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {PlanetServerInfo, ScatterBrushEntity, TerrainObjectConfig, TerrainObjectPosition} from '../../../../../../../src/app/generated/razarion-share';
import {Point} from '../../../../../../../src/app/editor/region-map/region-map-model';
import {TerrainKind} from '../../../../../../../src/app/game/renderer/tile-ground-compute';
import {applyHeightBrush, defaultHeightBrushes, HeightBrushes, HeightTool, isPerClick} from '../../../../../../../src/app/editor/terrain-editor/height-brushes';
import {HeightMap, HeightPatch} from '../../../../../../../src/app/editor/terrain-editor/height-map';
import {AbstractObjectBrush, ObjectBrushContext} from '../../../../../../../src/app/editor/terrain-editor/object-brushes/abstract-object-brush';
import {DeleteObjectBrush} from '../../../../../../../src/app/editor/terrain-editor/object-brushes/delete-object-brush';
import {PushObjectBrush} from '../../../../../../../src/app/editor/terrain-editor/object-brushes/push-object-brush';
import {ScatterObjectBrush} from '../../../../../../../src/app/editor/terrain-editor/object-brushes/scatter-object-brush';
import {isPlant, newTerrainObject, objectChanges} from '../../../../../../../src/app/editor/terrain-editor/terrain-object-draft';
import {PlanetMapView} from '../planet-map-view';
import {TerrainLayer} from './terrain-layer';
import {TerrainService} from './terrain.service';

export type ObjectTool = 'select' | 'place' | 'scatter' | 'erase' | 'push';
export type TerrainTool = ObjectTool | HeightTool;

const OBJECT_TOOLS: TerrainTool[] = ['select', 'place', 'scatter', 'erase', 'push'];
/** An object is hit this near (pixels), however small it is */
const HIT_PIXELS = 9;
const ROCK_COLOR = '#f3e7cf';
const PLANT_COLOR = '#0c5a26';
const SELECTED_COLOR = '#ffe14a';

/** What a stroke of the scatter brush does; also what a preset holds, as the game's terrain editor stores it */
export interface ScatterSettings {
  countPerDab: number;
  minDistance: number;
  minScale: number;
  maxScale: number;
  yawJitterDeg: number;
  slopeFilterEnabled: boolean;
  slopeThreshold: number;
  slopeAbove: boolean;
  waterFilterEnabled: boolean;
  waterLevel: number;
  waterAbove: boolean;
}

/** An object under a brush */
interface Hit {
  position: { x: number, z: number };
  id: number;
}

type Undo = () => void;

type Drag =
  | { kind: 'move', start: Point, before: TerrainObjectPosition[] }
  | { kind: 'rectangle', start: Point, end: Point }
  | { kind: 'objects', brush: AbstractObjectBrush<Hit>, last: Point, before: TerrainObjectPosition[] }
  | { kind: 'heights', tool: HeightTool, last: Point, lower: boolean, startHeight: number };

/**
 * The terrain of the planet while it is edited on the map: the heights of the ground and the objects on it, the
 * tools and what they do with the pointer. It is loaded when it is first shown.
 */
@Injectable()
export class TerrainMode {
  private readonly service = inject(TerrainService);
  private readonly layer = new TerrainLayer();

  readonly map = signal<HeightMap | null>(null);
  /** Counts the edits of the heights, which change in place */
  private readonly heightEdits = signal(0);
  readonly objects = signal<TerrainObjectPosition[]>([]);
  private readonly originalObjects = signal<TerrainObjectPosition[]>([]);
  readonly types = signal<TerrainObjectConfig[]>([]);
  readonly presets = signal<ScatterBrushEntity[]>([]);

  readonly tool = signal<TerrainTool>('select');
  readonly showPlants = signal(true);
  readonly showRocks = signal(true);
  readonly showSteep = signal(true);
  readonly heightBrushes = signal<HeightBrushes>(defaultHeightBrushes());
  /** Radius (m) of the object brushes */
  readonly objectRadius = signal(20);
  readonly scatter = signal<ScatterSettings>({
    countPerDab: 5, minDistance: 3, minScale: 0.8, maxScale: 1.2, yawJitterDeg: 180, slopeFilterEnabled: true, slopeThreshold: 0.3, slopeAbove: false,
    waterFilterEnabled: true, waterLevel: 0, waterAbove: true
  });
  readonly preset = signal<number | null>(null);
  /** What place and scatter put down, one at random each time */
  readonly checkedTypes = signal<ReadonlySet<number>>(new Set());
  /** Erase and push leave the other types alone */
  readonly onlyChecked = signal(false);
  readonly selection = signal<ReadonlySet<number>>(new Set());
  /** The next click takes the height for the level brush */
  readonly picking = signal(false);

  private readonly typesById = computed(() => new Map(this.types().map(t => [t.id, t])));
  readonly selected = computed(() => this.objects().filter(o => this.selection().has(o.id)));
  readonly counts = computed(() => {
    const counts = new Map<number, number>();
    this.objects().forEach(o => counts.set(o.terrainObjectConfigId, (counts.get(o.terrainObjectConfigId) ?? 0) + 1));
    return counts;
  });
  private readonly objectEdits = computed(() => objectChanges(this.originalObjects(), this.objects()));
  readonly changedTiles = computed(() => {
    this.heightEdits();
    return this.map()?.changedTiles() ?? [];
  });
  readonly objectsChanged = computed(() => {
    const {created, updated, deleted} = this.objectEdits();
    return created.length + updated.length + deleted.length > 0;
  });
  /** What is unsaved, in words */
  readonly changes = computed(() => {
    const {created, updated, deleted} = this.objectEdits();
    const parts = [[created.length, 'new'], [updated.length, 'changed'], [deleted.length, 'deleted']].filter(([n]) => n).map(([n, what]) => `${n} ${what}`);
    return [
      ...(parts.length ? [`terrain objects (${parts.join(', ')})`] : []),
      ...(this.changedTiles().length ? [`ground (${this.changedTiles().length} tile${this.changedTiles().length > 1 ? 's' : ''})`] : [])
    ];
  });

  private planetId: number | null = null;
  private nextId = -1;
  private drag: Drag | null = null;
  /** The list while a brush works on it */
  private working: TerrainObjectPosition[] = [];
  private workingMap: HeightMap | null = null;

  private readonly brushContext: ObjectBrushContext<Hit> = {
    groundHeightAt: (x, z) => this.workingMap!.heightAt(x, z),
    objectsNear: (x, z, reach) => {
      const all = this.drag?.kind === 'objects' && this.drag.brush === this.scatterBrush;
      return this.working
        .filter(o => Math.hypot(o.position.x - x, o.position.y - z) <= reach && (all || (this.isShown(o) && (!this.onlyChecked() || this.checkedTypes().has(o.terrainObjectConfigId)))))
        .map(o => ({position: {x: o.position.x, z: o.position.y}, id: o.id}));
    },
    scatterConfigIds: () => [...this.checkedTypes()],
    createObject: (typeId, x, z, _height, yaw, scale) => this.working.push(newTerrainObject(this.nextId--, typeId, x, z, yaw, scale)),
    deleteObjectNode: hit => this.working = this.working.filter(o => o.id !== hit.id),
    moveObjectNode: (hit, x, z) => {
      const index = this.working.findIndex(o => o.id === hit.id);
      this.working[index] = {...this.working[index], position: this.inside({x, y: z})};
    }
  };
  private readonly scatterBrush = new ScatterObjectBrush<Hit>(this.brushContext);
  private readonly eraseBrush = new DeleteObjectBrush<Hit>(this.brushContext);
  private readonly pushBrush = new PushObjectBrush<Hit>(this.brushContext);

  // ===== Loading and saving =====

  isLoaded(planet: PlanetServerInfo): boolean {
    return this.planetId === planet.planetId;
  }

  async load(planet: PlanetServerInfo): Promise<void> {
    const data = await this.service.load(planet);
    this.drag = null;
    this.planetId = planet.planetId;
    this.setMap(data.map);
    this.setObjects(data.objects);
    this.types.set(data.types.sort((a, b) => Number(isPlant(b)) - Number(isPlant(a)) || a.internalName.localeCompare(b.internalName)));
    this.presets.set(data.presets);
    if (this.checkedTypes().size === 0 && data.presets.length > 0) {
      this.usePreset(data.presets[0].id);
    }
  }

  /** The planet is not shown any more: its map is too large to keep */
  unload(): void {
    this.planetId = null;
    this.drag = null;
    this.setMap(null);
    this.setObjects([]);
  }

  private setMap(map: HeightMap | null): void {
    this.layer.clear();
    this.map.set(map);
  }

  private setObjects(objects: TerrainObjectPosition[]): void {
    this.originalObjects.set(objects);
    this.objects.set(objects);
    this.dropLostSelection();
  }

  async saveObjects(planet: PlanetServerInfo): Promise<void> {
    this.setObjects(await this.service.saveObjects(planet, this.originalObjects(), this.objects()));
  }

  async saveHeights(planet: PlanetServerInfo): Promise<void> {
    this.setMap(await this.service.saveHeights(planet, this.map()!));
  }

  saveMiniMap(planet: PlanetServerInfo): Promise<HTMLCanvasElement> {
    return this.service.saveMiniMap(planet, this.map()!);
  }

  // ===== Presets =====

  usePreset(id: number | null): void {
    this.preset.set(id);
    const preset = this.presets().find(p => p.id === id);
    if (!preset) {
      return;
    }
    const values = JSON.parse(preset.presetJson || '{}') ?? {};
    this.scatter.update(s => {
      const next: any = {...s};
      Object.keys(next).filter(key => typeof values[key] === typeof next[key]).forEach(key => next[key] = values[key]);
      return next;
    });
    this.objectRadius.set(values.radius ?? this.objectRadius());
    const known = new Set(this.types().map(t => t.id));
    this.checkedTypes.set(new Set(((values.configIds ?? []) as number[]).filter(t => known.has(t))));
  }

  /** With a name as a new one, otherwise the chosen one is written over */
  async savePreset(planet: PlanetServerInfo, newName: string | null): Promise<void> {
    const name = newName ?? this.presets().find(p => p.id === this.preset())!.internalName;
    const id = await this.service.savePreset(planet, newName === null ? this.preset() : null, name,
      {...this.scatter(), radius: this.objectRadius(), configIds: [...this.checkedTypes()]});
    this.presets.set(await this.service.readPresets(planet));
    this.preset.set(id);
  }

  async deletePreset(planet: PlanetServerInfo): Promise<void> {
    await this.service.deletePreset(planet, this.preset()!);
    this.presets.set(await this.service.readPresets(planet));
    this.preset.set(null);
  }

  // ===== Settings =====

  setTool(tool: TerrainTool): void {
    this.tool.set(tool);
    this.picking.set(false);
    if (tool !== 'select') {
      this.selection.set(new Set());
    }
  }

  isHeightTool(tool = this.tool()): tool is HeightTool {
    return !OBJECT_TOOLS.includes(tool);
  }

  setHeightBrush(tool: HeightTool, key: string, value: number | string | boolean | null): void {
    this.heightBrushes.update(b => ({...b, [tool]: {...b[tool], [key]: value}}));
  }

  setScatter(key: keyof ScatterSettings, value: number | boolean): void {
    this.scatter.update(s => ({...s, [key]: value}));
  }

  toggleType(id: number): void {
    this.checkedTypes.update(types => {
      const next = new Set(types);
      return next.delete(id) ? next : next.add(id);
    });
  }

  /** By a part of it, for the wheel and the keys */
  resizeBrush(factor: number): void {
    const resize = (size: number, min: number, max: number) => Math.min(max, Math.max(min, factor > 1 ? Math.ceil(size * factor) : Math.floor(size * factor)));
    const tool = this.tool();
    if (this.isHeightTool(tool)) {
      this.setHeightBrush(tool, 'size', resize(this.heightBrushes()[tool].size, 2, 1000));
    } else if (tool !== 'select' && tool !== 'place') {
      this.objectRadius.update(r => resize(r, 1, 500));
    }
  }

  typeOf(object: TerrainObjectPosition): TerrainObjectConfig | undefined {
    return this.typesById().get(object.terrainObjectConfigId);
  }

  private isShown(object: TerrainObjectPosition): boolean {
    return isPlant(this.typeOf(object)) ? this.showPlants() : this.showRocks();
  }

  // ===== Editing of the selection =====

  /** Each returns how to take it back, null if nothing changed */
  editSelected(edit: (object: TerrainObjectPosition) => TerrainObjectPosition): Undo | null {
    const selection = this.selection();
    return this.editObjects(objects => objects.map(o => selection.has(o.id) ? edit(o) : o));
  }

  deleteSelected(): Undo | null {
    const selection = this.selection();
    return this.editObjects(objects => objects.filter(o => !selection.has(o.id)));
  }

  /** The copies are selected then, to be dragged to their place */
  copySelected(): Undo | null {
    const copies = this.selected().map(o => ({...o, id: this.nextId--, position: this.inside({x: o.position.x + 5, y: o.position.y - 5})}));
    const undo = this.editObjects(objects => [...objects, ...copies]);
    this.selection.set(new Set(copies.map(o => o.id)));
    return undo;
  }

  private editObjects(edit: (objects: TerrainObjectPosition[]) => TerrainObjectPosition[]): Undo | null {
    const before = this.objects();
    if (this.selection().size === 0) {
      return null;
    }
    this.objects.set(edit(before));
    this.dropLostSelection();
    return this.undoTo(before);
  }

  private undoTo(before: TerrainObjectPosition[]): Undo {
    return () => {
      this.objects.set(before);
      this.dropLostSelection();
    };
  }

  private dropLostSelection(): void {
    if (this.selection().size > 0) {
      const ids = new Set(this.objects().map(o => o.id));
      this.selection.update(s => new Set([...s].filter(id => ids.has(id))));
    }
  }

  // ===== Pointer =====

  /** False if the pointer moves the map */
  pointerDown(point: Point, event: PointerEvent, scale: number): boolean {
    const map = this.map();
    const tool = this.tool();
    if (!map) {
      return false;
    }
    if (tool === 'select') {
      return event.button === 0 && this.selectDown(point, event.shiftKey, scale);
    }
    if (event.button === 0 && event.shiftKey) {
      return false;
    }
    if (this.isHeightTool(tool)) {
      const height = map.heightAt(point.x, point.y);
      if (this.picking() || event.button === 2 && tool !== 'raise') {
        if (height !== null && this.picking()) {
          this.setHeightBrush('level', 'height', Math.round(height * 100) / 100);
          this.picking.set(false);
        }
        return true;
      }
      map.beginStep();
      this.drag = {kind: 'heights', tool, last: point, lower: event.button === 2, startHeight: height ?? 0};
      this.dabHeights(point);
      return true;
    }
    this.working = [...this.objects()];
    this.workingMap = map;
    if (tool === 'place' && event.button === 0) {
      this.place(point, map);
      return true;
    }
    const brush = event.button === 2 || tool === 'erase' ? this.eraseBrush : tool === 'push' ? this.pushBrush : this.scatterBrush;
    brush.radius = this.objectRadius();
    Object.assign(this.scatterBrush, this.scatter());
    this.drag = {kind: 'objects', brush, last: point, before: this.objects()};
    this.dabObjects(point);
    return true;
  }

  private selectDown(point: Point, shift: boolean, scale: number): boolean {
    const hit = this.objectAt(point, scale);
    if (shift) {
      if (hit) {
        this.selection.update(s => {
          const next = new Set(s);
          return next.delete(hit.id) ? next : next.add(hit.id);
        });
      } else {
        this.drag = {kind: 'rectangle', start: point, end: point};
      }
      return true;
    }
    if (!hit) {
      return false;
    }
    if (!this.selection().has(hit.id)) {
      this.selection.set(new Set([hit.id]));
    }
    this.drag = {kind: 'move', start: point, before: this.objects()};
    return true;
  }

  private place(point: Point, map: HeightMap): void {
    const types = [...this.checkedTypes()];
    if (types.length === 0 || !map.contains(point.x, point.y)) {
      return;
    }
    const {minScale, maxScale, yawJitterDeg} = this.scatter();
    const before = this.objects();
    this.objects.set([...before, newTerrainObject(this.nextId--, types[Math.floor(Math.random() * types.length)], point.x, point.y,
      (Math.random() * 2 - 1) * yawJitterDeg * Math.PI / 180, minScale + Math.random() * (maxScale - minScale))]);
    this.placed = this.undoTo(before);
  }

  /** Of the click that is not released yet */
  private placed: Undo | null = null;

  pointerMove(point: Point): void {
    const drag = this.drag;
    switch (drag?.kind) {
      case 'move': {
        const dx = point.x - drag.start.x, dy = point.y - drag.start.y;
        const selection = this.selection();
        this.objects.set(drag.before.map(o => selection.has(o.id) ? {...o, position: this.inside({x: o.position.x + dx, y: o.position.y + dy})} : o));
        break;
      }
      case 'rectangle':
        drag.end = point;
        break;
      case 'objects':
        this.stroke(drag, point, drag.brush.radius, p => drag.brush.apply(new Vector3(p.x, 0, p.y)));
        this.objects.set([...this.working]);
        break;
      case 'heights':
        if (!isPerClick(drag.tool)) {
          this.stroke(drag, point, this.heightBrushes()[drag.tool].size / 2, p => this.dabHeights(p));
        }
        break;
    }
  }

  /** Dabs at even distances, however fast the pointer is: as the game's terrain editor */
  private stroke(drag: { last: Point }, to: Point, radius: number, dab: (point: Point) => void): void {
    const from = drag.last;
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const spacing = Math.max(0.5, radius * 0.34);
    const steps = Math.floor(distance / spacing);
    for (let i = 1; i <= steps; i++) {
      const t = i * spacing / distance;
      drag.last = {x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t};
      dab(drag.last);
    }
  }

  private dabObjects(point: Point): void {
    if (this.drag?.kind === 'objects') {
      this.drag.brush.apply(new Vector3(point.x, 0, point.y));
      this.objects.set([...this.working]);
    }
  }

  private dabHeights(point: Point): void {
    const drag = this.drag;
    if (drag?.kind === 'heights') {
      const map = this.map()!;
      this.layer.invalidate(map, applyHeightBrush(map, drag.tool, this.heightBrushes(), {...point, lower: drag.lower, startHeight: drag.startHeight}));
    }
  }

  /** Returns how to take back what was done, null if nothing was */
  pointerUp(): Undo | null {
    const drag = this.drag;
    this.drag = null;
    switch (drag?.kind) {
      case 'rectangle': {
        const x1 = Math.min(drag.start.x, drag.end.x), x2 = Math.max(drag.start.x, drag.end.x);
        const y1 = Math.min(drag.start.y, drag.end.y), y2 = Math.max(drag.start.y, drag.end.y);
        const inside = this.objects().filter(o => this.isShown(o) && o.position.x >= x1 && o.position.x <= x2 && o.position.y >= y1 && o.position.y <= y2);
        this.selection.update(s => new Set([...s, ...inside.map(o => o.id)]));
        return null;
      }
      case 'heights': {
        const map = this.map()!;
        const patch = map.endStep();
        this.heightEdits.update(n => n + 1);
        return patch && (() => this.undoHeights(map, patch));
      }
      case 'move':
      case 'objects': {
        const {created, updated, deleted} = objectChanges(drag.before, this.objects());
        this.dropLostSelection();
        return created.length + updated.length + deleted.length > 0 ? this.undoTo(drag.before) : null;
      }
      default: {
        const placed = this.placed;
        this.placed = null;
        return placed;
      }
    }
  }

  pointerCancel(): void {
    this.pointerUp()?.();
  }

  // ===== The whole ground =====

  fixWaterLevel(): Undo | null {
    return this.editGround(map => map.fixWaterLevel());
  }

  toFile(): Promise<Blob> {
    return this.service.toFile(this.map()!);
  }

  /** Takes the heights from a file into the draft. Returns null if nothing is different. */
  async fromFile(file: File): Promise<Undo | null> {
    const heights = await this.service.fromFile(file);
    if (!this.map()!.hasSize(heights)) {
      throw new Error(`${file.name} is of a planet of another size.`);
    }
    return this.editGround(map => map.replaceAll(heights));
  }

  private editGround(edit: (map: HeightMap) => Set<number>): Undo | null {
    const map = this.map()!;
    map.beginStep();
    this.layer.invalidate(map, edit(map));
    const patch = map.endStep();
    this.heightEdits.update(n => n + 1);
    return patch && (() => this.undoHeights(map, patch));
  }

  private undoHeights(map: HeightMap, patch: HeightPatch): void {
    map.undo(patch);
    this.layer.invalidate(map, patch.keys());
    this.heightEdits.update(n => n + 1);
  }

  /** A click that hit nothing */
  clearSelection(): void {
    this.selection.set(new Set());
  }

  private objectAt(point: Point, scale: number): TerrainObjectPosition | null {
    let best: TerrainObjectPosition | null = null;
    let bestDistance = Infinity;
    for (const object of this.objects()) {
      const distance = Math.hypot(object.position.x - point.x, object.position.y - point.y);
      if (distance < bestDistance && distance <= Math.max(HIT_PIXELS / scale, this.typeOf(object)?.radius ?? 0) && this.isShown(object)) {
        best = object;
        bestDistance = distance;
      }
    }
    return best;
  }

  /** The server drops all objects of a tile if one is beside the planet */
  private inside(point: Point): Point {
    const map = this.map()!;
    return {x: Math.min(map.nodesX - 0.01, Math.max(0, point.x)), y: Math.min(map.nodesY - 0.01, Math.max(0, point.y))};
  }

  // ===== Texts =====

  groundText(point: Point): string {
    const map = this.map();
    const height = map?.heightAt(point.x, point.y) ?? null;
    if (!map || height === null) {
      return '';
    }
    const kind = {[TerrainKind.LAND]: 'land', [TerrainKind.WATER]: 'water', [TerrainKind.BLOCKED]: 'too steep'}[map.kindAt(Math.floor(point.x), Math.floor(point.y))];
    return `${height.toFixed(2)} m, ${kind}`;
  }

  hint(): string {
    const tool = this.tool();
    const size = 'Ctrl+wheel changes the size, Shift+drag moves the map.';
    switch (tool) {
      case 'select':
        return 'Click an object and drag it. Shift+click adds one, Shift+drag all in a rectangle, Del deletes.';
      case 'place':
        return this.checkedTypes().size ? 'Each click places one of the checked types, the right button erases. Shift+drag moves the map.' : 'Check what to place first.';
      case 'scatter':
        return this.checkedTypes().size ? `Drag to scatter the checked types, the right button erases. ${size}` : 'Check what to scatter first.';
      case 'erase':
        return `Drag to erase objects. ${size}`;
      case 'push':
        return `Drag to push objects out of the way. ${size}`;
      case 'raise':
        return `Drag to raise the ground, with the right button to lower it. ${size}`;
      case 'level':
        return this.picking() ? 'Click where the ground has the height you want.'
          : `Drag to level the ground to ${this.heightBrushes().level.height === null ? 'the height where you begin' : `${this.heightBrushes().level.height} m`}. ${size}`;
      default:
        return `${isPerClick(tool) ? 'Click' : 'Drag'} to use it. ${size}`;
    }
  }

  // ===== Drawing =====

  /** Everything draw reads, for the effect that asks for a new one */
  track(): void {
    [this.map, this.heightEdits, this.objects, this.selection, this.tool, this.heightBrushes, this.objectRadius, this.showPlants, this.showRocks, this.showSteep,
      this.types, this.checkedTypes].forEach(s => s());
  }

  /** Returns false if there is more to draw with the next frame */
  drawGround(ctx: CanvasRenderingContext2D, view: PlanetMapView): boolean {
    return !this.map() || this.layer.draw(ctx, view, this.map()!, this.showSteep());
  }

  drawObjects(ctx: CanvasRenderingContext2D, view: PlanetMapView): void {
    const from = view.toGame({x: -20, y: view.height + 20}), to = view.toGame({x: view.width + 20, y: -20});
    const shown = this.objects().filter(o => o.position.x > from.x && o.position.x < to.x && o.position.y > from.y && o.position.y < to.y && this.isShown(o));
    const radius = (o: TerrainObjectPosition) => Math.max(1.3, (this.typeOf(o)?.radius ?? 0) * view.scale);
    for (const plants of [true, false]) {
      ctx.beginPath();
      for (const o of shown) {
        if (isPlant(this.typeOf(o)) === plants) {
          this.circle(ctx, view.toCanvas(o.position), radius(o));
        }
      }
      ctx.fillStyle = plants ? PLANT_COLOR : ROCK_COLOR;
      ctx.fill();
      if (view.scale > 1) {
        ctx.strokeStyle = plants ? '#8fd89f' : '#4a4030';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    ctx.beginPath();
    shown.filter(o => this.selection().has(o.id)).forEach(o => this.circle(ctx, view.toCanvas(o.position), radius(o) + 3));
    ctx.strokeStyle = SELECTED_COLOR;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  drawTool(ctx: CanvasRenderingContext2D, view: PlanetMapView, pointer: Point | null): void {
    ctx.lineWidth = 1.5;
    if (this.drag?.kind === 'rectangle') {
      const a = view.toCanvas(this.drag.start), b = view.toCanvas(this.drag.end);
      ctx.strokeStyle = SELECTED_COLOR;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([]);
    }
    const tool = this.tool();
    if (!pointer || tool === 'select') {
      return;
    }
    const c = view.toCanvas(pointer);
    let size = tool === 'place' ? 3 : this.objectRadius();
    let plateau = 0;
    if (this.isHeightTool(tool)) {
      const brush = this.heightBrushes()[tool];
      size = this.picking() ? 1 : brush.size / 2;
      plateau = 'falloff' in brush ? size * (1 - brush.falloff) : 0;
    }
    for (const [radius, color] of [[size, tool === 'erase' ? '#ff5a4e' : '#fff'], [plateau, 'rgba(255, 255, 255, 0.5)']] as const) {
      if (radius > 0) {
        ctx.beginPath();
        this.circle(ctx, c, Math.max(4, radius * view.scale));
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  private circle(ctx: CanvasRenderingContext2D, center: Point, radius: number): void {
    ctx.moveTo(center.x + radius, center.y);
    ctx.arc(center.x, center.y, radius, 0, 2 * Math.PI);
  }
}
