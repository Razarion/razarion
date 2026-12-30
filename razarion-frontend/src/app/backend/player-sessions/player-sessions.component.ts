import {Component, Input, OnChanges} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {CommonModule, DatePipe} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {TableModule} from 'primeng/table';
import {ToggleSwitch} from 'primeng/toggleswitch';
import {RippleModule} from 'primeng/ripple';
import {
  ConnectionMgmtControllerClient,
  PlanetServerInfo,
  PlayerSessionInfo,
  PlayerSessionOutcome,
  TrackerControllerImplClient,
  TrackingPlatform
} from '../../generated/razarion-share';
import {TypescriptGenerator} from '../typescript-generator';
import {planetName, PlanetServersService} from '../planet-servers.service';
import {deviceText} from '../device-text';

/**
 * What the range contains, for the line above the table. Answering "what went on in the last 24
 * hours" should not require scrolling.
 */
interface SessionSummary {
  attempts: number;
  successful: number;
  aborted: number;
  noStartup: number;
  players: number;
  withBase: number;
}

/**
 * The history view: one row per attempt to start the game.
 * <p>
 * The attempt is the row and not the player, because an attempt has exactly one point in time and
 * this is a timeline. Someone who started three times is three rows - which is also the only way to
 * see that the second attempt followed a failed one. The player is a column, with the attempt
 * counter next to it.
 */
@Component({
  selector: 'player-sessions',
  imports: [CommonModule, DatePipe, FormsModule, TableModule, ToggleSwitch, RippleModule],
  templateUrl: './player-sessions.component.html'
})
export class PlayerSessionsComponent implements OnChanges {
  @Input() fromDate!: Date;
  @Input() toDate!: Date;

  sessions: PlayerSessionInfo[] = [];
  loading = false;
  /** Hides everything that started fine - the failures are what this view is for. */
  failuresOnly = false;
  summary: SessionSummary = {attempts: 0, successful: 0, aborted: 0, noStartup: 0, players: 0, withBase: 0};
  private trackerControllerImplClient: TrackerControllerImplClient;

  private servers: PlanetServerInfo[] = [];
  /** User id -> the planet his base stands on right now. */
  private basePlanets = new Map<string, string>();

  constructor(httpClient: HttpClient, private planetServers: PlanetServersService) {
    this.planetServers.servers().then(servers => this.servers = servers);
    this.trackerControllerImplClient =
      new TrackerControllerImplClient(TypescriptGenerator.generateHttpClientAdapter(httpClient));
  }

  ngOnChanges(): void {
    this.load();
  }

  load(): void {
    if (!this.fromDate || !this.toDate) {
      return;
    }
    this.loading = true;
    Promise.all([
      this.trackerControllerImplClient.loadPlayerSessions({fromDate: this.fromDate, toDate: this.toDate}),
      // The rows come from one server, which knows the bases of its own planet only
      this.planetServers.askAll(adapter => new ConnectionMgmtControllerClient(adapter).baseUserIds())
    ])
      .then(([sessions, answers]) => {
        this.basePlanets.clear();
        answers.forEach(({server, result}) => result?.forEach(userId => this.basePlanets.set(userId, server.name)));
        sessions.forEach(session => session.baseAlive = session.baseAlive || this.basePlanets.has(session.userId));
        this.sessions = sessions;
        this.summary = PlayerSessionsComponent.summarize(sessions);
        this.loading = false;
      })
      .catch(reason => {
        this.loading = false;
        console.error(reason);
      });
  }

  /** The planet of this attempt; empty in records from before the server stamped it. */
  planet(session: PlayerSessionInfo): string {
    return planetName(this.servers, session.planetId);
  }

  basePlanet(session: PlayerSessionInfo): string {
    return this.basePlanets.get(session.userId) ?? '';
  }

  get rows(): PlayerSessionInfo[] {
    return this.failuresOnly
      ? this.sessions.filter(session => session.outcome !== PlayerSessionOutcome.SUCCESSFUL)
      : this.sessions;
  }

  outcomeLabel(session: PlayerSessionInfo): string {
    switch (session.outcome) {
      case PlayerSessionOutcome.SUCCESSFUL:
        return 'started';
      case PlayerSessionOutcome.FAILED:
        return 'failed';
      case PlayerSessionOutcome.ABORTED:
        return session.tabbedAway ? 'tabbed away' : 'abandoned';
      case PlayerSessionOutcome.RUNNING:
        return 'starting';
      case PlayerSessionOutcome.NO_STARTUP:
        return 'no startup';
    }
  }

