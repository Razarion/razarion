import {DecimalPipe} from '@angular/common';
import {AfterViewInit, Component, computed, effect, ElementRef, HostListener, inject, OnDestroy, signal, ViewChild} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {CanDeactivateFn} from '@angular/router';
import {BotConfig, BotType, PlaceConfig, PlanetServerInfo, QuestConfig, QuestPassRate, ServerGameEngineConfig, ServerLevelQuestConfig} from '../../../../../../src/app/generated/razarion-share';
import {getMiniMapPlanetUrl} from '../../../../../../src/app/common';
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
} from '../../../../../../src/app/editor/region-map/region-map-model';
import {collectQuestRoute, placeCenter, QuestStep, routeStops} from '../../../../../../src/app/editor/region-map/quest-route';
import {newBotConfig, newQuestConfig} from '../../../../../../src/app/editor/config-templates';
import {GROUND_BOX_LENGTH, paintGround, slopeAt, slopeUp, SlopeUp, snapToGround} from '../../../../../../src/app/editor/region-map/bot-ground';
import {EditableLayer, PlanetConfigService, PlanetData, RESTARTS} from './planet-config.service';
import {PlanetMapView} from './planet-map-view';
import {BotFormComponent, GroundBrush} from './bot-form.component';
import {Option} from './form-fields';
import {QuestFormComponent} from './quest-form.component';
import {RegionFormComponent} from './region-form.component';
import {TerrainMode} from './terrain/terrain-mode';
import {TerrainPanelComponent} from './terrain/terrain-panel.component';
import {
  addQuest,
  addRegion,
  botOrigin,
  changesOf,
  deleteQuest,
  deleteRegion,
  editBot,
  editQuest,
  editRegion,
  findBot,
  findQuest,
  findRegion,
  getPlace,
  listOf,
  movePlace,
  movePlaceRef,
  newId,
  newRegion,
  originOf,
  PlaceRef,
  problemsOf,
  questGroup,
  questsOfBot,
  questsOfStartRegion,
  REGION_KINDS,
  RegionKind,
  RegionRef,
  replaceBotIds,
  samePlace,
  setPlace,
  shiftQuest
} from './planet-draft';

const ROUTE_COLOR = '#ff5a4e';
const BASE_COLOR = '#21b8d6';
/** How near (pixels) the pointer must be to a corner, an edge or a quest marker */
const HANDLE_PIXELS = 9;
const MARKER_RADIUS = 12;
/** What the box with the layers covers of the map (pixels) */
const LAYERS_WIDTH = 225;
/** A level with one quest still shows its surroundings (metres) */
const MIN_FIT = 300;
const BOT_PART_COLOR = '#ffb46b';
/** Fewer players than this say little about a quest */
const FEW_PLAYERS = 10;

interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * The content of a planet on one map: the quests as the way of the player, level by level, and the bots and
 * regions they lead to. Everything is edited in one draft of the config, which undo steps through and save
 * writes into what is on the server by then.
 */
@Component({
  selector: 'studio-planet-task',
  standalone: true,
  imports: [FormsModule, DecimalPipe, QuestFormComponent, BotFormComponent, RegionFormComponent, TerrainPanelComponent],
  providers: [TerrainMode],
  templateUrl: './planet-task.component.html',
  styleUrl: './planet-task.component.scss'
})
export class PlanetTaskComponent implements AfterViewInit, OnDestroy {
  @ViewChild('canvas') private canvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('mapBox') private mapBox!: ElementRef<HTMLElement>;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly service = inject(PlanetConfigService);
  private readonly view = new PlanetMapView();
  readonly terrain = inject(TerrainMode);

  readonly layers = REGION_LAYERS;
  readonly restarts = RESTARTS;
  readonly planets = signal<PlanetServerInfo[]>([]);
  readonly planet = signal<PlanetServerInfo | null>(null);
  readonly busy = signal('');
  /** What is edited on the map: quests, bots and regions, or the ground and the objects on it */
  readonly mode = signal<'content' | 'terrain'>('content');
  readonly message = signal<{ text: string, error: boolean } | null>(null);
  readonly level = signal<number | null>(null);
  readonly showRoute = signal(true);
  readonly visible = signal<Record<RegionLayer, boolean>>({start: true, resource: false, box: false, bot: true, quest: true});
  readonly hoverPoint = signal<Point | null>(null);
  readonly dragging = signal(false);

  private readonly data = signal<PlanetData | null>(null);
  /** As read from the server */
  private readonly original = signal<ServerGameEngineConfig | null>(null);
  readonly draft = signal<ServerGameEngineConfig | null>(null);
  /** How to take back each edit, of the content and of the terrain */
  readonly undoStack = signal<(() => void)[]>([]);
  readonly restartsDue = signal<EditableLayer[]>([]);

  private readonly features = computed(() => this.draft() ? collectRegionFeatures(this.draft()!, this.data()!.levelNumbers) : []);
  private readonly route = computed(() => this.draft() ? collectQuestRoute(this.draft()!, this.data()!.levelNumbers, this.data()!.itemTypeNames) : []);
  readonly changes = computed(() => this.draft()
    ? changesOf(this.original()!, this.draft()!, id => String(this.data()!.levelNumbers.get(id!) ?? '?')) : []);
  readonly unsaved = computed(() => [...this.changes().map(c => c.name), ...this.terrain.changes()].join(', '));

  /** By key: the objects are made anew with every edit */
  readonly selected = signal<{ layer: RegionLayer, id: number | null } | null>(null);
  readonly selectedStep = computed(() => this.selected()?.layer === 'quest'
    ? this.route().find(s => s.quest.id === this.selected()!.id) ?? null : null);
  readonly selectedBot = computed(() => this.selected()?.layer === 'bot' && this.draft()
    ? findBot(this.draft()!, this.selected()!.id!) : null);
  readonly selectedRegion = computed(() => this.selected() && this.draft()
    ? findRegion(this.draft()!, this.selected()!.layer, this.selected()!.id) : null);
  /** The region on the map; a bot without a place has none */
  readonly selectedFeature = computed(() => this.selected() && this.selected()!.layer !== 'quest'
    ? this.findFeature(this.selected()!) : null);
  private readonly underKeys = signal<{ layer: RegionLayer, id: number | null }[]>([]);
  readonly underPoint = computed(() => this.underKeys().map(k => this.findFeature(k)).filter((f): f is RegionFeature => !!f));
  /** The form of the selected quest, bot or region is open */
  readonly formOpen = signal(false);
  /** The place whose corners are on the map */
  readonly mapEdit = signal<PlaceRef | null>(null);
  /** The ground of the selected bot is painted with this */
  readonly brush = signal<GroundBrush | null>(null);
  /** Over how many days, 0 for not shown: the server scans its history for them */
  readonly passRateDays = signal(0);
  private readonly passRates = signal<Map<number, QuestPassRate>>(new Map());
  readonly listTab = signal<'quests' | 'bots' | 'regions'>('quests');

  readonly steps = computed(() => this.route().filter(s => this.level() === null || s.level === this.level()));
  /** All groups of quests, also the empty ones, by level */
  private readonly groups = computed(() => (this.draft()?.serverLevelQuestConfigs ?? [])
    .map(group => ({group, level: this.data()!.levelNumbers.get(group.minimalLevelId!) ?? 0}))
    .sort((a, b) => a.level - b.level));
  readonly shownGroups = computed(() => this.groups()
    .filter(g => this.level() === null || g.level === this.level())
    .map(g => ({...g, steps: this.route().filter(s => g.group.questConfigs.some(q => q.id === s.quest.id))})));
  readonly levels = computed(() => {
    const counts = new Map<number, number>();
    this.groups().forEach(g => counts.set(g.level, (counts.get(g.level) ?? 0) + g.group.questConfigs.length));
    return [...counts].map(([level, count]) => ({level, count}));
  });
  /** The levels that have no quests on this planet */
  readonly freeLevels = computed(() => [...this.data()?.levelNumbers ?? []]
    .filter(([id]) => !this.draft()?.serverLevelQuestConfigs.some(g => g.minimalLevelId === id))
    .sort((a, b) => a[1] - b[1])
    .map(([id, number]) => ({id, number})));
  readonly itemTypes = computed<Option[]>(() => byName([...this.data()?.itemTypeNames ?? []].map(([id, name]) => ({id, name}))));
  readonly bots = computed(() => [...this.draft()?.botConfigs ?? []].sort((a, b) => (a.internalName ?? '').localeCompare(b.internalName ?? '')));
  readonly botOptions = computed<Option[]>(() => this.bots().map(b => ({id: b.id, name: b.internalName})));
  readonly startRegions = computed<Option[]>(() => (this.draft()?.startRegionConfigs ?? [])
    // A new one has no id yet that a quest could be saved with
    .filter(r => r.id! > 0).map(r => ({id: r.id!, name: r.internalName})));

