import {Component, computed, ElementRef, inject, input, output} from '@angular/core';
import {BotConfig, BotItemConfig, BotType} from '../../../../../../src/app/generated/razarion-share';
import {newBotItemConfig} from '../../../../../../src/app/editor/config-templates';
import {groundFromRealm, GroundTool, realmFromGround, SLOPE_UPS, SlopeUp} from '../../../../../../src/app/editor/region-map/bot-ground';
import {NumberFieldComponent, Option, PickFieldComponent, PlaceFieldComponent} from './form-fields';
import {PlaceRef, samePlace} from './planet-draft';

type ItemPlace = 'place' | 'spreadPlace';

/** What the pointer paints on the map */
export interface GroundBrush {
  tool: GroundTool;
  up: SlopeUp;
}

/** Everything of one bot. Gives out what to change, the bot itself belongs to the draft. */
@Component({
  selector: 'bot-form',
  imports: [NumberFieldComponent, PickFieldComponent, PlaceFieldComponent],
  templateUrl: './bot-form.component.html',
  styleUrl: './planet-form.scss'
})
export class BotFormComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly bot = input.required<BotConfig>();
  readonly itemTypes = input.required<Option[]>();
  readonly mapEdit = input<PlaceRef | null>(null);
  readonly brush = input<GroundBrush | null>(null);
  readonly busy = input(false);
  readonly edit = output<(bot: BotConfig) => void>();
  readonly toggleMap = output<PlaceRef>();
  readonly createPlace = output<{ ref: PlaceRef, kind: 'circle' | 'polygon' }>();

  readonly brushChange = output<GroundBrush | null>();

  readonly slopeUps = SLOPE_UPS;
  readonly tools: { tool: GroundTool, label: string }[] = [
    {tool: 'box', label: 'Paint boxes'}, {tool: 'slope', label: 'Paint slopes'}, {tool: 'erase', label: 'Erase'}
  ];
  readonly isRegion = computed(() => this.bot().type === BotType.REGION);
  readonly boxes = computed(() => (this.bot().groundBoxPositions?.length ?? 0) + (this.bot().botGroundSlopeBoxes?.length ?? 0));
  readonly hasInterval = computed(() => this.intervals.some(i => this.bot()[i.field] != null));
  readonly intervals = [
    {field: 'minInactiveMs', label: 'Away, min [ms]'},
    {field: 'maxInactiveMs', label: 'Away, max [ms]'},
    {field: 'minActiveMs', label: 'There, min [ms]'},
    {field: 'maxActiveMs', label: 'There, max [ms]'}
  ] as const;
  readonly itemFlags = [
    {field: 'createDirectly', label: 'There at once', title: 'Create directly, nobody has to build it'},
    {field: 'noSpawn', label: 'No spawn effect', title: 'Without the spawn animation'},
    {field: 'moveRealmIfIdle', label: 'Returns to realm', title: 'Moves into the realm when idle and outside of it'},
    {field: 'noRebuild', label: 'Not rebuilt', title: 'Does not come back after it was destroyed'},
    {field: 'placeNearCenter', label: 'Near the centre', title: 'Spawn near the centre'}
  ] as const;

  setType(region: boolean): void {
    this.edit.emit(b => b.type = region ? BotType.REGION : BotType.OUTPOST);
  }

  set<K extends keyof BotConfig>(field: K, value: BotConfig[K]): void {
    this.edit.emit(b => b[field] = value);
  }

  setItem<K extends keyof BotItemConfig>(state: number, item: number, field: K, value: BotItemConfig[K]): void {
    this.edit.emit(b => b.botEnragementStateConfigs[state].botItems[item][field] = value);
  }

  addItem(state: number): void {
    this.edit.emit(b => b.botEnragementStateConfigs[state].botItems.push({...newBotItemConfig(), count: 1, rePopTime: 60000}));
    // Nothing is chosen yet: show what there is to choose
    setTimeout(() => this.host.nativeElement.querySelectorAll('.state')[state]?.querySelector('details:last-of-type')?.setAttribute('open', ''));
  }

  copyItem(state: number, item: number): void {
    this.edit.emit(b => {
      const items = b.botEnragementStateConfigs[state].botItems;
      items.splice(item + 1, 0, structuredClone(items[item]));
    });
  }

  deleteItem(state: number, item: number): void {
    this.edit.emit(b => b.botEnragementStateConfigs[state].botItems.splice(item, 1));
  }

  addState(): void {
    this.edit.emit(b => b.botEnragementStateConfigs.push({name: `State ${b.botEnragementStateConfigs.length + 1}`, enrageUpKills: 0, botItems: []}));
  }

  deleteState(state: number): void {
    this.edit.emit(b => b.botEnragementStateConfigs.splice(state, 1));
  }

  setState(state: number, field: 'name' | 'enrageUpKills', value: any): void {
    this.edit.emit(b => (b.botEnragementStateConfigs[state] as any)[field] = value);
  }

  setTool(tool: GroundTool): void {
    const brush = this.brush();
    this.brushChange.emit(brush?.tool === tool ? null : {tool, up: brush?.up ?? 'north'});
  }

  setUp(event: Event): void {
    this.brushChange.emit({...this.brush()!, up: this.text(event) as SlopeUp});
  }

  groundFromRealm(): void {
    this.edit.emit(b => b.groundBoxPositions = groundFromRealm(b.realm!));
  }

  realmFromGround(): void {
    this.edit.emit(b => b.realm = realmFromGround(b));
  }

  ref(field: 'realm' | 'campRegion'): PlaceRef {
    return {layer: 'bot', id: this.bot().id, field};
  }

  itemRef(state: number, item: number, field: ItemPlace): PlaceRef {
    return {layer: 'bot', id: this.bot().id, field, state, item};
  }

  isOnMap(ref: PlaceRef): boolean {
    return samePlace(this.mapEdit(), ref);
  }

  itemName(item: BotItemConfig): string {
    return this.itemTypes().find(t => t.id === item.baseItemTypeId)?.name ?? 'no type';
  }

  itemInfo(item: BotItemConfig): string {
    return [
      item.noRebuild ? 'not rebuilt' : `re-pop ${item.rePopTime / 1000} s`,
      item.place ? 'own place' : ''
    ].filter(t => t).join(', ');
  }

  text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}
