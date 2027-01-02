import {Component, computed, inject, input, output, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {PlanetServerInfo, TerrainObjectConfig, TerrainObjectPosition, Vertex} from '../../../../../../../src/app/generated/razarion-share';
import {HeightTool} from '../../../../../../../src/app/editor/terrain-editor/height-brushes';
import {HeightmapStamp} from '../../../../../../../src/app/editor/terrain-editor/brushes/heightmap-stamp';
import {isPlant} from '../../../../../../../src/app/editor/terrain-editor/terrain-object-draft';
import {NumberFieldComponent, Option, PickFieldComponent} from '../form-fields';
import {ObjectTool, TerrainMode} from './terrain-mode';

interface BrushField {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
}

const SIZE: BrushField = {key: 'size', label: 'Size (m)', min: 2, max: 400, step: 1};
const STRENGTH: BrushField = {key: 'strength', label: 'Strength', min: 0.05, max: 1, step: 0.05};
const FALLOFF: BrushField = {key: 'falloff', label: 'Soft edge', min: 0, max: 1, step: 0.05};
const SEED: BrushField = {key: 'seed', label: 'Variant', min: 1, max: 200, step: 1};

const HEIGHT_TOOLS: { tool: HeightTool, label: string, about: string, fields: BrushField[] }[] = [
  {tool: 'raise', label: 'Raise / lower', about: 'The left button raises, the right one lowers.',
    fields: [SIZE, {...STRENGTH, label: 'Per dab (m)', max: 5}, FALLOFF]},
  {tool: 'smooth', label: 'Smooth', about: 'Takes away edges and steep places.',
    fields: [SIZE, STRENGTH, {key: 'kernel', label: 'Reach (m)', min: 1, max: 15, step: 1}]},
  {tool: 'level', label: 'Level', about: 'Brings the ground to one height, for places to build on.', fields: [SIZE, STRENGTH, FALLOFF]},
  {tool: 'terrace', label: 'Terraces', about: 'Cuts a slope into steps.',
    fields: [SIZE, STRENGTH, FALLOFF, {key: 'step', label: 'Step (m)', min: 0.5, max: 20, step: 0.5}]},
  {tool: 'noise', label: 'Noise', about: 'Adds bumps and hollows.',
    fields: [SIZE, {key: 'amplitude', label: 'Height (m)', min: 0.1, max: 20, step: 0.1}, {key: 'zoom', label: 'Width (m)', min: 5, max: 200, step: 5},
      {key: 'octaves', label: 'Detail', min: 1, max: 8, step: 1}, SEED]},
  {tool: 'mountain', label: 'Mountain', about: 'Sets a whole mountain on the ground.',
    fields: [SIZE, {key: 'height', label: 'Height (m)', min: 1, max: 150, step: 1}, {key: 'rotation', label: 'Turned by (°)', min: 0, max: 360, step: 5}, SEED]},
  {tool: 'erosion', label: 'Erosion', about: 'Lets rain wash out a slope.',
    fields: [SIZE, STRENGTH, {key: 'iterations', label: 'Drops', min: 10, max: 2000, step: 10}, {key: 'erosionRate', label: 'Washes out', min: 0.05, max: 1, step: 0.05},
      {key: 'depositionRate', label: 'Leaves behind', min: 0.05, max: 1, step: 0.05}]},
  {tool: 'coast', label: 'Coast', about: 'Makes a beach along the waterline under the brush.',
    fields: [SIZE, STRENGTH, {key: 'beachWidth', label: 'Beach (m)', min: 2, max: 50, step: 1}, {key: 'landHeight', label: 'Up to (m)', min: 0.1, max: 3, step: 0.1},
      {key: 'underwaterWidth', label: 'Under water (m)', min: 2, max: 50, step: 1}, {key: 'underwaterDepth', label: 'Down to (m)', min: 0.2, max: 10, step: 0.1}]},
  {tool: 'boundary', label: 'Fix boundary', about: 'Evens out cliffs that stand in the water, so that units get from the water to the land.',
    fields: [SIZE, STRENGTH, {key: 'iterations', label: 'Passes', min: 1, max: 10, step: 1}]}
];

const OBJECT_TOOLS: { tool: ObjectTool, label: string }[] = [
  {tool: 'select', label: 'Select'}, {tool: 'place', label: 'Place'}, {tool: 'scatter', label: 'Scatter'}, {tool: 'erase', label: 'Erase'}, {tool: 'push', label: 'Push away'}
];

/** The tools of the terrain and their settings */
@Component({
  selector: 'terrain-panel',
  imports: [NumberFieldComponent, PickFieldComponent, DecimalPipe],
  templateUrl: './terrain-panel.component.html',
  styleUrl: '../planet-form.scss',
  styles: `
    :host { padding: 10px 14px; overflow-y: auto; }
    .tools { display: flex; flex-wrap: wrap; gap: 5px; }
    h4:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
    .slider { display: grid; grid-template-columns: 104px minmax(0, 1fr) 70px; gap: 8px; align-items: center; margin: 5px 0; > span { color: #9aa0a8; } }
    input[type=range] { padding: 0; width: 100%; accent-color: #4a9eff; }
    .types { border: 1px solid #2f343c; border-radius: 5px; max-height: 260px; overflow-y: auto; padding: 4px 8px; }
    .types label { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 7px; align-items: center; padding: 2px 0; cursor: pointer; }
    .types small { color: #9aa0a8; }
    .types b { display: flex; justify-content: space-between; align-items: center; padding: 4px 0; font-weight: 600; color: #b8bec6; }
    .types b button { padding: 0 7px; font-weight: 400; }
    .actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }`
})
export class TerrainPanelComponent {
  readonly terrain = inject(TerrainMode);
  readonly planet = input.required<PlanetServerInfo>();
  readonly busy = input(false);
  /** How to take an edit back */
  readonly edited = output<() => void>();
  /** Runs something that talks to the server */
  readonly action = output<{ text: string, run: () => Promise<void> }>();
  readonly updateMiniMap = output<void>();

  readonly objectTools = OBJECT_TOOLS;
  readonly heightTools = HEIGHT_TOOLS;
  readonly mountainPresets = HeightmapStamp.PRESETS;
  readonly tab = signal<'objects' | 'ground'>('objects');

  readonly heightTool = computed(() => HEIGHT_TOOLS.find(t => t.tool === this.terrain.tool()) ?? null);
  readonly heightValues = computed<Record<string, any>>(() => this.terrain.heightBrushes()[this.heightTool()!.tool]);
  readonly typeGroups = computed(() => [
    {name: 'Plants: units drive through', types: this.terrain.types().filter(isPlant)},
    {name: 'Trees and rocks: in the way', types: this.terrain.types().filter(t => !isPlant(t))}
  ]);
  readonly typeOptions = computed<Option[]>(() => this.terrain.types().map(t => ({id: t.id, name: this.typeName(t)})));
  readonly presetOptions = computed<Option[]>(() => this.terrain.presets().map(p => ({id: p.id, name: p.internalName})));
  /** What all selected objects have in common, otherwise null */
  readonly common = computed(() => {
    const selected = this.terrain.selected();
    const same = (value: (object: TerrainObjectPosition) => number) => selected.every(o => value(o) === value(selected[0])) ? value(selected[0]) : null;
    return selected.length === 0 ? null : {
      type: same(o => o.terrainObjectConfigId),
      scale: same(o => round(o.scale?.x ?? 1, 3)),
      turn: same(o => round((o.rotation?.z ?? 0) * 180 / Math.PI, 1))
    };
  });

  openTab(tab: 'objects' | 'ground'): void {
    this.tab.set(tab);
    this.terrain.setTool(tab === 'objects' ? 'select' : 'raise');
  }

  typeName(type: TerrainObjectConfig): string {
    return `${type.internalName} #${type.id}`;
  }

  checkAll(types: TerrainObjectConfig[], on: boolean): void {
    this.terrain.checkedTypes.update(checked => new Set([...checked].filter(id => !types.some(t => t.id === id)).concat(on ? types.map(t => t.id) : [])));
  }

  setType(typeId: number | null): void {
    if (typeId !== null) {
      this.edit(o => ({...o, terrainObjectConfigId: typeId}));
    }
  }

  /** The proportions of an object that is not scaled evenly stay */
  setScale(scale: number): void {
    this.edit(o => {
      const old: Vertex = o.scale ?? {x: 1, y: 1, z: 1};
      const factor = scale / (old.x || 1);
      return {...o, scale: {x: scale, y: old.y * factor, z: old.z * factor}};
    });
  }

  setTurn(degrees: number): void {
    this.edit(o => ({...o, rotation: {...(o.rotation ?? {x: 0, y: 0, z: 0}), z: degrees * Math.PI / 180}}));
  }

  setPosition(object: TerrainObjectPosition, x: number, y: number): void {
    const map = this.terrain.map()!;
    if (map.contains(x, y)) {
      this.edit(o => ({...o, position: {x, y}}));
    }
  }

  private edit(edit: (object: TerrainObjectPosition) => TerrainObjectPosition): void {
    this.done(this.terrain.editSelected(edit));
  }

  done(undo: (() => void) | null): void {
    if (undo) {
      this.edited.emit(undo);
    }
  }

  onSlider(key: string, event: Event): void {
    this.terrain.setHeightBrush(this.heightTool()!.tool, key, Number((event.target as HTMLInputElement).value));
  }

  fixWaterLevel(): void {
    this.done(this.terrain.fixWaterLevel());
  }

  download(): void {
    this.action.emit({text: 'Packing the height map…', run: async () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await this.terrain.toFile());
      link.download = `height-map-${this.planet().planetId}-${new Date().toISOString().slice(0, 10)}.bin`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    }});
  }

  import(event: Event): void {
    const field = event.target as HTMLInputElement;
    const file = field.files?.[0];
    field.value = '';
    if (file) {
      this.action.emit({text: 'Reading the height map…', run: async () => this.done(await this.terrain.fromFile(file))});
    }
  }

  savePreset(asNew: boolean): void {
    const name = asNew ? window.prompt('Name of the new preset')?.trim() : null;
    if (!asNew || name) {
      this.action.emit({text: 'Saving the preset…', run: () => this.terrain.savePreset(this.planet(), name ?? null)});
    }
  }

  deletePreset(): void {
    const preset = this.terrain.presets().find(p => p.id === this.terrain.preset())!;
    if (window.confirm(`Delete the preset ${preset.internalName}?`)) {
      this.action.emit({text: 'Deleting the preset…', run: () => this.terrain.deletePreset(this.planet())});
    }
  }
}

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits));
}
