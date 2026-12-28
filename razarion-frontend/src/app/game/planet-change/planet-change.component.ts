import {Component, NgZone} from '@angular/core';
import {ButtonModule} from 'primeng/button';
import {Diplomacy, PlanetChangePresenter} from '../../gwtangular/GwtAngularFacade';
import {BabylonRenderServiceAccessImpl} from '../renderer/babylon-render-service-access-impl.service';
import {BabylonBaseItemImpl} from '../renderer/babylon-base-item.impl';
import {GwtHelper} from '../../gwtangular/GwtHelper';
import {getPlanetPath} from '../../auth/auth.interceptor';

/**
 * The flight to the next planet (docs/game-design/planet-split.md). The level that belongs to
 * another planet has been reached and the base here is gone: the player reads where he is going and
 * why it is different there, then takes off - only then does the page reload and the other server
 * take over. Without it the page reloaded twice out of the blue.
 * <p>
 * The arrival is told on the other side of the reload: a flag in the localStorage outlives it.
 */
@Component({
  selector: 'planet-change',
  imports: [ButtonModule],
  templateUrl: './planet-change.component.html',
  styleUrls: ['./planet-change.component.scss']
})
export class PlanetChangeComponent implements PlanetChangePresenter {
  static readonly ARRIVAL_KEY = 'razarion.planetArrival';
  departing = false;
  /** Just landed: the note waits for the new base, see onOwnItemCreated. */
  private arrivalPending = PlanetChangeComponent.takeArrival();
  arrived = false;
  /**
   * The note came with the page, together with the start placer's "Deploy here" - on a phone half
   * covering it, one word a line (phone test 2026-12-28). It is about the base, so it comes once
   * the base stands.
   */
  private readonly onOwnItemCreated = (item: BabylonBaseItemImpl) => {
    if (GwtHelper.gwtIssueStringEnum(item.diplomacy, Diplomacy) !== Diplomacy.OWN) {
      return;
    }
    this.renderService.removeBaseItemCreatedListener(this.onOwnItemCreated);
    this.zone.run(() => this.arrived = true);
  };

  constructor(private zone: NgZone, private renderService: BabylonRenderServiceAccessImpl) {
    if (this.arrivalPending) {
      this.renderService.addBaseItemCreatedListener(this.onOwnItemCreated);
    }
  }

  onPlanetChange(): void {
    this.zone.run(() => this.departing = true);
  }

  takeOff(): void {
    try {
      // The planet path at departure: the first reload still lands on this planet's server, which only
      // sends the page on - the note waits for the page that runs under another path.
      localStorage.setItem(PlanetChangeComponent.ARRIVAL_KEY, 'from:' + getPlanetPath());
    } catch (e) {
      // No arrival note then, the flight works all the same
    }
    window.location.reload();
  }

  closeArrival(): void {
    this.arrived = false;
  }

  private static takeArrival(): boolean {
    try {
      const departure = localStorage.getItem(PlanetChangeComponent.ARRIVAL_KEY);
      if (departure === null || departure === 'from:' + getPlanetPath()) {
        return false;
      }
      localStorage.removeItem(PlanetChangeComponent.ARRIVAL_KEY);
      return true;
    } catch (e) {
      return false;
    }
  }
}