  readonly regionLists = computed(() => REGION_KINDS.map(layer => ({
    layer, label: this.labelOf(layer), regions: this.draft()
      ? listOf(this.draft()!, layer).map(r => findRegion(this.draft()!, layer, r.id)!)
        .sort((a, b) => (a.entry.internalName ?? '').localeCompare(b.entry.internalName ?? '')) : []
  })));
  readonly levelOptions = computed<Option[]>(() => [...this.data()?.levelNumbers ?? []].sort((a, b) => a[1] - b[1]).map(([id, number]) => ({id, name: `Level ${number}`})));
  readonly resourceTypes = computed<Option[]>(() => byName([...this.data()?.resourceTypeNames ?? []].map(([id, name]) => ({id, name}))));
  readonly boxTypes = computed<Option[]>(() => byName([...this.data()?.boxTypeNames ?? []].map(([id, name]) => ({id, name}))));

  private minimap: HTMLImageElement | HTMLCanvasElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private frame = 0;
  private offGrid = false;
  private destroyed = false;
  private fitPending = true;
  private drag: {
    x: number, y: number, startX: number, startY: number, moved: boolean,
    /** What is moved: the map, a corner (its index), the middle or the edge of a circle, or the whole shape */
    what: 'map' | 'center' | 'radius' | 'shape' | 'paint' | 'erase' | 'terrain' | number,
    before: ServerGameEngineConfig
  } | null = null;

  constructor() {
    // Everything draw() reads: one redraw per frame, however much of it changes
    effect(() => {
      this.features();
      this.route();
      this.level();
      this.visible();
      this.showRoute();
      this.selected();
      this.mapEdit();
      this.brush();
      this.mode();
      this.terrain.track();
      this.requestDraw();
    });
  }

  ngAfterViewInit(): void {
    this.resizeObserver = new ResizeObserver(() => {
      const box = this.mapBox.nativeElement;
      const canvas = this.canvasRef.nativeElement;
      const ratio = window.devicePixelRatio || 1;
      this.view.width = Math.max(1, box.clientWidth);
      this.view.height = Math.max(1, box.clientHeight);
      canvas.width = Math.round(this.view.width * ratio);
      canvas.height = Math.round(this.view.height * ratio);
      this.requestDraw();
    });
    this.resizeObserver.observe(this.mapBox.nativeElement);
    void this.start();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.resizeObserver?.disconnect();
    cancelAnimationFrame(this.frame);
  }

  // ===== Loading =====

  private async start(): Promise<void> {
    await this.run('Loading planets…', async () => {
      const planets = await this.service.planets();
      this.planets.set(planets);
      if (planets.length > 0) {
        await this.loadPlanet(planets[0]);
      }
    });
  }

  onPlanet(planet: PlanetServerInfo): void {
    const previous = this.planet();
    if (!this.confirmDiscard()) {
      // The select already shows the new planet: put the old one back
      this.planet.set(null);
      setTimeout(() => this.planet.set(previous));
      return;
    }
    this.fitPending = true;
    void this.run('Loading the planet…', () => this.loadPlanet(planet));
  }

  reload(): void {
    const planet = this.planet();
    if (!planet) {
      void this.start();
    } else if (this.confirmDiscard()) {
      void this.run('Loading the planet…', async () => {
        await this.loadPlanet(planet);
        await this.loadPassRates(planet);
      });
    }
  }

  onPassRateDays(event: Event): void {
    const planet = this.planet();
    this.passRateDays.set(Number((event.target as HTMLSelectElement).value));
    this.passRates.set(new Map());
    if (planet) {
      void this.run('Loading the pass rates…', () => this.loadPassRates(planet));
    }
  }

  /** Of the quests of both planets: the history is shared */
  private async loadPassRates(planet: PlanetServerInfo): Promise<void> {
    if (this.passRateDays() > 0) {
      const rates = await this.service.passRates(planet, this.passRateDays());
      this.passRates.set(new Map(rates.map(r => [r.questId, r])));
    }
  }

  passRate(quest: QuestConfig): { percent: number, text: string, few: boolean, low: boolean } | null {
    const rate = this.passRates().get(quest.id);
    if (!rate) {
      return null;
    }
    const percent = Math.round(rate.passed / rate.started * 100);
    const few = rate.started < FEW_PLAYERS;
    const median = rate.medianSeconds === null ? '' : `, half of them within ${duration(rate.medianSeconds)}`;
    return {percent, few, low: !few && percent < 85, text: `${rate.passed} of ${rate.started} players${median}`};
  }

  private async loadPlanet(planet: PlanetServerInfo): Promise<void> {
    const data = await this.service.load(planet);
    if (this.destroyed) {
      return;
    }
    const samePlanet = this.planet()?.planetId === planet.planetId;
    const selected = samePlanet ? this.selected() : null;
    const name = this.selectedRegion()?.entry.internalName;
    const group = selected?.layer === 'quest' && selected.id! < 0 ? questGroup(this.draft()!, selected.id!) : null;
    const index = group?.questConfigs.findIndex(q => q.id === selected!.id) ?? -1;
    if (this.mode() === 'terrain') {
      await this.terrain.load(planet);
    } else {
      this.terrain.unload();
    }
    if (this.destroyed) {
      return;
    }
    if (!samePlanet) {
      this.restartsDue.set([]);
      this.loadMinimap(planet.planetId);
      this.formOpen.set(false);
    }
    this.planet.set(planet);
    this.data.set(data);
    this.original.set(data.config);
    this.draft.set(data.config);
    this.mapEdit.set(null);
    this.brush.set(null);
    this.undoStack.set([]);
    this.underKeys.set([]);
    if (selected?.layer === 'resource' || selected?.layer === 'box' || selected?.layer === 'start') {
      // Resource and box regions get a new id with every save and a new start region has one now: the name has to do as well
      const regions = listOf(data.config, selected.layer);
      const now = regions.find(r => r.id === selected.id) ?? regions.find(r => r.internalName === name);
      this.selected.set(now ? {layer: selected.layer, id: now.id} : null);
    } else if (group) {
      // A new quest has got its id
      const quest = data.config.serverLevelQuestConfigs.find(g => g.minimalLevelId === group.minimalLevelId)?.questConfigs[index];
      this.selected.set(quest ? {layer: 'quest', id: quest.id} : null);
    } else {
      this.selected.set(selected);
    }
    this.dropLostSelection();
    if (this.level() !== null && !this.levels().some(l => l.level === this.level())) {
      this.level.set(null);
    }
    if (this.fitPending) {
      this.fitPending = false;
      this.fitLevel();
    }
  }

  private loadMinimap(planetId: number): void {
    const image = new Image();
    image.onload = () => this.requestDraw();
    image.src = getMiniMapPlanetUrl(planetId);
    this.minimap = image;
  }

  setMode(mode: 'content' | 'terrain'): void {
    const planet = this.planet();
    if (this.busy() || mode === this.mode()) {
      return;
    }
    this.closeForm();
    this.mode.set(mode);
    if (mode === 'terrain' && planet && !this.terrain.isLoaded(planet)) {
      void this.run('Loading the terrain…', () => this.terrain.load(planet));
    }
  }

