import {Component, NgZone} from '@angular/core';
import {ButtonModule} from 'primeng/button';
import {Diplomacy, PlanetChangePresenter} from '../../gwtangular/GwtAngularFacade';
import {BabylonRenderServiceAccessImpl} from '../renderer/babylon-render-service-access-impl.service';
import {BabylonBaseItemImpl} from '../renderer/babylon-base-item.impl';
import {GwtHelper} from '../../gwtangular/GwtHelper';
import {getPlanetPath, setPlanetPath} from '../../auth/planet-path';
import {TipService} from '../tip/tip.service';
import {DepartureShow} from './departure-show';

/**
 * The flight to the next planet (docs/game-design/planet-split.md). The level that belongs to
 * another planet has been reached: beams pick up the player's units (DepartureShow), he reads where
 * he is going and why it is different there, then takes off - only then does the page reload and the
 * other server take over. Without it the page reloaded twice out of the blue.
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
  /** Read and removed by index.html: the page after "Take off" starts in the same white. */
  static readonly FLASH_KEY = 'razarion.departureFlash';
  private static readonly WHITE_OUT_MS = 700;
  /** From the level-up until the page reloads; the cockpit is hidden, see game.component.html. */
  leaving = false;
  /** The dialog is up. */
  departing = false;
  /** The picture goes white, the reload follows. */
  takingOff = false;
  private show: DepartureShow | null = null;
  /** The path of the new planet's server; null: the old server sends the page on after the reload. */
  private targetPath: string | null = null;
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

  constructor(private zone: NgZone, private renderService: BabylonRenderServiceAccessImpl,
              private tipService: TipService) {
    if (this.arrivalPending) {
      this.renderService.addBaseItemCreatedListener(this.onOwnItemCreated);
    }
  }

  onPlanetChange(planetPath: string | null): void {
    if (this.leaving) {
      return;
    }
    this.targetPath = planetPath;
    this.zone.run(() => this.leaving = true);
    this.tipService.deactivate();
    this.show = new DepartureShow(this.renderService);
    this.zone.runOutsideAngular(() => this.show!.play(() => this.zone.run(() => this.departing = true)));
  }

  skipShow(): void {
    this.show?.stop();
    this.departing = true;
  }

  takeOff(): void {
    if (this.takingOff) {
      return;
    }
    this.takingOff = true;
    try {
      // The planet path at departure: without a target path the first reload still lands on this
      // planet's server, which only sends the page on - the note waits for the page that runs under
      // another path.
      localStorage.setItem(PlanetChangeComponent.ARRIVAL_KEY, 'from:' + getPlanetPath());
      localStorage.setItem(PlanetChangeComponent.FLASH_KEY, '1');
    } catch (e) {
      // No arrival note then, the flight works all the same
    }
    setTimeout(() => {
      this.headForTarget();
      this.reloadPage();
    }, PlanetChangeComponent.WHITE_OUT_MS);
  }

  /** Only right before the reload: until then this page still talks to the old planet's server. */
  private headForTarget(): void {
    if (this.targetPath == null) {
      return;
    }
    try {
      setPlanetPath(this.targetPath);
    } catch (e) {
      // The old server sends the page on
    }
  }

  /** Own method for the test. */
  reloadPage(): void {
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
