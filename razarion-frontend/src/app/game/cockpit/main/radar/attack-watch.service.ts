import {Injectable, NgZone, signal} from '@angular/core';
import {GwtAngularService} from 'src/app/gwtangular/GwtAngularService';
import {MapPoint} from './abstract-mini-map';

/** Where an own item last lost health, and when (performance.now()). */
export interface AttackEvent extends MapPoint {
  at: number;
}

/**
 * Watches the player's own items, all of them and not only those on screen, for health going down:
 * the minimap's attack button takes the camera to the last place that happened.
 * <p>
 * Health only ever drops from a hit, so a drop is an attack. An item that was hurt and is then gone
 * was destroyed, and its last place counts too - the last hit on it is the one that matters most.
 * Polled once a second outside Angular: the engine has no event for it, and the list is a few dozen
 * items.
 */
@Injectable({providedIn: 'root'})
export class AttackWatchService {
  private static readonly POLL_MS = 1000;
  /** How long an attack keeps the button lit. */
  static readonly FRESH_MS = 60000;
  readonly lastAttack = signal<AttackEvent | null>(null);
  private readonly health = new Map<number, { health: number, x: number, y: number }>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private users = 0;

  constructor(private gwtAngularService: GwtAngularService, private zone: NgZone) {
  }

  /** Starts the watch while anybody shows the button. */
  start(): void {
    this.users++;
    if (this.timer === null) {
      this.timer = this.zone.runOutsideAngular(() => setInterval(() => this.poll(), AttackWatchService.POLL_MS));
    }
  }

  stop(): void {
    this.users = Math.max(0, this.users - 1);
    if (this.users === 0 && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
      this.health.clear();
    }
  }

  /** The last attack, if it is recent enough to be worth going to. */
  freshAttack(): AttackEvent | null {
    const attack = this.lastAttack();
    return attack && performance.now() - attack.at < AttackWatchService.FRESH_MS ? attack : null;
  }

  private poll(): void {
    let infos;
    try {
      infos = this.gwtAngularService.gwtAngularFacade?.baseItemUiService?.getMyOwnSyncItemTickInfos();
    } catch (e) {
      return;
    }
    if (!infos) {
      return;
    }
    let hit: MapPoint | null = null;
    const seen = new Set<number>();
    for (const info of infos) {
      if (info.health === undefined || info.health === null) {
        // A client that does not pass health: nothing to watch.
        return;
      }
      seen.add(info.id);
      const before = this.health.get(info.id);
      if (before && info.health < before.health - 0.0001) {
        hit = {x: info.x, y: info.y};
      }
      this.health.set(info.id, {health: info.health, x: info.x, y: info.y});
    }
    for (const [id, last] of this.health) {
      if (!seen.has(id)) {
        // Gone hurt: destroyed, most likely. Gone whole: sold, loaded or simply not listed any more.
        if (last.health < 1) {
          hit = hit ?? {x: last.x, y: last.y};
        }
        this.health.delete(id);
      }
    }
    if (hit) {
      const event = {x: hit.x, y: hit.y, at: performance.now()};
      this.zone.run(() => this.lastAttack.set(event));
    }
  }
}