  /** Runs one action at a time and shows what went wrong */
  async run(text: string, action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(text);
    this.message.set(null);
    try {
      await action();
    } catch (e: any) {
      console.warn('[Studio] planet', e);
      const text = e?.status === 401 || e?.status === 403 ? 'Not allowed: log in as admin at the top right, then press Reload.'
        : e?.message ?? String(e);
      this.message.set({text, error: true});
    } finally {
      this.busy.set('');
    }
  }

  // ===== Saving =====

  save(): void {
    const planet = this.planet();
    const changes = this.changes();
    if (!planet || !this.unsaved()) {
      return;
    }
    const {errors, warnings} = problemsOf(this.original()!, this.draft()!, changes);
    if (errors.length > 0) {
      this.message.set({text: `Not saved. ${errors.join('; ')}`, error: true});
      return;
    }
    const deleted = changes.filter(c => c.name.endsWith('(deleted)')).map(c => c.name);
    const questions = [...deleted, ...warnings];
    if (questions.length > 0 && !window.confirm(`Save with this?\n\n${questions.join('\n')}`)) {
      return;
    }
    this.mapEdit.set(null);
    this.brush.set(null);
    void this.run('Saving…', async () => {
      const has = (layer: RegionLayer) => changes.some(c => c.layer === layer);
      for (const layer of ['resource', 'box'] as const) {
        if (has(layer)) {
          await this.saveList(planet, layer, this.draft()!);
        }
      }
      // Quests can name new bots, and a bot or a start region can only go once no quest names it: the deleted ones last
      const goneStarts = this.original()!.startRegionConfigs.filter(r => !findRegion(this.draft()!, 'start', r.id));
      if (changes.some(c => c.layer === 'start' && !goneStarts.some(r => r.id === c.id))) {
        await this.saveList(planet, 'start', {...this.draft()!, startRegionConfigs: [...this.draft()!.startRegionConfigs, ...goneStarts]});
      }
      const gone = this.original()!.botConfigs.filter(b => !findBot(this.draft()!, b.id));
      if (changes.some(c => c.layer === 'bot' && !gone.some(b => b.id === c.id))) {
        await this.saveList(planet, 'bot', {...this.draft()!, botConfigs: [...this.draft()!.botConfigs, ...gone]});
      }
      if (has('quest')) {
        await this.saveQuests(planet);
      }
      if (gone.length > 0) {
        await this.saveList(planet, 'bot', this.draft()!);
      }
      if (goneStarts.length > 0) {
        await this.saveList(planet, 'start', this.draft()!);
      }
      if (await this.saveTerrain(planet) && changes.length === 0) {
        return;
      }
      await this.loadPlanet(planet);
      if (has('quest')) {
        this.message.set({text: 'Quests saved. They hold for everybody who gets them from now on; who is on one keeps the old version.', error: false});
      }
    });
  }

  /** Returns false if there was nothing to save. What is saved can not be undone any more: the objects have new ids. */
  private async saveTerrain(planet: PlanetServerInfo): Promise<boolean> {
    const objects = this.terrain.objectsChanged(), ground = this.terrain.changedTiles().length > 0;
    const saved = (text: string) => {
      this.undoStack.set([]);
      this.restartsDue.update(due => due.includes('start') ? due : [...due, 'start']);
      this.message.set({text, error: false});
    };
    if (objects) {
      await this.terrain.saveObjects(planet);
      saved('The terrain objects are saved.');
    }
    if (ground) {
      await this.terrain.saveHeights(planet);
      saved('The ground is saved. Restart soon: who starts the game now gets the new ground already, the server still has the old one.');
      await this.saveMiniMap(planet);
    }
    return objects || ground;
  }

  private async saveMiniMap(planet: PlanetServerInfo): Promise<void> {
    try {
      this.minimap = await this.terrain.saveMiniMap(planet);
      this.requestDraw();
    } catch (e) {
      console.warn('[Studio] planet minimap', e);
      throw new Error('The minimap could not be saved. Draw it again in Terrain, Ground.');
    }
  }

  updateMiniMap(): void {
    void this.run('Drawing the minimap…', async () => {
      await this.saveMiniMap(this.planet()!);
      this.message.set({text: 'The minimap is saved.', error: false});
    });
  }

  /** What is saved counts as read, even if the next list fails */
  private async saveList(planet: PlanetServerInfo, layer: EditableLayer, draft: ServerGameEngineConfig): Promise<void> {
    const ids = await this.service.saveList(planet, layer, this.original()!, draft);
    this.undoStack.set([]);
    const saved = replaceBotIds(draft, ids);
    if (ids.size > 0) {
      this.draft.update(d => replaceBotIds(d!, ids));
      this.selected.update(s => s?.layer === 'bot' ? {layer: 'bot', id: ids.get(s.id!) ?? s.id} : s);
    }
    const list = ({start: 'startRegionConfigs', resource: 'resourceRegionConfigs', box: 'boxRegionConfigs', bot: 'botConfigs'} as const)[layer];
    this.original.update(o => ({...o!, [list]: saved[list]}));
    this.restartsDue.update(due => due.includes(layer) ? due : [...due, layer]);
  }

  private async saveQuests(planet: PlanetServerInfo): Promise<void> {
    const draft = this.draft()!;
    try {
      await this.service.saveQuests(planet, this.original()!, draft);
    } catch (e: any) {
      if (e?.status === 500 && this.original()!.serverLevelQuestConfigs.some(g => g.questConfigs.some(q => !findQuest(draft, q.id)))) {
        throw new Error('The server refused the quests. A quest that players have or have passed can not be deleted: undo that.');
      }
      throw e;
    }
    this.undoStack.set([]);
    this.original.update(o => ({...o!, serverLevelQuestConfigs: draft.serverLevelQuestConfigs}));
  }

  restart(layer: EditableLayer): void {
    const planet = this.planet();
    const {label, warning} = RESTARTS[layer];
    if (!planet || (warning && !window.confirm(`${label} on ${planet.name}?\n${warning}`))) {
      return;
    }
    void this.run(`${label}…`, async () => {
      await this.service.restart(planet, layer);
      this.restartsDue.update(due => due.filter(d => d !== layer));
      this.message.set({text: `${label}: done on ${planet.name}`, error: false});
    });
  }

  undo(): void {
    const last = this.undoStack().at(-1);
    if (last && !this.busy()) {
      this.undoStack.update(stack => stack.slice(0, -1));
      last();
    }
  }

  /** One step for undo */
  private change(edit: (draft: ServerGameEngineConfig) => ServerGameEngineConfig): void {
    const before = this.draft();
    if (!before || this.busy()) {
      return;
    }
    const after = edit(before);
    if (after !== before) {
      this.rememberDraft(before);
      this.draft.set(after);
      this.dropLostSelection();
    }
  }

  private rememberDraft(before: ServerGameEngineConfig): void {
    this.remember(() => {
      this.draft.set(before);
      this.dropLostSelection();
    });
  }

  remember(undo: () => void): void {
    this.undoStack.update(stack => [...stack, undo]);
    this.message.set(null);
  }

  /** What was selected or edited on the map can be gone after an edit, an undo or a reload */
  private dropLostSelection(): void {
    const draft = this.draft()!;
    const selected = this.selected();
    if (selected && !this.selectedStep() && !this.selectedBot() && !this.selectedRegion()) {
      this.selected.set(null);
      this.formOpen.set(false);
      this.brush.set(null);
    }
    if (this.mapEdit() && !getPlace(draft, this.mapEdit()!)) {
      this.mapEdit.set(null);
    }
  }

  // ===== Editing =====

  editSelectedQuest(edit: (quest: QuestConfig) => void): void {
    this.change(d => editQuest(d, this.selected()!.id!, edit));
  }

  editSelectedBot(edit: (bot: BotConfig) => void): void {
    this.change(d => editBot(d, this.selected()!.id!, edit));
  }

