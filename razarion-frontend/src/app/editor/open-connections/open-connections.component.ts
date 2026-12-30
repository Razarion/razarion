import {Component, EventEmitter, Input, OnDestroy, OnInit, Output} from '@angular/core';
import {MessageService} from 'primeng/api';
import {Button} from 'primeng/button';
import {TableModule} from 'primeng/table';
import {FormsModule} from '@angular/forms';
import {ToggleSwitch} from 'primeng/toggleswitch';
import {EditorPanel} from '../editor-model';
import {PlanetServersService} from '../../backend/planet-servers.service';
import {getPlanetPath} from '../../auth/planet-path';
import {ConnectionMgmtControllerClient, OpenConnectionInfo, PlanetServerInfo} from '../../generated/razarion-share';
import {deviceText} from '../../backend/device-text';
import {BabylonRenderServiceAccessImpl} from '../../game/renderer/babylon-render-service-access-impl.service';
import {GwtAngularService} from 'src/app/gwtangular/GwtAngularService';
import {GwtInstance} from 'src/app/gwtangular/GwtInstance';

/**
 * One table row. Everything the table sorts on is a plain number or string here, taken once per
 * load - the same snapshot approach the base table uses, and for the same reason: PrimeNG sorts on
 * field paths, and a getter chain or a formatted string is not something it can order sensibly.
 */
interface ConnectionRow {
  /** A player on his way between two planets is connected to both servers for a moment. */
  rowKey: string;
  planetPath: string;
  planetName: string;
  userId: string;
  /** The player's name; empty for the vast majority who never set one. */
  name: string;
  system: boolean;
  game: boolean;
  /** A game page, or the recorder - which joins the game without a system half. */
  client: 'page' | 'recorder';
  /** Null when this player has no base - normal while starting up, telling after a while. */
  baseId: number | null;
  baseText: string;
  baseTitle: string;
  /** Items the base owns, buildings included; -1 sorts the baseless rows together. */
  itemCount: number;
  /** Sortable level; -1 for bases without one, which is every bot and every fresh player. */
  level: number;
  levelText: string;
  /** Browser and form factor, the same two words the history table shows. */
  deviceText: string;
  /** The user agent in full, for the tooltip - the cell has room for the summary only. */
  deviceTitle: string;
  /** Somewhere to send the camera, null when the base has no items left to look at. */
  baseX: number | null;
  baseY: number | null;
  /** Epoch millis of the first of the two sockets to open; 0 if neither reported a time. */
  openedMillis: number;
  openedText: string;
  openedTitle: string;
  /** Seconds since the last message in either direction on either socket; -1 if there was none. */
  idleSeconds: number;
  idleText: string;
  idleTitle: string;
}

/**
 * One arrival or departure, the moment it was noticed.
 *
 * The table says who is there; this says what changed. Watching the table cannot answer that - a
 * row that quietly vanished between two glances leaves nothing behind to see.
 */
export interface ConnectionEvent {
  /** Preformatted: the list only ever shows the time of day, and nothing sorts on it. */
  timeText: string;
  label: string;
  /** True for an arrival, false for a departure. */
  joined: boolean;
}

@Component({
  selector: 'app-open-connections',
  imports: [
    Button,
    TableModule,
    FormsModule,
    ToggleSwitch
  ],
  templateUrl: './open-connections.component.html'
})
export class OpenConnectionsComponent extends EditorPanel implements OnInit, OnDestroy {
  /**
   * Comings and goings, newest first, kept by whoever is watching for them - this panel only shows
   * what it is handed. Empty means nothing has happened since the page was opened, and the block
   * stays out of the way until it has something to say.
   */
  @Input() events: ConnectionEvent[] = [];
  /** The list is not this panel's to empty; the owner does it and hands back a fresh one. */
  @Output() clearEvents = new EventEmitter<void>();

  rows: ConnectionRow[] = [];
  systemOnlyCount = 0;
  loading = false;
  /**
   * On by default: this panel is watched rather than read once, and a table that quietly went stale
   * is worse than one that moves - the switch is there for the moments you need it to hold still.
   */
  autoRefresh = true;
  /** Planets whose server did not answer the last time; their rows are the ones from before. */
  unreachable: string[] = [];
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  // Per base: last unit id the camera jumped to, so a repeated click advances to the next unit.
  private lastMovedToUnitId = new Map<number, number>();

