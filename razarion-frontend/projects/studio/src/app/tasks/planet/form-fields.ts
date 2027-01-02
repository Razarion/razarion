import {Component, computed, input, output} from '@angular/core';
import {PlaceConfig} from '../../../../../../src/app/generated/razarion-share';

/** A value is handed on when the field is left or Enter is pressed, so one input is one step for undo */
@Component({
  selector: 'num-field',
  template: `<input type="number" [attr.aria-label]="label()" [step]="integer() ? 1 : 'any'" [attr.min]="min()"
                    [value]="value() ?? ''" (change)="onChange($event)">`,
  styles: `:host { display: block; min-width: 0; } input { width: 100%; }`,
  styleUrl: './form-fields.scss'
})
export class NumberFieldComponent {
  readonly value = input.required<number | null | undefined>();
  readonly label = input.required<string>();
  /** An emptied field is null, otherwise 0 */
  readonly nullable = input(false);
  readonly integer = input(true);
  readonly min = input<number | null>(null);
  readonly valueChange = output<any>();

  onChange(event: Event): void {
    const field = event.target as HTMLInputElement;
    const text = field.value.trim();
    let value: number | null = null;
    if (text !== '' || !this.nullable()) {
      value = Number(text) || 0;
      value = this.integer() ? Math.round(value) : value;
      value = Math.max(this.min() ?? -Infinity, value);
    }
    field.value = value === null ? '' : String(value);
    if (value !== (this.value() ?? null)) {
      this.valueChange.emit(value);
    }
  }
}

export interface Option {
  id: number;
  name: string;
}

@Component({
  selector: 'pick-field',
  template: `
    <select [attr.aria-label]="label()" (change)="onChange($event)">
      <option value="" [selected]="value() === null || value() === undefined">{{ empty() }}</option>
      @for (o of options(); track o.id) {
        <option [value]="o.id" [selected]="o.id === value()">{{ o.name }}</option>
      }
      @if (missing()) {
        <option [value]="value()" selected>#{{ value() }} (not found)</option>
      }
    </select>`,
  styles: `:host { display: block; min-width: 0; } select { width: 100%; }`,
  styleUrl: './form-fields.scss'
})
export class PickFieldComponent {
  readonly value = input<number | null | undefined>(null);
  readonly options = input.required<Option[]>();
  readonly label = input.required<string>();
  readonly empty = input('none');
  /** To add something: goes back to the empty entry after each choice */
  readonly reset = input(false);
  readonly valueChange = output<number | null>();
  readonly missing = computed(() => this.value() != null && !this.options().some(o => o.id === this.value()));

  onChange(event: Event): void {
    const field = event.target as HTMLSelectElement;
    const value = field.value === '' ? null : Number(field.value);
    if (this.reset()) {
      field.value = '';
    }
    this.valueChange.emit(value);
  }
}

/** A place: none, a point with a radius or a polygon. Where it is, is edited on the map. */
@Component({
  selector: 'place-field',
  imports: [NumberFieldComponent],
  template: `
    @if (place(); as p) {
      @if (p.polygon2D) {
        <span class="text">Polygon, {{ p.polygon2D.corners.length }} corners</span>
      } @else {
        <span class="triple">
          <label>x <num-field [label]="label() + ' x'" [integer]="false" [value]="p.position?.x" (valueChange)="setPosition($event, p.position?.y ?? 0)"/></label>
          <label>y <num-field [label]="label() + ' y'" [integer]="false" [value]="p.position?.y" (valueChange)="setPosition(p.position?.x ?? 0, $event)"/></label>
          <label>radius <num-field [label]="label() + ' radius'" [integer]="false" [nullable]="true" [min]="0" [value]="p.radius" (valueChange)="placeChange.emit({position: p.position, polygon2D: null, radius: $event})"/></label>
        </span>
      }
      <span class="actions">
        <button type="button" [class.on]="active()" (click)="toggleMap.emit()">{{ active() ? 'Done' : 'Edit on map' }}</button>
        <button type="button" (click)="placeChange.emit(null)">Remove</button>
        <ng-content/>
      </span>
    } @else {
      <span class="actions">
        <button type="button" (click)="create.emit('circle')">Add circle</button>
        <button type="button" (click)="create.emit('polygon')">Add polygon</button>
        <ng-content/>
      </span>
    }`,
  styleUrl: './form-fields.scss',
  styles: `
    :host { display: grid; gap: 5px; min-width: 0; }
    .triple { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
    .triple label { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px; align-items: center; color: #9aa0a8; }
    .actions { display: flex; flex-wrap: wrap; gap: 6px; }`
})
export class PlaceFieldComponent {
  readonly place = input.required<PlaceConfig | null | undefined>();
  readonly label = input.required<string>();
  /** It is being edited on the map */
  readonly active = input(false);
  readonly placeChange = output<PlaceConfig | null>();
  readonly toggleMap = output<void>();
  readonly create = output<'circle' | 'polygon'>();

  setPosition(x: number, y: number): void {
    this.placeChange.emit({position: {x, y}, polygon2D: null, radius: this.place()?.radius ?? null});
  }
}