  /** Behind the selected quest if that is in the group */
  addQuestTo(group: ServerLevelQuestConfig): void {
    const behind = this.selectedStep()?.quest.id;
    this.openNew('quest', (d, id) => addQuest(d, group.id, newQuestConfig(id), behind));
  }

  copyQuest(quest: QuestConfig): void {
    this.openNew('quest', (d, id) => addQuest(d, questGroup(d, quest.id)!.id, {...structuredClone(quest), id}, quest.id));
  }

  removeQuest(quest: QuestConfig): void {
    this.change(d => deleteQuest(d, quest.id));
  }

  shiftQuest(quest: QuestConfig, by: number): void {
    this.change(d => shiftQuest(d, quest.id, by));
  }

  canShift(quest: QuestConfig, by: number): boolean {
    return !!this.draft() && shiftQuest(this.draft()!, quest.id, by) !== this.draft();
  }

  addLevel(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const levelId = Number(select.value);
    select.value = '';
    const number = this.data()!.levelNumbers.get(levelId);
    this.change(d => ({
      ...d, serverLevelQuestConfigs: [...d.serverLevelQuestConfigs,
        {id: newId(d), internalName: `Level ${number}`, minimalLevelId: levelId, questConfigs: []}]
    }));
  }

  removeLevel(group: ServerLevelQuestConfig): void {
    this.change(d => ({...d, serverLevelQuestConfigs: d.serverLevelQuestConfigs.filter(g => g.id !== group.id)}));
    if (this.level() !== null && !this.levels().some(l => l.level === this.level())) {
      this.level.set(null);
    }
  }

  addBot(): void {
    this.openNew('bot', (d, id) => ({...d, botConfigs: [...d.botConfigs, {...newBotConfig(id), type: BotType.OUTPOST}]}));
  }

  /** The copy stands where the bot stands: it is to be moved on the map */
  copyBot(bot: BotConfig): void {
    this.openNew('bot', (d, id) => ({
      ...d, botConfigs: [...d.botConfigs, {...structuredClone(bot), id, internalName: `${bot.internalName} copy`}]
    }));
  }

  removeBot(bot: BotConfig): void {
    const quests = questsOfBot(this.draft()!, bot.id);
    if (quests.length > 0) {
      this.message.set({text: `${bot.internalName} is named by quest ${quests.map(q => q.id).join(', ')}: take it out there first.`, error: true});
      return;
    }
    this.change(d => ({...d, botConfigs: d.botConfigs.filter(b => b.id !== bot.id)}));
  }

  editSelectedRegion(edit: (region: any) => void): void {
    const region = this.selectedRegion()!;
    this.change(d => editRegion(d, region.layer, region.entry.id!, edit));
  }

  addRegion(layer: RegionKind): void {
    this.openNew(layer, (d, id) => addRegion(d, layer, newRegion(layer, id)));
    this.visible.update(v => ({...v, [layer]: true}));
  }

  /** The copy lies where the region lies: it is to be moved on the map */
  copyRegion(region: RegionRef): void {
    this.openNew(region.layer, (d, id) => addRegion(d, region.layer, {...structuredClone(region.entry), id, internalName: `${region.entry.internalName} copy`}));
  }

  removeRegion(region: RegionRef): void {
    const quests = region.layer === 'start' ? questsOfStartRegion(this.draft()!, region.entry.id!) : [];
    if (quests.length > 0) {
      this.message.set({text: `${region.entry.internalName} is named by quest ${quests.map(q => q.id).join(', ')}: take it out there first.`, error: true});
      return;
    }
    this.change(d => deleteRegion(d, region.layer, region.entry.id!));
  }

  private openNew(layer: 'quest' | 'bot' | RegionKind, add: (draft: ServerGameEngineConfig, id: number) => ServerGameEngineConfig): void {
    if (!this.draft() || this.busy()) {
      return;
    }
    const id = newId(this.draft()!);
    this.change(d => add(d, id));
    this.mapEdit.set(null);
    this.brush.set(null);
    this.selected.set({layer, id});
    this.formOpen.set(true);
  }

  // ===== Places =====

  isMapEdit(ref: PlaceRef): boolean {
    return samePlace(this.mapEdit(), ref);
  }

  toggleMapEdit(ref: PlaceRef): void {
    if (this.isMapEdit(ref)) {
      this.mapEdit.set(null);
      return;
    }
    this.brush.set(null);
    this.mapEdit.set(ref);
    const center = placeCenter(this.editedPlace());
    if (center && !this.view.shows(center, 40)) {
      this.view.centerOn(center);
    }
    this.requestDraw();
  }

  /** A new place in the middle of what the map shows; of a unit in the middle of its realm */
  createPlace(ref: PlaceRef, kind: 'circle' | 'polygon'): void {
    const draft = this.draft()!;
    const origin = originOf(draft, ref);
    const bot = ref.layer === 'bot' ? findBot(draft, ref.id) : null;
    const inBot = ref.item !== undefined || (bot?.type === BotType.REGION && ref.field === 'realm');
    const middle = this.view.toGame({x: (this.view.width + LAYERS_WIDTH) / 2, y: this.view.height / 2});
    const center = round(inBot ? (ref.item !== undefined && placeCenter(bot?.realm)) || {x: middle.x - origin.x, y: middle.y - origin.y}
      : {x: middle.x - origin.x, y: middle.y - origin.y});
    const at = inBot && bot?.type === BotType.REGION && !bot.realm ? {x: 0, y: 0} : center;
    const half = inBot ? 10 : Math.max(5, Math.round(60 / this.view.scale));
    const place: PlaceConfig = kind === 'circle'
      // A unit spawns at the point, without a radius
      ? {position: at, radius: ref.field === 'place' ? null : half, polygon2D: null}
      : {
        position: null, radius: null, polygon2D: {
          corners: [{x: at.x - half, y: at.y - half}, {x: at.x + half, y: at.y - half}, {x: at.x + half, y: at.y + half}, {x: at.x - half, y: at.y + half}],
          lines: []
        }
      };
    this.change(d => setPlace(d, ref, place));
    this.mapEdit.set(null);
    this.toggleMapEdit(ref);
  }

  /** The place that is edited, in map coordinates */
  private editedPlace(): PlaceConfig | null {
    const ref = this.mapEdit();
    const draft = this.draft();
    const place = ref && draft ? getPlace(draft, ref) : null;
    return place && toMap(place, originOf(draft!, ref!));
  }

  setBrush(brush: GroundBrush | null): void {
    this.mapEdit.set(null);
    this.brush.set(brush);
    const center = placeCenter(this.selectedFeature()?.place) ?? this.selectedBot()?.groundBoxPositions?.[0];
    if (brush && center && !this.view.shows(center, 40)) {
      this.view.centerOn(center);
    }
  }

  mapHint(): string {
    if (this.mode() === 'terrain') {
      return this.terrain.map() ? this.terrain.hint() : '';
    }
    const tool = this.brush()?.tool;
    return !tool ? this.mapEditHint()
      : `${tool === 'erase' ? 'Drag to erase boxes and slopes.' : `Drag to paint ${tool === 'box' ? 'boxes' : 'slopes'}, the right button erases. Alt leaves the grid.`} Shift+drag moves the map.`;
  }

  private mapEditHint(): string {
    const place = this.editedPlace();
    if (!place) {
      return '';
    }
    const ref = this.mapEdit()!;
    const bot = ref.layer === 'bot' ? findBot(this.draft()!, ref.id) : null;
    const all = ref.field === 'realm' && bot?.type !== BotType.REGION ? 'the whole bot' : 'all of it';
    return place.polygon2D
      ? `Drag a corner, double-click an edge for a new one, Alt+click a corner to remove it. Shift+drag moves ${all}. ${place.polygon2D.corners.length} corners.`
      : `Drag the middle${place.radius ? ' or the edge' : ''}. Shift+drag moves ${all}.`;
  }