  constructor(private messageService: MessageService,
              private gwtAngularService: GwtAngularService,
              private renderService: BabylonRenderServiceAccessImpl,
              private planetServers: PlanetServersService) {
    super();
  }

  ngOnInit(): void {
    this.load();
    // Whatever the default above says, said once here rather than duplicated as a second timer.
    this.onAutoRefreshChange();
  }

  ngOnDestroy(): void {
    this.stopAutoRefresh();
  }

  /**
   * True only while the game engine is running, same test the user table makes. Opened through the
   * backend URL the WASM client never boots, so there is no camera to move.
   */
  gameAvailable(): boolean {
    const facade = this.gwtAngularService.gwtAngularFacade;
    return !!facade && !!facade.baseItemUiService && !!facade.gameUiControl;
  }

  /** Every row keeps its button; a row that cannot be looked at shows it greyed out. */
  canScrollTo(row: ConnectionRow): boolean {
    return row.baseX !== null && row.baseY !== null && this.gameAvailable() && row.planetPath === getPlanetPath();
  }

  scrollToTitle(row: ConnectionRow): string {
    if (row.baseId === null) {
      return 'This player owns no base to move to';
    }
    if (row.baseX === null || row.baseY === null) {
      return 'This base has no items left on the planet';
    }
    if (!this.gameAvailable()) {
      return 'No running game - open the editor from inside the game to move the camera';
    }
    if (row.planetPath !== getPlanetPath()) {
      return `This base is on ${row.planetName}, the running game is not`;
    }
    return 'Move the camera to this base - click again for the next unit';
  }