  /** Green for a start that worked, red for one that did not, grey for one still in flight. */
  outcomeColor(session: PlayerSessionInfo): string {
    switch (session.outcome) {
      case PlayerSessionOutcome.SUCCESSFUL:
        return '#63dba9';
      case PlayerSessionOutcome.RUNNING:
        return '#737373';
      default:
        return '#ff7f8a';
    }
  }

  outcomeTitle(session: PlayerSessionInfo): string {
    switch (session.outcome) {
      case PlayerSessionOutcome.SUCCESSFUL:
        return 'The startup reported its own successful end';
      case PlayerSessionOutcome.FAILED:
        return 'The startup ran to its end and reported a failure';
      case PlayerSessionOutcome.ABORTED:
        return session.tabbedAway
          ? `The player switched tabs while the game was still loading (stuck at ${session.lastTaskEnum})`
          : `Nobody ever reported an end - the player left or a task never returned (stuck at ${session.lastTaskEnum})`;
      case PlayerSessionOutcome.RUNNING:
        return 'Still booting; too young to call it abandoned';
      case PlayerSessionOutcome.NO_STARTUP:
        return 'The game page was opened and not a single startup task arrived - the browser died before the first one could report';
    }
  }

  /**
   * The origin next to the platform, shortened to its host. A referrer is a full url and would
   * push the rest of the row off the screen; which site it was is the part that answers anything.
   * The full value stays in the cell's tooltip.
   */
  originLabel(session: PlayerSessionInfo): string {
    const origin = session.origin;
    if (!origin) {
      return '';
    }
    try {
      return new URL(origin).host;
    } catch {
      return origin;   // A utm source rather than a url.
    }
  }

  /**
   * An empty origin has two meanings and they must not be told apart wrongly: nobody referred this
   * visitor, or the campaign named nothing the platform label does not already say.
   */
  originTitle(session: PlayerSessionInfo): string {
    if (session.origin) {
      return session.origin;
    }
    if (session.source) {
      return 'Came through a campaign - no referrer beyond what the source says';
    }
    return 'No referrer and no campaign - opened directly';
  }

  sourceLabel(session: PlayerSessionInfo): string {
    switch (session.source) {
      case TrackingPlatform.REDDIT:
        return 'Reddit';
      case TrackingPlatform.X:
        return 'X';
      case TrackingPlatform.META:
        return 'Meta';
      case TrackingPlatform.SOCIAL:
        return 'own post';
      default:
        return 'organic';
    }
  }

  /** The full string is in the expanded row; this is the part that fits in a column. */
  device(session: PlayerSessionInfo): string {
    return deviceText(session.userAgent);
  }

  player(session: PlayerSessionInfo): string {
    if (session.name) {
      return session.name;
    }
    if (session.userId) {
      // The full id is in the expanded row; a table of uuids reads like noise.
      return session.userId.substring(0, 8);
    }
    return '—';
  }

  playerTitle(session: PlayerSessionInfo): string {
    if (!session.userId) {
      return 'This attempt could not be tied to a player - it predates the server stamping the user onto startup records';
    }
    return session.userId + (session.name ? '' : ' (never set a name)');
  }

  duration(millis: number | null | undefined): string {
    if (millis === null || millis === undefined) {
      return '—';
    }
    return millis < 1000 ? `${millis} ms` : `${(millis / 1000).toFixed(1)} s`;
  }

  private static summarize(sessions: PlayerSessionInfo[]): SessionSummary {
    const players = new Set<string>();
    const withBase = new Set<string>();
    sessions.forEach(session => {
      if (session.userId) {
        players.add(session.userId);
        if (session.baseCreated || session.baseAlive) {
          withBase.add(session.userId);
        }
      }
    });
    return {
      attempts: sessions.length,
      successful: sessions.filter(session => session.outcome === PlayerSessionOutcome.SUCCESSFUL).length,
      aborted: sessions.filter(session => session.outcome === PlayerSessionOutcome.ABORTED).length,
      noStartup: sessions.filter(session => session.outcome === PlayerSessionOutcome.NO_STARTUP).length,
      players: players.size,
      withBase: withBase.size
    };
  }
}
