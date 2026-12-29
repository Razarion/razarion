import {Component, inject, Input, OnDestroy, OnInit} from '@angular/core';
import {TooltipModule} from 'primeng/tooltip';
import {RadarComponent} from './radar.component';
import {GwtAngularService} from 'src/app/gwtangular/GwtAngularService';
import {BabylonRenderServiceAccessImpl} from 'src/app/game/renderer/babylon-render-service-access-impl.service';
import {SelectionService} from 'src/app/game/selection.service';
import {focusUnit} from 'src/app/game/unit-focus';
import {QuestMarkerService} from './quest-marker.service';
import {AttackWatchService} from './attack-watch.service';
import {MapPoint} from './abstract-mini-map';
import {NativeSyncBaseItemTickInfo} from 'src/app/gwtangular/GwtAngularFacade';

type NavTarget = 'base' | 'quest' | 'selection' | 'attack' | 'overview';

/**
 * Shortcut buttons beside the minimap: the camera to the base, the quest target, the selection or
 * the last place something of the player's was hit, and the map out to an overview (2026-12-13).
 * <p>
 * They take the camera somewhere and select nothing: the unit buttons of the cockpit still do the
 * selecting, these are for finding your way. A button with nowhere to go is disabled rather than
 * hidden, so the row does not jump around.
 */
@Component({
  selector: 'minimap-nav',
  imports: [TooltipModule],
  template: `
    <div class="minimap-nav" [class.minimap-nav-column]="layout === 'column'">
      <button type="button" class="minimap-nav-button" (click)="go('base')" [disabled]="!canGo('base')"
              pTooltip="To your base" [tooltipPosition]="tooltipPosition" [tooltipDisabled]="touch" aria-label="To your base">
        <i class="pi pi-home"></i>
      </button>
      <button type="button" class="minimap-nav-button" (click)="go('quest')" [disabled]="!canGo('quest')"
              pTooltip="To the quest target" [tooltipPosition]="tooltipPosition" [tooltipDisabled]="touch" aria-label="To the quest target">
        <i class="pi pi-flag"></i>
      </button>
      <button type="button" class="minimap-nav-button" (click)="go('selection')" [disabled]="!canGo('selection')"
              pTooltip="To the selected units" [tooltipPosition]="tooltipPosition" [tooltipDisabled]="touch" aria-label="To the selected units">
        <i class="pi pi-bullseye"></i>
      </button>
      <button type="button" class="minimap-nav-button minimap-nav-attack" (click)="go('attack')"
              [disabled]="!canGo('attack')" [class.minimap-nav-alert]="canGo('attack')"
              pTooltip="To the last attack" [tooltipPosition]="tooltipPosition" [tooltipDisabled]="touch" aria-label="To the last attack">
        <i class="pi pi-exclamation-triangle"></i>
      </button>
      <button type="button" class="minimap-nav-button" (click)="go('overview')" [disabled]="!radar"
              [class.minimap-nav-on]="radar?.inOverview"
              pTooltip="Overview" [tooltipPosition]="tooltipPosition" [tooltipDisabled]="touch" aria-label="Overview">
        <i class="pi pi-globe"></i>
      </button>
    </div>
  `,
  styleUrls: ['./minimap-nav.component.scss']
})
export class MinimapNavComponent implements OnInit, OnDestroy {
  /** The map the overview button zooms and whose camera jump the others use. */
  @Input() radar?: RadarComponent;
  /** A column beside the desktop dock, a row under the phone's big map. */
  @Input() layout: 'row' | 'column' = 'row';
  /** Repeated presses on "base" go round the factories. */
  private baseIndex = 0;

  private readonly gwtAngularService = inject(GwtAngularService);
  private readonly renderService = inject(BabylonRenderServiceAccessImpl);
  private readonly selectionService = inject(SelectionService);
  private readonly questMarkerService = inject(QuestMarkerService);
  private readonly attackWatch = inject(AttackWatchService);

  /** A tooltip on a phone shows on the tap and stays: nobody hovers there. */
  readonly touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

  get tooltipPosition(): string {
    return this.layout === 'column' ? 'right' : 'top';
  }

  ngOnInit(): void {
    this.attackWatch.start();
  }

  ngOnDestroy(): void {
    this.attackWatch.stop();
  }