  /**
   * Puts the camera on one of the base's units; repeated clicks cycle through them, the same way the
   * Users tab does it. The panel stays open on purpose - the point is walking down the list and
   * looking at one base after another.
   */
  scrollTo(row: ConnectionRow): void {
    if (!this.canScrollTo(row)) {
      return;
    }
    const baseId = row.baseId!;
    const facade = this.gwtAngularService.gwtAngularFacade;
    // Scan the whole planet: the worker simulates all bases, so the full item buffer is available
    // regardless of what is currently on screen.
    const size = facade.gameUiControl.getPlanetConfig().getSize();
    const bottomLeft = GwtInstance.newDecimalPosition(0, 0);
    const topRight = GwtInstance.newDecimalPosition(size.getX(), size.getY());
    const units = facade.baseItemUiService.getVisibleNativeSyncBaseItemTickInfos(bottomLeft, topRight)
      .filter(info => info.baseId === baseId)
      // Stable order so cycling is deterministic across clicks even as units move.
      .sort((a, b) => a.id - b.id);
    if (units.length === 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'No units found',
        detail: `Base ${baseId} has no units on the planet.`
      });
      return;
    }
    const lastId = this.lastMovedToUnitId.get(baseId);
    let nextIdx = 0;
    if (lastId !== undefined) {
      const lastIdx = units.findIndex(u => u.id === lastId);
      nextIdx = lastIdx >= 0 ? (lastIdx + 1) % units.length : 0;
    }
    const next = units[nextIdx];
    this.lastMovedToUnitId.set(baseId, next.id);
    this.renderService.setViewFieldCenter(next.x, next.y);
  }

  onAutoRefreshChange(): void {
    // Always from a clean slate, so a second call can never leave a timer running unreferenced.
    this.stopAutoRefresh();
    if (this.autoRefresh) {
      this.refreshTimer = setInterval(() => this.load(), 5000);
    }
  }

  load(): void {
    this.loading = true;
    this.planetServers.askAll(adapter => new ConnectionMgmtControllerClient(adapter).openConnections())
      .then(answers => {
        const failed = answers.filter(answer => answer.result === null);
        if (failed.length === answers.length) {
          throw failed[0].error;
        }
        this.unreachable = failed.map(answer => answer.server.name);
        const now = Date.now();
        this.rows = answers.flatMap(({server, result}) => result === null
          ? this.rows.filter(row => row.planetPath === server.path)
          : result.map(info => OpenConnectionsComponent.toRow(info, server, now)));
        this.systemOnlyCount = this.rows.filter(row => row.system && !row.game).length;
        this.loading = false;
      })
      .catch((reason: any) => {
        this.loading = false;
        this.messageService.add({
          severity: 'error',
          summary: 'Failed to load open connections',
          detail: reason?.message ?? reason,
          sticky: true
        });
      });
  }

  private stopAutoRefresh(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private static toRow(info: OpenConnectionInfo, server: PlanetServerInfo, now: number): ConnectionRow {
    const opened = OpenConnectionsComponent.earliest([
      info.systemConnectionOpened, info.gameConnectionOpened]);
    const lastMessage = OpenConnectionsComponent.latest([
      info.systemLastMessageSent, info.systemLastMessageReceived,
      info.gameLastMessageSent, info.gameLastMessageReceived]);
    // Idle is the player, not the socket: the sockets exchange a tick every second whatever the
    // player does, which made this column 1 s for everybody. Without any action yet it counts from
    // the moment the game connection opened.
    const lastAction = OpenConnectionsComponent.latest([info.gameLastPlayerAction]);
    const idleFrom = lastAction ?? OpenConnectionsComponent.latest([info.gameConnectionOpened]);
    const idleSeconds = idleFrom === null ? -1 : Math.floor((now - idleFrom) / 1000);
    const socketText = lastMessage === null ? 'no message on either socket' : `last socket message ${new Date(lastMessage).toLocaleTimeString()}`;
    const hasBase = info.baseId !== null && info.baseId !== undefined;
    return {
      rowKey: `${server.path}|${info.userId}`,
      planetPath: server.path,
      planetName: server.name,
      userId: info.userId,
      name: info.name ? info.name : '',
      system: info.systemConnectionOpened !== null && info.systemConnectionOpened !== undefined,
      game: info.gameConnectionOpened !== null && info.gameConnectionOpened !== undefined,
      client: info.recorder ? 'recorder' : 'page',
      baseId: hasBase ? info.baseId : null,
      baseText: hasBase ? `${info.baseName} (${info.itemCount})` : 'none',
      baseTitle: hasBase
        ? `Base ${info.baseId} - ${info.itemCount} units and buildings`
        : 'This player owns no base',
      itemCount: hasBase ? info.itemCount : -1,
      level: info.levelNumber !== null && info.levelNumber !== undefined ? info.levelNumber : -1,
      levelText: info.levelNumber !== null && info.levelNumber !== undefined ? String(info.levelNumber) : '—',
      deviceText: deviceText(info.userAgent),
      deviceTitle: info.userAgent ? info.userAgent : 'The handshake carried no user agent',
      baseX: info.baseX !== null && info.baseX !== undefined ? info.baseX : null,
      baseY: info.baseY !== null && info.baseY !== undefined ? info.baseY : null,
      openedMillis: opened === null ? 0 : opened,
      openedText: opened === null ? '—' : OpenConnectionsComponent.duration(now - opened),
      openedTitle: opened === null ? '' : new Date(opened).toLocaleString(),
      idleSeconds,
      idleText: idleSeconds < 0 ? '—' : (lastAction === null ? 'no action, ' : '') + OpenConnectionsComponent.duration(idleSeconds * 1000),
      idleTitle: (lastAction === null
        ? 'No order, build or sale since the game connection opened'
        : 'Last order, build or sale ' + new Date(lastAction).toLocaleString()) + ' - ' + socketText,
    };
  }

  /**
   * The generated client types these as Date, but they arrive from JSON as epoch numbers - the
   * server serialises java.util.Date that way. Reading them through Number() copes with both.
   */
  private static millis(value: any): number | null {
    if (value === null || value === undefined) {
      return null;
    }
    const millis = value instanceof Date ? value.getTime() : Number(new Date(value as any));
    return isNaN(millis) ? null : millis;
  }

  private static earliest(values: any[]): number | null {
    return values
      .map(value => OpenConnectionsComponent.millis(value))
      .filter((millis): millis is number => millis !== null)
      .reduce((a: number | null, b: number) => a === null || b < a ? b : a, null);
  }

  private static latest(values: any[]): number | null {
    return values
      .map(value => OpenConnectionsComponent.millis(value))
      .filter((millis): millis is number => millis !== null)
      .reduce((a: number | null, b: number) => a === null || b > a ? b : a, null);
  }

  /** Readable at a glance; the exact timestamp lives in the column's tooltip. */
  private static duration(millis: number): string {
    const seconds = Math.floor(millis / 1000);
    if (seconds < 60) {
      return `${seconds} s`;
    }
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) {
      return `${minutes} min`;
    }
    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
      return `${hours} h ${minutes % 60} min`;
    }
    return `${Math.floor(hours / 24)} d ${hours % 24} h`;
  }
}
