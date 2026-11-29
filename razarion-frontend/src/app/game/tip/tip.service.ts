import {Injectable} from '@angular/core';
import {GwtAngularFacade, MarkerConfig, QuestConfig} from '../../gwtangular/GwtAngularFacade';
import {BabylonRenderServiceAccessImpl} from '../renderer/babylon-render-service-access-impl.service';
import {ItemCockpitComponent} from '../cockpit/item/item-cockpit.component';
import {GwtAngularService} from '../../gwtangular/GwtAngularService';
import {SelectionService} from '../selection.service';
import {UiSettingsService} from '../ui-settings.service';
import {TipStallTrackerService} from './tip-stall-tracker.service';
import {FirstInteractionTrackerService} from '../tracking/first-interaction-tracker.service';
import {ActionService} from '../action.service';
import {TipGuide} from './guide/tip-guide';
import {TipKind} from './guide/tip-decision';
import {QuestMarkerService} from '../cockpit/main/radar/quest-marker.service';

/**
 * The quest tip: shown for a quest that has a tip config, taken down when the quest ends or tips are
 * switched off. What it shows is decided by the guide (docs/architecture/quest-tip-redesign.md).
 */
@Injectable({
  providedIn: 'root'
})
export class TipService {
  private itemCockpit: ItemCockpitComponent | null = null;
  private readonly guide: TipGuide;

  private readonly outOfViewMarkerConfig: MarkerConfig = {
    radius: 10,
    nodesMaterialId: null,
    placeNodesMaterialId: null,
    outOfViewNodesMaterialId: 12, // TODO: Load from config
    outOfViewSize: 1,
    outOfViewDistanceFromCamera: 3
  };

  constructor(
    renderService: BabylonRenderServiceAccessImpl,
    private readonly gwtAngularService: GwtAngularService,
    selectionService: SelectionService,
    private readonly uiSettingsService: UiSettingsService,
    tipStallTrackerService: TipStallTrackerService,
    firstInteractionTracker: FirstInteractionTrackerService,
    actionService: ActionService,
    questMarker: QuestMarkerService
  ) {
    this.guide = new TipGuide({
      renderService,
      selectionService,
      actionService,
      facade: () => this.gwtAngularFacade,
      itemCockpit: () => this.itemCockpit,
      stallTracker: tipStallTrackerService,
      firstInteractionTracker,
      outOfViewMarkerConfig: this.outOfViewMarkerConfig,
      questMarker
    });
    // Turning tips off (e.g. for clean director footage) clears any active tip.
    this.uiSettingsService.tipsVisible$.subscribe(visible => {
      if (!visible) {
        this.deactivate();
      }
    });
  }

  /** For the test bed, whose world runs on a clock of its own. */
  setClock(now: () => number): void {
    this.guide.setClock(now);
  }

  get gwtAngularFacade(): GwtAngularFacade {
    return this.gwtAngularService.gwtAngularFacade;
  }

  public activate(questConfig: QuestConfig): void {
    this.deactivate();
    if (!this.uiSettingsService.tipsVisible) {
      return; // tips disabled (e.g. director/filming mode)
    }
    this.guide.activate(questConfig);
  }

  public deactivate(): void {
    this.guide.deactivate();
  }

  /** See TipGuide#onBuildRejected. */
  public onBuildRejected(): void {
    this.guide.onBuildRejected();
  }

  /** Whether a quest tip is running: the guided part of the game. */
  public isActive(): boolean {
    return this.guide.isActive();
  }

  /** See TipGuide#tipKind. */
  public tipKind(): TipKind | null {
    return this.guide.tipKind();
  }

  /** See TipGuide#holdsUnload. */
  public holdsUnload(): boolean {
    return this.guide.holdsUnload();
  }

  public setItemCockpit(itemCockpit: ItemCockpitComponent | null) {
    this.itemCockpit = itemCockpit;
  }
}
