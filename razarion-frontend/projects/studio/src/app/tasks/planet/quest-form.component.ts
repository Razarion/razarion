import {Component, computed, input, output} from '@angular/core';
import {ComparisonConfig, ConditionTrigger, PlaceConfig, QuestConfig, TipConfig} from '../../../../../../src/app/generated/razarion-share';
import {CONDITION_TRIGGERS} from '../../../../../../src/app/editor/config-templates';
import {Tip} from '../../../../../../src/app/gwtangular/GwtAngularFacade';
import {NumberFieldComponent, Option, PickFieldComponent, PlaceFieldComponent} from './form-fields';
import {CONDITION_FIELDS, ConditionField, PlaceRef, samePlace} from './planet-draft';

const TRIGGER_NAMES: Record<string, string> = {
  [ConditionTrigger.SYNC_ITEM_KILLED]: 'Destroy units or buildings',
  [ConditionTrigger.HARVEST]: 'Harvest razarion',
  [ConditionTrigger.SYNC_ITEM_CREATED]: 'Build units or buildings',
  [ConditionTrigger.BASE_KILLED]: 'Destroy bases',
  [ConditionTrigger.SYNC_ITEM_POSITION]: 'Bring or build at a place',
  [ConditionTrigger.SYNC_ITEM_LOADED]: 'Load into a transporter',
  [ConditionTrigger.LOADED_CONTAINER_POSITION]: 'Sail a loaded transporter to a place',
  [ConditionTrigger.BOX_PICKED]: 'Pick up boxes',
  [ConditionTrigger.INVENTORY_ITEM_PLACED]: 'Place inventory items',
  [ConditionTrigger.UNLOCKED]: 'Unlock items',
  [ConditionTrigger.SELL]: 'Sell units or buildings'
};

/** Everything of one quest. Gives out what to change, the quest itself belongs to the draft. */
@Component({
  selector: 'quest-form',
  imports: [NumberFieldComponent, PickFieldComponent, PlaceFieldComponent],
  templateUrl: './quest-form.component.html',
  styleUrl: './planet-form.scss'
})
export class QuestFormComponent {
  readonly quest = input.required<QuestConfig>();
  readonly itemTypes = input.required<Option[]>();
  readonly bots = input.required<Option[]>();
  readonly startRegions = input.required<Option[]>();
  readonly mapEdit = input<PlaceRef | null>(null);
  readonly busy = input(false);
  readonly edit = output<(quest: QuestConfig) => void>();
  readonly toggleMap = output<PlaceRef>();
  readonly createPlace = output<{ ref: PlaceRef, kind: 'circle' | 'polygon' }>();

  readonly triggers = CONDITION_TRIGGERS;
  readonly triggerNames = TRIGGER_NAMES;
  readonly tips = Object.values(Tip);
  readonly comparison = computed(() => this.quest().conditionConfig.comparisonConfig);
  readonly placeRef = computed<PlaceRef>(() => ({layer: 'quest', id: this.quest().id, field: 'placeConfig'}));
  readonly types = computed(() => Object.entries(this.comparison().typeCount ?? {}).map(([id, count]) => ({id: Number(id), count})));
  readonly newTypes = computed(() => this.itemTypes().filter(t => !this.types().some(o => o.id === t.id)));
  readonly newBots = computed(() => this.bots().filter(b => !this.comparison().botIds?.includes(b.id)));

  /** Used by the trigger, or set although it is not: then it has to be seen to be removed */
  shows(field: ConditionField): boolean {
    const value = this.comparison()[field];
    return this.uses(field) || (typeof value === 'object' && value !== null ? Object.keys(value).length > 0 : !!value);
  }

  uses(field: ConditionField): boolean {
    return (CONDITION_FIELDS[this.quest().conditionConfig.conditionTrigger ?? ''] ?? []).includes(field);
  }

  isOnMap(): boolean {
    return samePlace(this.mapEdit(), this.placeRef());
  }

  nameOf(options: Option[], id: number): string {
    return options.find(o => o.id === id)?.name ?? `#${id}`;
  }

  set<K extends keyof QuestConfig>(field: K, value: QuestConfig[K]): void {
    this.edit.emit(q => q[field] = value);
  }

  setComparison<K extends keyof ComparisonConfig>(field: K, value: ComparisonConfig[K]): void {
    this.edit.emit(q => q.conditionConfig.comparisonConfig[field] = value);
  }

  setTrigger(event: Event): void {
    const trigger = ((event.target as HTMLSelectElement).value || null) as ConditionTrigger | null;
    this.edit.emit(q => q.conditionConfig.conditionTrigger = trigger);
  }

  setType(id: number, count: number | null): void {
    const typeCount = {...this.comparison().typeCount};
    if (count === null) {
      delete typeCount[id];
    } else {
      typeCount[id] = count;
    }
    this.setComparison('typeCount', typeCount);
  }

  changeType(from: number, to: number | null): void {
    if (to !== null && to !== from) {
      const typeCount = {...this.comparison().typeCount};
      typeCount[to] = typeCount[from];
      delete typeCount[from];
      this.setComparison('typeCount', typeCount);
    }
  }

  typesFor(id: number): Option[] {
    return this.itemTypes().filter(t => t.id === id || this.newTypes().includes(t));
  }

  addBot(id: number | null): void {
    if (id !== null) {
      this.setComparison('botIds', [...this.comparison().botIds ?? [], id]);
    }
  }

  removeBot(id: number): void {
    this.setComparison('botIds', this.comparison().botIds.filter(b => b !== id));
  }

  setPlace(place: PlaceConfig | null): void {
    this.setComparison('placeConfig', place);
  }

  setTip(event: Event): void {
    const tipString = (event.target as HTMLSelectElement).value;
    this.edit.emit(q => q.tipConfig = tipString ? {actorItemTypeId: null, group: false, ...q.tipConfig, tipString} : null);
  }

  setTipField<K extends keyof TipConfig>(field: K, value: TipConfig[K]): void {
    this.edit.emit(q => q.tipConfig![field] = value);
  }

  text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}
