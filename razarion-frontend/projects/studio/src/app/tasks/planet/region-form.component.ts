import {Component, input, output} from '@angular/core';
import {NumberFieldComponent, Option, PickFieldComponent, PlaceFieldComponent} from './form-fields';
import {PlaceRef, Region, RegionRef, samePlace} from './planet-draft';

/** Everything of one start, resource or box region. Gives out what to change, the region itself belongs to the draft. */
@Component({
  selector: 'region-form',
  imports: [NumberFieldComponent, PickFieldComponent, PlaceFieldComponent],
  templateUrl: './region-form.component.html',
  styleUrl: './planet-form.scss'
})
export class RegionFormComponent {
  readonly region = input.required<RegionRef>();
  readonly levels = input.required<Option[]>();
  readonly resourceTypes = input.required<Option[]>();
  readonly boxTypes = input.required<Option[]>();
  readonly mapEdit = input<PlaceRef | null>(null);
  readonly busy = input(false);
  readonly edit = output<(region: any) => void>();
  readonly toggleMap = output<PlaceRef>();
  readonly createPlace = output<{ ref: PlaceRef, kind: 'circle' | 'polygon' }>();

  set(field: string, value: unknown): void {
    this.edit.emit((region: Region) => (region as any)[field] = value);
  }

  ref(): PlaceRef {
    return {layer: this.region().layer, id: this.region().entry.id!, field: 'region'};
  }

  isOnMap(): boolean {
    return samePlace(this.mapEdit(), this.ref());
  }

  text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}
