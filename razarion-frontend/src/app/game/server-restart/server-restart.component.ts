import {getPlanetPath} from '../../auth/auth.interceptor';
import {Component, NgZone, OnDestroy} from '@angular/core';
import {ButtonModule} from 'primeng/button';
import {ServerRestartPresenter} from '../../gwtangular/GwtAngularFacade';
import {CockpitDisplayService} from '../cockpit/cockpit-display.service';
import {UserService} from '../../auth/user.service';
import {ProgressSaveService} from '../progress/progress-save.service';
import {RemoteLogging} from '../../backend/remote-logging';
import {ReloadBrake} from './reload-brake';

/**
 * Shows what the old GWT ServerRestartDialog did, but driven by the automated deployment instead
 * of a hand-typed admin message:
 * <ul>
 *   <li>while the countdown runs: a non-blocking banner — the game keeps going</li>
 *   <li>once the connection drops: a blocking overlay that polls the server and reloads by itself</li>
 * </ul>
 * Unregistered players are told they lose their base, because the server deletes unregistered
 * users on startup (UserService.cleanupUnregisteredUsersStartup).
 */
@Component({
  selector: 'server-restart',
  imports: [ButtonModule],
  templateUrl: './server-restart.component.html',
  styleUrl: './server-restart.component.scss'
})
export class ServerRestartComponent implements ServerRestartPresenter, OnDestroy {
  private static readonly HEALTH_URL = '/actuator/health/readiness';
  private static readonly HEALTH_POLL_MS = 2000;
  /** A poll that gets no answer must not block the next one — the load balancer can stall. */
  private static readonly HEALTH_TIMEOUT_MS = 4000;

  /** Seconds until the restart, or undefined while no restart is announced. */
  secondsLeft?: number;
  /** True once the connection is gone — blocks the screen. */
  serverDown = false;
  /** True if the outage was announced, so we can promise the game continues. */
  serverRestarting = false;
  /** Seconds the server has been unreachable — proves to the player that we keep trying. */
  downSeconds = 0;
  /** Number of finished health checks, so a stalled poll loop is visible instead of silent. */
  healthChecks = 0;

  private countdownHandle?: any;
  private healthPollHandle?: any;
  private downTimerHandle?: any;
  private healthCheckInFlight = false;

  constructor(private zone: NgZone,
              private cockpitDisplayService: CockpitDisplayService,
              private userService: UserService,
              private progressSaveService: ProgressSaveService) {
  }

  onServerRestartAnnounced(seconds: number): void {
    this.zone.run(() => {
      this.serverRestarting = true;
      this.secondsLeft = Math.max(0, Math.floor(seconds));
      this.startCountdown();
    });
  }

  onServerRestartCancelled(): void {
    this.zone.run(() => {
      this.serverRestarting = false;
      this.secondsLeft = undefined;
      this.stopCountdown();
    });
  }

  onServerUnavailable(serverRestarting: boolean): void {
    this.zone.run(() => {
      this.stopCountdown();
      this.secondsLeft = undefined;
      this.serverRestarting = serverRestarting;
      if (this.serverDown) {
        return;
      }
      this.serverDown = true;
      // Every console line would become a POST against the dead server, and those failures are
      // logged again. That flood competes with the health poll that is supposed to get us back.
      RemoteLogging.suspend();
      this.startDownTimer();
      this.startHealthPolling();
    });
  }

  ngOnDestroy(): void {
    this.stopCountdown();
    this.stopHealthPolling();
    this.stopDownTimer();
  }

  onReloadClicked(): void {
    window.location.reload();
  }

  get downText(): string {
    const minutes = Math.floor(this.downSeconds / 60);
    const seconds = this.downSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }

  /** Whether the base-loss warning and the register button apply to this player. */
  get losesBase(): boolean {
    return this.userService.showRegisterButton();
  }

  get countdownText(): string {
    const total = this.secondsLeft ?? 0;
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }

  onRegisterClicked(): void {
    this.progressSaveService.open('SERVER_RESTART');
  }

  private startCountdown(): void {
    this.stopCountdown();
    this.countdownHandle = setInterval(() => {
      this.zone.run(() => {
        if (this.secondsLeft === undefined || this.secondsLeft <= 0) {
          // The countdown expired. Keep the banner at 0:00 — the server may take a few more
          // seconds, and if the deployment was aborted nothing bad happens either.
          this.stopCountdown();
          return;
        }
        this.secondsLeft--;
      });
    }, 1000);
  }

  private stopCountdown(): void {
    if (this.countdownHandle !== undefined) {
      clearInterval(this.countdownHandle);
      this.countdownHandle = undefined;
    }
  }

  /**
   * Reload as soon as the new server instance is ready. A reload rather than a reconnect: the
   * server restarted from a backup, so the client has to boot cold against the fresh state.
   */
  private startHealthPolling(): void {
    this.stopHealthPolling();
    this.healthPollHandle = setInterval(() => {
      if (this.healthCheckInFlight) {
        return;
      }
      this.healthCheckInFlight = true;
      // The server of the player's planet is the one that went down (docs/game-design/planet-split.md)
      fetch(getPlanetPath() + ServerRestartComponent.HEALTH_URL, {
        cache: 'no-store',
        signal: AbortSignal.timeout(ServerRestartComponent.HEALTH_TIMEOUT_MS)
      })
        .then(response => {
          if (response.ok && ReloadBrake.mayReload(Date.now())) {
            ReloadBrake.onReload(Date.now());
            this.stopHealthPolling();
            this.stopDownTimer();
            window.location.reload();
          }
        })
        .catch(() => {
          // Server still down (or the load balancer has no backend yet) — keep polling.
        })
        .finally(() => {
          this.healthCheckInFlight = false;
          this.zone.run(() => this.healthChecks++);
        });
    }, ServerRestartComponent.HEALTH_POLL_MS);
  }

  private stopHealthPolling(): void {
    if (this.healthPollHandle !== undefined) {
      clearInterval(this.healthPollHandle);
      this.healthPollHandle = undefined;
    }
  }

  private startDownTimer(): void {
    this.stopDownTimer();
    this.downSeconds = 0;
    this.downTimerHandle = setInterval(() => this.zone.run(() => this.downSeconds++), 1000);
  }

  private stopDownTimer(): void {
    if (this.downTimerHandle !== undefined) {
      clearInterval(this.downTimerHandle);
      this.downTimerHandle = undefined;
    }
  }
}