  mapEditCrossings(): number {
    const corners = this.editedPlace()?.polygon2D?.corners;
    return corners ? selfIntersections(corners) : 0;
  }

  /** True if nothing would be lost, or the user lets it go */
  confirmDiscard(): boolean {
    return !this.unsaved() || window.confirm(`Discard the unsaved changes of ${this.unsaved()}?`);
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.unsaved()) {
      event.preventDefault();
    }
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    const inField = /^(INPUT|SELECT|TEXTAREA)$/.test((event.target as HTMLElement)?.tagName ?? '')
      && (event.target as HTMLInputElement).type !== 'checkbox';
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z' && !inField && !this.drag) {
      event.preventDefault();
      this.undo();
    }
    if (this.mode() === 'terrain' && !inField && !this.drag && !this.busy()) {
      if (event.key === 'Delete') {
        const undo = this.terrain.deleteSelected();
        if (undo) {
          this.remember(undo);
        }
      } else if (event.key === '[' || event.key === ']') {
        this.terrain.resizeBrush(event.key === ']' ? 1.15 : 1 / 1.15);
      }
    }
  }

  // ===== Selection =====

  onLevel(level: number | null): void {
    this.level.set(level);
    if (level !== null && this.selectedStep() && this.selectedStep()!.level !== level) {
      this.select(null);
    }
    this.fitLevel();
  }

  selectStep(step: QuestStep): void {
    if (this.level() !== null && this.level() !== step.level) {
      this.level.set(step.level);
      this.fitLevel();
    }
    this.select({layer: 'quest', id: step.quest.id});
    this.listTab.set('quests');
    this.underKeys.set([]);
    if (step.position && !this.view.shows(step.position, 40)) {
      this.view.centerOn(step.position);
      this.requestDraw();
    }
    this.scrollTo(`[data-quest="${step.quest.id}"]`);
  }

  selectFeature(feature: RegionFeature): void {
    const step = feature.layer === 'quest' ? this.route().find(s => s.quest.id === feature.id) : null;
    if (step) {
      this.selectStep(step);
    } else {
      this.select({layer: feature.layer, id: feature.id});
      if (this.selectedRegion()) {
        this.listTab.set('regions');
        this.scrollTo(`[data-region="${feature.layer}${feature.id}"]`);
      }
    }
  }

  selectRegion(region: RegionRef): void {
    this.underKeys.set([]);
    this.visible.update(v => ({...v, [region.layer]: true}));
    this.select({layer: region.layer, id: region.entry.id});
    this.centerSelected();
  }

  /** What the list and the details say of a region */
  regionText(region: RegionRef): string {
    const data = this.data()!;
    if (region.start) {
      const level = data.levelNumbers.get(region.start.minimalLevelId!);
      return level === undefined ? 'no level' : `from level ${level}`;
    }
    return region.resource ? `${region.resource.count} ${data.resourceTypeNames.get(region.resource.resourceItemTypeId!) ?? 'no resource'}`
      : `${region.box!.count} ${data.boxTypeNames.get(region.box!.boxItemTypeId!) ?? 'no box'}, every ${region.box!.minInterval} to ${region.box!.maxInterval} s`;
  }

  private centerSelected(): void {
    const center = placeCenter(this.selectedFeature()?.place);
    if (center && !this.view.shows(center, 40)) {
      this.view.centerOn(center);
    }
  }

  private scrollTo(selector: string): void {
    setTimeout(() => this.host.nativeElement.querySelector(selector)?.scrollIntoView({block: 'nearest'}));
  }

  selectBot(botId: number): void {
    this.underKeys.set([]);
    this.visible.update(v => ({...v, bot: true}));
    this.listTab.set('bots');
    this.select({layer: 'bot', id: botId});
    this.centerSelected();
    this.scrollTo(`[data-bot="${botId}"]`);
  }

  private select(key: { layer: RegionLayer, id: number | null } | null): void {
    const now = this.selected();
    if (now?.layer !== key?.layer || now?.id !== key?.id) {
      this.closeForm();
    }
    this.selected.set(key);
  }

  private findFeature(key: { layer: RegionLayer, id: number | null }): RegionFeature | null {
    return this.features().find(f => f.layer === key.layer && f.id === key.id) ?? null;
  }

  closeForm(): void {
    this.formOpen.set(false);
    this.mapEdit.set(null);
    this.brush.set(null);
  }

  canStep(by: number): boolean {
    return !!this.route()[this.route().indexOf(this.selectedStep()!) + by];
  }

  stepBy(by: number): void {
    const step = this.route()[this.route().indexOf(this.selectedStep()!) + by];
    if (step) {
      this.selectStep(step);
    }
  }

  toggleRoute(): void {
    this.showRoute.update(v => !v);
  }

  toggleLayer(layer: RegionLayer): void {
    this.visible.update(v => ({...v, [layer]: !v[layer]}));
  }

  // ===== Texts =====

  colorOf(layer: RegionLayer): string {
    return REGION_LAYERS.find(l => l.layer === layer)!.color;
  }

  labelOf(layer: RegionLayer): string {
    return REGION_LAYERS.find(l => l.layer === layer)!.label;
  }

  botsOf(step: QuestStep): BotConfig[] {
    return (this.draft()?.botConfigs ?? []).filter(b => step.botIds.includes(b.id));
  }

  questsOfRegion(region: RegionRef): QuestStep[] {
    return region.start ? this.route().filter(s => s.quest.conditionConfig?.comparisonConfig?.startRegionId === region.start!.id) : [];
  }

  questsOfBot(bot: BotConfig): QuestStep[] {
    return this.route().filter(s => s.botIds.includes(bot.id));
  }

  /** What the bot builds at first, e.g. "1 Builder, 3 Hydra (+1 rage state)" */
  botText(bot: BotConfig): string {
    const states = bot.botEnragementStateConfigs ?? [];
    const items = (states[0]?.botItems ?? []).map(i => `${i.count} ${this.data()?.itemTypeNames.get(i.baseItemTypeId!) ?? '?'}`);
    const more = states.length > 1 ? ` (+${states.length - 1} rage state${states.length > 2 ? 's' : ''})` : '';
    return (items.join(', ') || 'no units') + more;
  }

  // ===== Pointer =====

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    if (event.ctrlKey && this.mode() === 'terrain') {
      this.terrain.resizeBrush(event.deltaY < 0 ? 1.15 : 1 / 1.15);
      return;
    }
    const size = this.data()?.size || 1000;
    this.view.zoom(Math.exp(-event.deltaY * 0.0018), this.pixel(event), Math.min(this.view.width, this.view.height) / size / 2);
    this.requestDraw();
  }

  onPointerDown(event: PointerEvent): void {
    const brush = this.brush();
    const inTerrain = this.mode() === 'terrain';
    if (this.drag || this.busy() || (event.button !== 0 && !((brush || inTerrain) && event.button === 2))) {
      return;
    }
    // A field that is being typed in gives its value first: it belongs to the draft before the drag
    (document.activeElement as HTMLElement | null)?.blur?.();
    const p = this.pixel(event);
    const ref = this.mapEdit();
    const place = this.editedPlace();
    let what: 'map' | 'center' | 'radius' | 'shape' | 'paint' | 'erase' | 'terrain' | number = 'map';
    if (inTerrain) {
      if (this.terrain.pointerDown(this.view.toGame(p), event, this.view.scale)) {
        what = 'terrain';
        this.requestDraw();
      } else if (event.button === 2) {
        return;
      }
    } else if (brush) {
      what = event.button === 2 ? 'erase' : event.shiftKey ? 'map' : 'paint';
    } else if (ref && place) {
      const corner = place.polygon2D ? nearestCorner(place.polygon2D.corners, this.view.toGame(p), HANDLE_PIXELS / this.view.scale) : null;
      if (corner !== null && event.altKey) {
        if (place.polygon2D!.corners.length > 3) {
          this.changeCorners(ref, corners => corners.splice(corner, 1));
        }
        return;
      }
      what = event.shiftKey ? 'shape' : corner ?? (place.polygon2D ? 'map' : this.circleHandle(place, p));
    }
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    this.drag = {x: p.x, y: p.y, startX: p.x, startY: p.y, moved: false, what, before: this.draft()!};
    if (what === 'paint' || what === 'erase') {
      this.paint(what, p, p, event.altKey);
    }
  }

  /** From one pointer position to the next without gaps. The whole stroke is one step for undo. */
  private paint(what: 'paint' | 'erase', from: Point, to: Point, offGrid: boolean): void {
    const {tool, up} = this.brush()!;
    const a = this.view.toGame(from);
    const b = this.view.toGame(to);
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (GROUND_BOX_LENGTH / 2)));
    let changed = false;
    const after = editBot(this.draft()!, this.selected()!.id!, bot => {
      for (let i = 0; i <= steps; i++) {
        const p = {x: a.x + (b.x - a.x) * i / steps, y: a.y + (b.y - a.y) * i / steps};
        changed = paintGround(bot, what === 'erase' ? 'erase' : tool, up, p, offGrid) || changed;
      }
    });
    if (changed) {
      this.draft.set(after);
    }
  }

  private circleHandle(place: PlaceConfig, p: Point): 'map' | 'center' | 'radius' {
    const center = this.view.toCanvas(place.position!);
    const distance = Math.hypot(center.x - p.x, center.y - p.y);
    if (distance <= HANDLE_PIXELS) {
      return 'center';
    }
    return place.radius && Math.abs(distance - place.radius * this.view.scale) <= HANDLE_PIXELS ? 'radius' : 'map';
  }

  private changeCorners(ref: PlaceRef, edit: (corners: Point[]) => void): void {
    this.change(d => {
      const place = getPlace(d, ref)!;
      const corners = place.polygon2D!.corners.map(c => ({...c}));
      edit(corners);
      return setPlace(d, ref, {...place, polygon2D: {corners, lines: []}});
    });
  }

  /** The draft before the drag, with what was dragged so far */
  private dragged(what: 'center' | 'radius' | 'shape' | number, before: ServerGameEngineConfig, p: Point, start: Point): ServerGameEngineConfig {
    const ref = this.mapEdit()!;
    if (what === 'shape') {
      const a = this.view.toGame(start);
      const b = this.view.toGame(p);
      return movePlaceRef(before, ref, Math.round(b.x - a.x), Math.round(b.y - a.y));
    }
    const place = getPlace(before, ref)!;
    const origin = originOf(before, ref);
    const game = this.view.toGame(p);
    const at = round({x: game.x - origin.x, y: game.y - origin.y});
    switch (what) {
      case 'center':
        return setPlace(before, ref, {...place, position: at});
      case 'radius':
        return setPlace(before, ref, {...place, radius: Math.max(1, Math.round(Math.hypot(at.x - place.position!.x, at.y - place.position!.y)))});
      default:
        return setPlace(before, ref, {...place, polygon2D: {corners: place.polygon2D!.corners.map((c, i) => i === what ? at : c), lines: []}});
    }
  }

  onPointerMove(event: PointerEvent): void {
    const p = this.pixel(event);
    this.hoverPoint.set(this.view.toGame(p));
    const drag = this.drag;
    if (this.brush() || this.mode() === 'terrain') {
      this.offGrid = event.altKey;
      this.requestDraw();
    }
    if (!drag) {
      return;
    }
    if (drag.what === 'paint' || drag.what === 'erase') {
      this.paint(drag.what, drag, p, event.altKey);
      drag.x = p.x;
      drag.y = p.y;
      return;
    }
    if (drag.what === 'terrain' && (drag.moved || this.terrain.tool() !== 'select')) {
      this.terrain.pointerMove(this.view.toGame(p));
      return;
    }
    if (!drag.moved && Math.hypot(p.x - drag.startX, p.y - drag.startY) < 4) {
      return;
    }
    drag.moved = true;
    if (drag.what === 'terrain') {
      this.terrain.pointerMove(this.view.toGame(p));
    } else if (drag.what !== 'map') {
      this.draft.set(this.dragged(drag.what, drag.before, p, {x: drag.startX, y: drag.startY}));
    } else {
      this.dragging.set(true);
      this.view.moveBy(p.x - drag.x, p.y - drag.y);
      this.requestDraw();
    }
    drag.x = p.x;
    drag.y = p.y;
  }

  onPointerUp(event: PointerEvent): void {
    const drag = this.drag;
    this.drag = null;
    this.dragging.set(false);
    if (!drag) {
      return;
    }
    if (drag.what === 'terrain') {
      const undo = this.terrain.pointerUp();
      if (undo) {
        this.remember(undo);
      }
      this.requestDraw();
    } else if (drag.what !== 'map') {
      if (this.draft() !== drag.before) {
        this.rememberDraft(drag.before);
      }
    } else if (!drag.moved) {
      this.onClick(this.pixel(event));
    }
  }

  onPointerLeave(): void {
    this.hoverPoint.set(null);
    this.requestDraw();
  }

  onPointerCancel(): void {
    const drag = this.drag;
    this.drag = null;
    this.dragging.set(false);
    if (drag?.what === 'terrain') {
      this.terrain.pointerCancel();
    } else if (drag && drag.what !== 'map') {
      this.draft.set(drag.before);
    }
  }

  onDoubleClick(event: MouseEvent): void {
    const ref = this.mapEdit();
    const place = this.editedPlace();
    if (!ref || !place?.polygon2D || this.busy()) {
      return;
    }
    const corners = place.polygon2D.corners.map(c => ({...c}));
    const index = insertCornerOnNearestEdge(corners, round(this.view.toGame(this.pixel(event))), HANDLE_PIXELS / this.view.scale);
    if (index !== null) {
      const origin = originOf(this.draft()!, ref);
      this.changeCorners(ref, c => c.splice(index, 0, {x: corners[index].x - origin.x, y: corners[index].y - origin.y}));
    }
  }

  private onClick(p: Point): void {
    if (this.mode() === 'terrain') {
      if (this.terrain.tool() === 'select') {
        this.terrain.clearSelection();
      }
      return;
    }
    // While something is edited a click beside it must not take it away
    if (this.mapEdit() || this.formOpen()) {
      return;
    }
    const marker = this.markers().reverse().find(m => Math.hypot(m.at.x - p.x, m.at.y - p.y) <= MARKER_RADIUS);
    if (marker) {
      this.selectStep(marker.step);
      return;
    }
    const game = this.view.toGame(p);
    // The smallest first: a bot inside a start region is what was meant
    const hits = this.shownFeatures().filter(f => featureContains(f, game)).sort((a, b) => area(a) - area(b));
    this.underKeys.set(hits.map(f => ({layer: f.layer, id: f.id})));
    if (!hits[0]) {
      this.select(null);
    } else if (hits[0].layer === 'bot') {
      this.select({layer: 'bot', id: hits[0].id});
      this.listTab.set('bots');
    } else {
      this.selectFeature(hits[0]);
      this.underKeys.set(hits.map(f => ({layer: f.layer, id: f.id})));
    }
  }

  private pixel(event: MouseEvent): Point {
    const box = this.canvasRef.nativeElement.getBoundingClientRect();
    return {x: event.clientX - box.left, y: event.clientY - box.top};
  }

  // ===== Drawing =====

  fitPlanet(): void {
    const size = this.data()?.size || 1000;
    this.view.fit(0, 0, size, size, LAYERS_WIDTH);
    this.requestDraw();
  }

  /** The level's quests; for all levels every quest and region */
  fitLevel(): void {
    const level = this.level();
    const points = this.steps().map(s => s.position).filter((p): p is Point => !!p);
    const bounds = level === null ? featureBounds(this.features()) : null;
    if (bounds) {
      points.push({x: bounds.x1, y: bounds.y1}, {x: bounds.x2, y: bounds.y2});
    }
    if (points.length === 0) {
      this.fitPlanet();
      return;
    }
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const margin = 60;
    const marginX = Math.max(margin, (MIN_FIT - Math.max(...xs) + Math.min(...xs)) / 2);
    const marginY = Math.max(margin, (MIN_FIT - Math.max(...ys) + Math.min(...ys)) / 2);
    this.view.fit(Math.min(...xs) - marginX, Math.min(...ys) - marginY, Math.max(...xs) + marginX, Math.max(...ys) + marginY, LAYERS_WIDTH);
    this.requestDraw();
  }

  fitSelected(): void {
    const bounds = this.selectedFeature() && featureBounds([this.selectedFeature()!]);
    if (bounds) {
      const margin = Math.max(20, (bounds.x2 - bounds.x1) / 4);
      this.view.fit(bounds.x1 - margin, bounds.y1 - margin, bounds.x2 + margin, bounds.y2 + margin, LAYERS_WIDTH);
      this.requestDraw();
    }
  }

  private shownFeatures(): RegionFeature[] {
    const level = this.level();
    const levelStart = level !== null ? startRegionForLevel(this.features(), level) : null;
    const changes = this.changes();
    const edited = this.mapEdit();
    return this.features().filter(f => {
      if (f === this.selectedFeature() || (edited?.layer === f.layer && edited.id === f.id) || changes.some(c => c.layer === f.layer && c.id === f.id)) {
        return true;
      }
      if (!this.visible()[f.layer]) {
        return false;
      }
      if (level !== null && f.layer === 'start') {
        return f === levelStart;
      }
      if (level !== null && f.layer === 'quest') {
        return this.steps().some(s => s.quest.id === f.id);
      }
      return true;
    });
  }

  /** The quest markers in canvas pixels, pushed apart where several quests are at the same place */
  private markers(): { step: QuestStep, at: Point }[] {
    if (!this.showRoute()) {
      return [];
    }
    const markers: { step: QuestStep, at: Point }[] = [];
    for (const step of this.steps()) {
      // Over all levels the many steps at the base would only hide the way
      if (!step.position || (this.level() === null && step.kind === 'base' && step !== this.selectedStep())) {
        continue;
      }
      const at = this.view.toCanvas(step.position);
      while (markers.some(m => Math.hypot(m.at.x - at.x, m.at.y - at.y) < MARKER_RADIUS * 1.9)) {
        at.x += MARKER_RADIUS * 2;
      }
      markers.push({step, at});
    }
    return markers;
  }

  private requestDraw(): void {
    if (!this.frame && !this.destroyed) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.draw();
      });
    }
  }

  private draw(): void {
    const canvas = this.canvasRef?.nativeElement;
    const ctx = canvas?.getContext('2d');
    if (!ctx) {
      return;
    }
    const ratio = canvas.width / this.view.width;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#20242a';
    ctx.fillRect(0, 0, this.view.width, this.view.height);
    const size = this.data()?.size ?? 0;
    if (size && this.minimap && (!(this.minimap instanceof HTMLImageElement) || (this.minimap.complete && this.minimap.naturalWidth > 0))) {
      const topLeft = this.view.toCanvas({x: 0, y: size});
      ctx.drawImage(this.minimap, topLeft.x, topLeft.y, size * this.view.scale, size * this.view.scale);
    }
    const inTerrain = this.mode() === 'terrain';
    if (inTerrain) {
      if (!this.terrain.drawGround(ctx, this.view)) {
        this.requestDraw();
      }
      this.terrain.drawObjects(ctx, this.view);
    }
    const shown = this.shownFeatures();
    shown.forEach(f => this.drawFeature(ctx, f));
    if (this.showRoute()) {
      this.drawRoute(ctx);
    }
    // The selected first: a label that would cover one already there is left out
    const labels: LabelBox[] = [];
    [...shown].sort((a, b) => Number(this.isStrong(b)) - Number(this.isStrong(a))).forEach(f => this.drawLabel(ctx, f, labels));
    const bot = this.selectedBot();
    if (bot) {
      this.drawBotParts(ctx, bot);
    }
    this.drawEdited(ctx);
    this.drawBrush(ctx);
    this.markers().forEach(m => this.drawMarker(ctx, m.step, m.at));
    if (inTerrain) {
      this.terrain.drawTool(ctx, this.view, this.hoverPoint());
    }
  }

  /** Selected, or what the selected quest is about */
  private isStrong(feature: RegionFeature): boolean {
    const step = this.selectedStep();
    return feature === this.selectedFeature()
      || (feature.layer === 'bot' && !!step?.botIds.includes(feature.id!))
      || (feature.layer === 'quest' && step?.quest.id === feature.id);
  }

  private drawFeature(ctx: CanvasRenderingContext2D, feature: RegionFeature): void {
    const strong = this.isStrong(feature);
    ctx.beginPath();
    for (const polygon of feature.polygons) {
      this.path(ctx, polygon);
      ctx.closePath();
    }
    for (const circle of feature.circles) {
      const c = this.view.toCanvas(circle.center);
      const radius = Math.max(3, circle.radius * this.view.scale);
      ctx.moveTo(c.x + radius, c.y);
      ctx.arc(c.x, c.y, radius, 0, 2 * Math.PI);
    }
    ctx.fillStyle = ctx.strokeStyle = this.colorOf(feature.layer);
    ctx.globalAlpha = strong ? 0.35 : feature.layer === 'start' ? 0.06 : 0.16;
    ctx.fill('evenodd');
    ctx.globalAlpha = 1;
    ctx.lineWidth = strong ? 3 : 1.5;
    ctx.setLineDash(feature.layer === 'start' ? [10, 6] : []);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private path(ctx: CanvasRenderingContext2D, points: Point[]): void {
    points.forEach((point, i) => {
      const c = this.view.toCanvas(point);
      i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y);
    });
  }

  private drawRoute(ctx: CanvasRenderingContext2D): void {
    const level = this.level();
    const all = routeStops(this.route(), null);
    ctx.lineJoin = 'round';
    if (level !== null) {
      ctx.beginPath();
      this.path(ctx, all.map(s => s.position!));
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const own = level === null ? all : routeStops(this.route(), level);
    // The way of a level begins where the level before it ended
    const before = own.length > 0 ? all[all.indexOf(own[0]) - 1] : undefined;
    const points = [...(level !== null && before ? [before] : []), ...own].map(s => s.position!);
    ctx.beginPath();
    this.path(ctx, points);
    ctx.strokeStyle = ROUTE_COLOR;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = ROUTE_COLOR;
    for (let i = 1; i < points.length; i++) {
      const a = this.view.toCanvas(points[i - 1]);
      const b = this.view.toCanvas(points[i]);
      if (Math.hypot(b.x - a.x, b.y - a.y) > 60) {
        ctx.save();
        ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
        ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
        ctx.beginPath();
        ctx.moveTo(9, 0);
        ctx.lineTo(-6, -7);
        ctx.lineTo(-6, 7);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawMarker(ctx: CanvasRenderingContext2D, step: QuestStep, at: Point): void {
    const selected = step === this.selectedStep();
    const r = selected ? MARKER_RADIUS + 3 : MARKER_RADIUS;
    ctx.beginPath();
    if (step.kind === 'base') {
      ctx.rect(at.x - r, at.y - r, 2 * r, 2 * r);
    } else {
      ctx.arc(at.x, at.y, r, 0, 2 * Math.PI);
    }
    ctx.fillStyle = step.kind === 'base' ? '#0f86a0' : '#d8392d';
    ctx.fill();
    ctx.strokeStyle = selected ? '#fff' : step.kind === 'base' ? BASE_COLOR : 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = selected ? 3 : 1.5;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '600 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(this.level() === null ? step.level : step.number), at.x, at.y + 0.5);
  }

  private drawLabel(ctx: CanvasRenderingContext2D, feature: RegionFeature, taken: LabelBox[]): void {
    // The quest places have their markers
    if (feature.layer === 'quest') {
      return;
    }
    const bounds = featureBounds([feature])!;
    const width = (bounds.x2 - bounds.x1) * this.view.scale;
    const strong = this.isStrong(feature);
    if (width < 24 && !strong) {
      return;
    }
    const c = this.view.toCanvas({x: (bounds.x1 + bounds.x2) / 2, y: bounds.y2});
    const text = feature.layer === 'start' && feature.minimalLevel != null ? `${feature.name} (L${feature.minimalLevel}+)` : feature.name;
    ctx.font = `${strong ? '600 ' : ''}12px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    // Start regions are large: their name goes inside, under the upper edge
    const y = feature.layer === 'start' ? Math.max(c.y + 16, 16) : c.y - 6;
    // The red of the bots is hard to read on their own red area
    this.drawText(ctx, text, c.x, y, feature.layer === 'bot' ? '#ffd0d8' : this.colorOf(feature.layer), taken);
  }

  /** Left out if it would cover one that is there already */
  private drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, taken: LabelBox[]): void {
    const half = ctx.measureText(text).width / 2;
    const box: LabelBox = {x1: x - half, y1: y - 12, x2: x + half, y2: y + 3};
    if (taken.some(t => t.x1 < box.x2 && t.x2 > box.x1 && t.y1 < box.y2 && t.y2 > box.y1)) {
      return;
    }
    taken.push(box);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  /** What a bot consists of: its ground, the realm of a camp and where its units spawn */
  private drawBotParts(ctx: CanvasRenderingContext2D, bot: BotConfig): void {
    const origin = botOrigin(bot);
    const box = GROUND_BOX_LENGTH;
    const painting = !!this.brush();
    ctx.strokeStyle = ctx.fillStyle = BOT_PART_COLOR;
    ctx.lineWidth = 1;
    if (bot.type !== BotType.REGION && box * this.view.scale > 3) {
      ctx.globalAlpha = 0.55;
      for (const p of bot.groundBoxPositions ?? []) {
        const c = this.view.toCanvas({x: p.x - box / 2, y: p.y + box / 2});
        ctx.strokeRect(c.x, c.y, box * this.view.scale, box * this.view.scale);
        if (painting) {
          ctx.globalAlpha = 0.25;
          ctx.fillRect(c.x, c.y, box * this.view.scale, box * this.view.scale);
          ctx.globalAlpha = 0.55;
        }
      }
      for (const s of bot.botGroundSlopeBoxes ?? []) {
        this.drawSlope(ctx, {x: s.xPos, y: s.yPos}, slopeUp(s), BOT_PART_COLOR);
      }
      ctx.globalAlpha = 1;
    }
    const outline = (place: PlaceConfig, dash: number[]) => {
      ctx.beginPath();
      this.placePath(ctx, toMap(place, origin));
      ctx.setLineDash(dash);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    if (bot.type === BotType.REGION && bot.campRegion && bot.realm) {
      outline(bot.realm, [6, 4]);
    }
    const labels: LabelBox[] = [];
    for (const item of bot.botEnragementStateConfigs[0]?.botItems ?? []) {
      if (item.spreadPlace) {
        outline(item.spreadPlace, [3, 3]);
      }
      const center = item.place && placeCenter(toMap(item.place, origin));
      if (!center) {
        continue;
      }
      outline(item.place!, []);
      const c = this.view.toCanvas(center);
      ctx.fillStyle = BOT_PART_COLOR;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 3.5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const name = this.data()?.itemTypeNames.get(item.baseItemTypeId!) ?? '?';
      this.drawText(ctx, item.count > 1 ? `${item.count} ${name}` : name, c.x, c.y + 16, BOT_PART_COLOR, labels);
      ctx.lineWidth = 1;
      ctx.strokeStyle = BOT_PART_COLOR;
    }
  }

  /** With an arrow that points up the slope */
  private drawSlope(ctx: CanvasRenderingContext2D, center: Point, up: SlopeUp, color: string): void {
    const c = this.view.toCanvas(center);
    const size = GROUND_BOX_LENGTH * this.view.scale;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.fillStyle = color;
    ctx.fillRect(-size / 2, -size / 2, size, size);
    ctx.rotate({east: 0, south: Math.PI / 2, west: Math.PI, north: -Math.PI / 2}[up]);
    ctx.beginPath();
    ctx.moveTo(size * 0.35, 0);
    ctx.lineTo(-size * 0.25, size * 0.3);
    ctx.lineTo(-size * 0.25, -size * 0.3);
    ctx.closePath();
    ctx.fillStyle = '#3a2208';
    ctx.fill();
    ctx.restore();
  }

  /** What a click would paint or erase */
  private drawBrush(ctx: CanvasRenderingContext2D): void {
    const brush = this.brush();
    const bot = this.selectedBot();
    const pointer = this.hoverPoint();
    if (!brush || !bot || !pointer) {
      return;
    }
    const size = GROUND_BOX_LENGTH * this.view.scale;
    if (brush.tool === 'erase') {
      const c = this.view.toCanvas(pointer);
      ctx.strokeStyle = '#ff5a4e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(c.x - 7, c.y - 7);
      ctx.lineTo(c.x + 7, c.y + 7);
      ctx.moveTo(c.x + 7, c.y - 7);
      ctx.lineTo(c.x - 7, c.y + 7);
      ctx.stroke();
      return;
    }
    let center: Point = snapToGround(bot, pointer, this.offGrid);
    if (brush.tool === 'slope') {
      const slope = slopeAt(center, brush.up, 0);
      center = {x: slope.xPos, y: slope.yPos};
      ctx.globalAlpha = 0.7;
      this.drawSlope(ctx, center, brush.up, '#fff');
      ctx.globalAlpha = 1;
    }
    const c = this.view.toCanvas(center);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.strokeRect(c.x - size / 2, c.y - size / 2, size, size);
  }

  private drawEdited(ctx: CanvasRenderingContext2D): void {
    const place = this.editedPlace();
    if (!place) {
      return;
    }
    ctx.beginPath();
    this.placePath(ctx, place);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    if (place.polygon2D) {
      place.polygon2D.corners.forEach(c => this.drawHandle(ctx, this.view.toCanvas(c)));
    } else if (place.position) {
      const c = this.view.toCanvas(place.position);
      this.drawHandle(ctx, c);
      if (place.radius) {
        this.drawHandle(ctx, {x: c.x + place.radius * this.view.scale, y: c.y});
      }
    }
  }

  private placePath(ctx: CanvasRenderingContext2D, place: PlaceConfig): void {
    if (place.polygon2D) {
      this.path(ctx, place.polygon2D.corners);
      ctx.closePath();
    } else if (place.position && place.radius) {
      const c = this.view.toCanvas(place.position);
      ctx.moveTo(c.x + place.radius * this.view.scale, c.y);
      ctx.arc(c.x, c.y, place.radius * this.view.scale, 0, 2 * Math.PI);
    }
  }

  private drawHandle(ctx: CanvasRenderingContext2D, c: Point): void {
    ctx.fillStyle = '#fff';
    ctx.fillRect(c.x - 4, c.y - 4, 8, 8);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.strokeRect(c.x - 4, c.y - 4, 8, 8);
  }
}

/** Leaving the tab with unsaved changes asks first */
export const planetTaskCanDeactivate: CanDeactivateFn<PlanetTaskComponent> = component => component.confirmDiscard();

function duration(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${Math.round(seconds / 3600)} h`;
}

function round(point: Point): Point {
  return {x: Math.round(point.x), y: Math.round(point.y)};
}

function area(feature: RegionFeature): number {
  const b = featureBounds([feature])!;
  return (b.x2 - b.x1) * (b.y2 - b.y1);
}

function toMap(place: PlaceConfig, origin: Point): PlaceConfig {
  return origin.x === 0 && origin.y === 0 ? place : movePlace(place, origin.x, origin.y);
}

function byName(options: Option[]): Option[] {
  return options.sort((a, b) => a.name.localeCompare(b.name));
}