  canGo(target: NavTarget): boolean {
    if (!this.radar) {
      return false;
    }
    // No jumping away from the start placer: the ghost would stay behind (see RadarComponent.jumpTo).
    if (target !== 'overview' && this.renderService.startPlacerHome) {
      return false;
    }
    switch (target) {
      case 'base':
        return this.ownItems().length > 0;
      case 'quest':
        return this.questMarkerService.get() !== null;
      case 'selection':
        return this.selectionService.hasOwnSelection() || this.selectionService.getSelectedOtherId() !== null;
      case 'attack':
        return this.attackWatch.freshAttack() !== null;
      case 'overview':
        return true;
    }
  }

  go(target: NavTarget): void {
    if (!this.radar || !this.canGo(target)) {
      return;
    }
    this.renderService.reportFirstInteraction('MINIMAP_NAV', 'target=' + target);
    if (target === 'overview') {
      this.radar.toggleOverview();
      return;
    }
    const point = this.targetOf(target);
    if (point) {
      this.radar.jumpCameraTo(point.x, point.y);
    }
  }

  private targetOf(target: NavTarget): MapPoint | null {
    switch (target) {
      case 'base':
        return this.basePoint();
      case 'quest':
        return this.questPoint();
      case 'selection':
        return this.selectionPoint();
      case 'attack':
        return this.attackWatch.freshAttack();
      default:
        return null;
    }
  }

  private ownItems(): NativeSyncBaseItemTickInfo[] {
    try {
      return this.gwtAngularService.gwtAngularFacade?.baseItemUiService?.getMyOwnSyncItemTickInfos() ?? [];
    } catch (e) {
      return [];
    }
  }

  /** A factory - the next one on each press - or, before there is one, the builder or whatever there is. */
  private basePoint(): MapPoint | null {
    const items = this.ownItems();
    if (items.length === 0) {
      return null;
    }
    const itemTypeService = this.gwtAngularService.gwtAngularFacade?.itemTypeService;
    const ofKind = (test: (typeId: number) => boolean) => items.filter(item => {
      try {
        return test(item.itemTypeId);
      } catch (e) {
        return false;
      }
    }).sort((a, b) => a.id - b.id);
    const factories = itemTypeService
      ? ofKind(typeId => itemTypeService.getBaseItemTypeAngular(typeId).getFactoryType() != null)
      : [];
    if (factories.length > 0) {
      const factory = factories[this.baseIndex % factories.length];
      this.baseIndex++;
      return factory;
    }
    const builders = itemTypeService
      ? ofKind(typeId => itemTypeService.getBaseItemTypeAngular(typeId).getBuilderType() != null)
      : [];
    return builders[0] ?? items[0];
  }

  private questPoint(): MapPoint | null {
    const marker = this.questMarkerService.get();
    if (!marker) {
      return null;
    }
    if (marker.kind === 'polygon') {
      // The middle of the region rather than its nearest edge: the camera should show the region.
      const corners = marker.corners;
      const center = {
        x: corners.reduce((sum, c) => sum + c.x, 0) / corners.length,
        y: corners.reduce((sum, c) => sum + c.y, 0) / corners.length
      };
      if (MinimapNavComponent.insidePolygon(center, corners)) {
        return center;
      }
      // A strip along a coast, or several islands: the middle of it all is no place to look at. The harbour
      // zone goes all around the island of planet 1, so the part nearest to the camera, like the quest line.
      const from = this.renderService.getCurrentViewField()?.getCenter();
      return QuestMarkerService.jumpPoint(marker, from ? {x: from.getX(), y: from.getY()} : null);
    }
    return {x: marker.x, y: marker.y};
  }

  /** A unit of the biggest group among the selected own ones - off screen ones too - or the selected other item. */
  private selectionPoint(): MapPoint | null {
    const ids = new Set(this.selectionService.getSelectedOwnItemIds());
    if (ids.size > 0) {
      // Not their middle: with units standing apart that is empty ground (2026-12-15).
      const unit = focusUnit(this.ownItems().filter(item => ids.has(item.id)), null);
      if (unit) {
        return {x: unit.x, y: unit.y};
      }
    }
    const other = this.selectionService.getSelectedOtherAsBaseItem()?.getPosition();
    return other ? {x: other.getX(), y: other.getY()} : null;
  }

  private static insidePolygon(point: MapPoint, corners: MapPoint[]): boolean {
    let inside = false;
    for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
      const a = corners[i];
      const b = corners[j];
      if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) {
        inside = !inside;
      }
    }
    return inside;
  }
}
