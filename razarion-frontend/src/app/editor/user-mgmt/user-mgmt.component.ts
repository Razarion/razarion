import {Component, OnDestroy, OnInit} from '@angular/core';
import {EditorPanel} from '../editor-model';
import {HttpClient as HttpClientAdapter, PlanetServerInfo, QuestBackendInfo, UserBackendInfo, UserMgmtControllerClient} from 'src/app/generated/razarion-share';
import {TypescriptGenerator} from 'src/app/backend/typescript-generator';
import {PlanetServersService} from 'src/app/backend/planet-servers.service';
import {getPlanetPath} from 'src/app/auth/planet-path';
import {mergePlanetUsers, PlanetUser} from './merge-planet-users';
import {MessageService} from 'primeng/api';
import {HttpClient} from '@angular/common/http';
import {QuestCockpitComponent} from "../../game/cockpit/quest/quest-cockpit.component";
import {ButtonModule} from 'primeng/button';
import {InputNumberModule} from 'primeng/inputnumber';
import {LevelComponent} from '../common/level/level.component';
import {TableModule} from 'primeng/table';
import { CommonModule, DatePipe } from '@angular/common';
import {ChipModule} from 'primeng/chip';
import {FormsModule} from '@angular/forms';
import {Select} from 'primeng/select';
import {ToolbarModule} from 'primeng/toolbar';
import {InputText} from 'primeng/inputtext';
import {RippleModule} from 'primeng/ripple';
import {DialogModule} from 'primeng/dialog';
import {GwtAngularService} from 'src/app/gwtangular/GwtAngularService';
import {GwtInstance} from 'src/app/gwtangular/GwtInstance';
import {BabylonRenderServiceAccessImpl} from '../../game/renderer/babylon-render-service-access-impl.service';

/**
 * A user as the table shows it: under a list heading, and keyed by list as well, since a new player
 * who just registered is in both lists. The row is the DTO itself, so edits land on it.
 */
type UserRow = PlanetUser & { listName: string; rowKey: string; heading?: string };

/** A column the table can be sorted by, a click on its heading. */
export type UserSortField = 'lastLogin' | 'creation' | 'name' | 'callSign' | 'level' | 'base' | 'email';

/** Dates, level and base start with the highest first, the texts with A. */
const DESCENDING_FIRST: UserSortField[] = ['lastLogin', 'creation', 'level', 'base'];

/** Typing pauses this long before the search goes out, so a name is one request and not six. */
const SEARCH_DELAY_MS = 300;

/**
 * The user table no longer holds every user: in November 2026 that was some 3000 rows, growing by
 * 300 a day of an ad campaign, and the backend page froze on it. Without a search it shows the ten
 * newest players, the ten newest registrations and the ten newest saves (mail link - no email
 * is kept, so they are not among the registrations); the search goes to the server
 * (UserService.searchUserBackendInfos) and also finds the call sign the chat shows. Who is online
 * is the Connections tab's business. Cleaning up anonymous users went with the full list - the
 * server does that on its own (UserRepository, the unregistered cleanup).
 */
@Component({
  selector: 'user-mgmt',
  imports: [
    ButtonModule,
    InputNumberModule,
    LevelComponent,
    TableModule,
    DatePipe,
    Select,
    ChipModule,
    FormsModule,
    CommonModule,
    ToolbarModule,
    InputText,
    RippleModule,
    DialogModule
],
  templateUrl: './user-mgmt.component.html',
  styles: [`
    /* Zebra-stripe the key/value rows of the expanded detail block for readability. */
    .um-detail > div { padding: 0.2rem 0.5rem; border-radius: 4px; }
    .um-detail > div:nth-child(even) { background: rgba(255, 255, 255, 0.05); }
  `]
})
export class UserMgmtComponent extends EditorPanel implements OnInit, OnDestroy {
  rows: UserRow[] = [];
  /** The rows in the server's order; {@link rows} is this, sorted. */
  private loadedRows: UserRow[] = [];
  sortField: UserSortField | null = null;
  /** 1 ascending, -1 descending. */
  sortOrder = 1;
  /** Users in the table, headings not counted. */
  userCount = 0;
  searchText = '';
  loading = false;
  readonly searchLimit = 50;
  questOptions: { label: string, questId: number }[] = [];
  private userMgmtControllerClient: UserMgmtControllerClient;
  private servers: PlanetServerInfo[] = [];
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  /** Only the newest request may fill the table; an older answer arriving late is dropped. */
  private loadSequence = 0;
  showDeleteDialog = false;
  userToDelete: PlanetUser | null = null;
  // Per base: last unit id the camera jumped to, so a repeated "Move to" advances to the next unit.
  private lastMovedToUnitId = new Map<number, number>();
  // Rows whose game history is in flight, so a second expand does not fire a second query.
  private loadingHistoryUserIds = new Set<string>();


  constructor(private messageService: MessageService,
              private gwtAngularService: GwtAngularService,
              private renderService: BabylonRenderServiceAccessImpl,
              private planetServers: PlanetServersService,
              httpClient: HttpClient) {
    super();
    this.userMgmtControllerClient = new UserMgmtControllerClient(TypescriptGenerator.generateHttpClientAdapter(httpClient))
  }

  ngOnInit(): void {
    this.planetServers.servers().then(servers => this.servers = servers);
    this.loadAllQuestOptions();
  }


  private loadAllQuestOptions() {
    this.userMgmtControllerClient.getQuestBackendInfos().then(questBackendInfos => {
      this.questOptions.length = 0;
      questBackendInfos.forEach(questBackendInfo => {
        this.questOptions.push({label: this.questBackendInfo2Option(questBackendInfo), questId: questBackendInfo.id})
      });
      this.loadUsers();
    }).catch(err =>
      this.messageService.add({
        severity: 'error',
        summary: `Can not load quest backend infos`,
        detail: err.message,
        sticky: true
      }));
  }

  private questBackendInfo2Option(questBackendInfo: QuestBackendInfo): string {
    return ` lvl: ${questBackendInfo.levelNumber} ${QuestCockpitComponent.conditionTriggerToTitle(questBackendInfo.conditionConfig?.conditionTrigger)} '${questBackendInfo.id}'`
  }

  ngOnDestroy(): void {
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer);
    }
  }

  /** The server searches from two characters on; below that the default lists show. */
  searching(): boolean {
    return this.searchText.trim().length >= 2;
  }

  onSearchChanged(): void {
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer);
    }
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      this.loadUsers();
    }, SEARCH_DELAY_MS);
  }

  private loadUsers(): void {
    const sequence = ++this.loadSequence;
    this.loading = true;
    const query = this.searchText.trim();
    const lists: Promise<UserRow[]> = this.searching()
      ? this.askAll(client => client.searchUserBackendInfos({query}))
        .then(users => UserMgmtComponent.toRows(users, `Search "${query}"`))
      : Promise.all([
        this.askAll(client => client.getNewestUserBackendInfos()),
        this.askAll(client => client.getNewestRegisteredUserBackendInfos()),
        this.askAll(client => client.getNewestSavedUserBackendInfos())
      ]).then(([newest, registered, saved]) => [
        ...UserMgmtComponent.toRows(newest, 'Newest players'),
        ...UserMgmtComponent.toRows(saved, 'Newest saves'),
        ...UserMgmtComponent.toRows(registered, 'Newest registrations')
      ]);
    lists.then(rows => {
      if (sequence === this.loadSequence) {
        this.loadedRows = rows;
        this.rows = UserMgmtComponent.sortRows(rows, this.sortField, this.sortOrder);
        this.userCount = rows.filter(row => !row.heading).length;
      }
    }).catch(err =>
      this.messageService.add({
        severity: 'error',
        summary: `Can not load user infos`,
        detail: err.message,
        sticky: true
      })).finally(() => {
      if (sequence === this.loadSequence) {
        this.loading = false;
      }
    });
  }

  /** The list from every planet's server, for the bases and the connections; one of them is enough. */
  private askAll(call: (client: UserMgmtControllerClient) => Promise<UserBackendInfo[]>): Promise<PlanetUser[]> {
    return this.planetServers.askAll((adapter: HttpClientAdapter) => call(new UserMgmtControllerClient(adapter)))
      .then(answers => {
        const failed = answers.filter(answer => answer.result === null);
        if (failed.length === answers.length) {
          throw failed[0].error;
        }
        if (failed.length > 0) {
          this.messageService.add({
            severity: 'warn',
            summary: `${failed.map(answer => answer.server.name).join(', ')} does not answer`,
            detail: `Bases and connections there are missing in the list.`
          });
        }
        return mergePlanetUsers(answers);
      });
  }

  /**
   * The server of the planet the player's level belongs to: level, quests, unlocks and crystals reach
   * his running game and his base only there.
   */
  private clientOf(user: UserBackendInfo): UserMgmtControllerClient {
    const server = this.servers.find(planetServer => planetServer.planetId === user.planetId);
    return server ? new UserMgmtControllerClient(this.planetServers.adapter(server.path)) : this.userMgmtControllerClient;
  }

  /**
   * A click on a column heading: the first sorts by it (dates, level and base highest first), the
   * next turns the order round. A reload keeps the sort.
   */
  onSort(field: UserSortField): void {
    if (this.sortField === field) {
      this.sortOrder = -this.sortOrder;
    } else {
      this.sortField = field;
      this.sortOrder = DESCENDING_FIRST.includes(field) ? -1 : 1;
    }
    this.rows = UserMgmtComponent.sortRows(this.loadedRows, this.sortField, this.sortOrder);
  }

  sortIcon(field: UserSortField): string {
    if (this.sortField !== field) {
      return 'pi pi-sort-alt opacity-40';
    }
    return this.sortOrder > 0 ? 'pi pi-sort-amount-up-alt' : 'pi pi-sort-amount-down';
  }

  /**
   * Sorts the users inside each list and leaves the lists where they are: the table shows several
   * lists under their headings, and one sort across all of them would pull the players out from
   * under their heading. Users without a value - never logged in, no email - go last either way.
   */
  static sortRows(rows: UserRow[], field: UserSortField | null, order: number): UserRow[] {
    if (!field) {
      return rows;
    }
    const result: UserRow[] = [];
    let group: UserRow[] = [];
    const flush = () => {
      result.push(...group.sort((a, b) => UserMgmtComponent.compare(a, b, field, order)));
      group = [];
    };
    for (const row of rows) {
      if (row.heading) {
        flush();
        result.push(row);
      } else {
        group.push(row);
      }
    }
    flush();
    return result;
  }

  private static compare(a: UserBackendInfo, b: UserBackendInfo, field: UserSortField, order: number): number {
    const va = UserMgmtComponent.sortValue(a, field);
    const vb = UserMgmtComponent.sortValue(b, field);
    if (va === null || vb === null) {
      return va === vb ? 0 : va === null ? 1 : -1;
    }
    const diff = typeof va === 'string' ? va.localeCompare(vb as string) : va - (vb as number);
    return diff * order;
  }

  private static sortValue(user: UserBackendInfo, field: UserSortField): string | number | null {
    const time = (date: Date | string | null | undefined) => date ? new Date(date).getTime() : null;
    const text = (value: string | null | undefined) => value ? value.toLowerCase() : null;
    switch (field) {
      case 'lastLogin':
        return time(user.systemConnectionOpened);
      case 'creation':
        return time(user.creationDate);
      case 'name':
        return text(user.name);
      case 'callSign':
        return text(user.callSign);
      case 'level':
        return user.levelNumber ?? null;
      case 'base':
        return user.baseId ? 1 : 0;
      case 'email':
        // A saved player has no email; he sorts by his save, after every address.
        return user.email ? text(user.email) : user.progressSavedDate ? '￿' + new Date(user.progressSavedDate).toISOString() : null;
    }
  }

  /** An empty list has no heading either, so a search that finds nobody shows the table's empty message. */
  static toRows(users: PlanetUser[], listName: string): UserRow[] {
    if (users.length === 0) {
      return [];
    }
    return [
      // The heading over a list, a row of its own; it carries no user.
      {heading: listName, rowKey: listName} as UserRow,
      ...users.map(user => Object.assign(user, {listName, rowKey: `${listName}|${user.userId}`}))
    ];
  }

  /**
   * The history is one Mongo query per user, so the list arrives without it and a row fetches its
   * own when it is opened. Kept once fetched: reopening the same row should not query again.
   */
  onRowExpand(userBackendInfo: UserBackendInfo): void {
    if (userBackendInfo.gameHistoryEntries || this.loadingHistoryUserIds.has(userBackendInfo.userId)) {
      return;
    }
    this.loadingHistoryUserIds.add(userBackendInfo.userId);
    this.userMgmtControllerClient.getGameHistory(userBackendInfo.userId)
      .then(gameHistoryEntries => {
        userBackendInfo.gameHistoryEntries = gameHistoryEntries;
        this.loadingHistoryUserIds.delete(userBackendInfo.userId);
      })
      .catch(err => {
        this.loadingHistoryUserIds.delete(userBackendInfo.userId);
        this.messageService.add({
          severity: 'error',
          summary: `Can not load game history`,
          detail: err.message,
          sticky: true
        });
      });
  }

  historyLoading(userBackendInfo: UserBackendInfo): boolean {
    return this.loadingHistoryUserIds.has(userBackendInfo.userId);
  }

  onSaveLevel(userBackendInfo: UserBackendInfo): void {
    this.clientOf(userBackendInfo).setLevel(userBackendInfo.userId, userBackendInfo.levelId)
      // The level decides the planet, and with it the server of the next change
      .then(() => this.loadUsers()).catch(err =>
      this.messageService.add({
        severity: 'error',
        summary: `Can not save level`,
        detail: err.message,
        sticky: true
      }));
  }

  onSetLevelResetQuests(userBackendInfo: UserBackendInfo): void {
    this.clientOf(userBackendInfo).setLevelResetQuests(userBackendInfo.userId, userBackendInfo.levelId)
      .then(() => {
        this.messageService.add({
          severity: 'success',
          summary: `Level set & quests reset`,
          detail: `All quests before the level are passed, the first quest of the level is active.`
        });
        this.loadUsers();
      })
      .catch(err =>
        this.messageService.add({
          severity: 'error',
          summary: `Can not set level & reset quests`,
          detail: err.message,
          sticky: true
        }));
  }

  onSaveCrystals(userBackendInfo: UserBackendInfo): void {
    this.clientOf(userBackendInfo).setCrystals(userBackendInfo.userId, userBackendInfo.crystals).catch(err =>
      this.messageService.add({
        severity: 'error',
        summary: `Can not save crystals`,
        detail: err.message,
        sticky: true
      }));
  }

  onSaveCompletedQuestIds(userBackendInfo: UserBackendInfo): void {
    this.clientOf(userBackendInfo).setCompletedQuests(userBackendInfo.userId, userBackendInfo.completedQuestIds).catch(err =>
      this.messageService.add({
        severity: 'error',
        summary: `Can not save completed quests`,
        detail: err.message,
        sticky: true
      }));
  }

  onSaveUnlockedIds(userBackendInfo: UserBackendInfo): void {
    this.clientOf(userBackendInfo).setUnlocked(userBackendInfo.userId, userBackendInfo.unlockedIds).catch(err =>
      this.messageService.add({
        severity: 'error',
        summary: `Can not save completed quests`,
        detail: err.message,
        sticky: true
      }));
  }

  onSaveActiveQuest(userBackendInfo: UserBackendInfo) {
    if (userBackendInfo.activeQuest || userBackendInfo.activeQuest === 0) {
      this.clientOf(userBackendInfo).activateQuest(userBackendInfo.userId, userBackendInfo.activeQuest).catch(err =>
        this.messageService.add({
          severity: 'error',
          summary: `Can not active quest`,
          detail: err.message,
          sticky: true
        }));
    } else {
      this.clientOf(userBackendInfo).deactivateQuest(userBackendInfo.userId).catch(err =>
        this.messageService.add({
          severity: 'error',
          summary: `Can not deactive quest`,
          detail: err.message,
          sticky: true
        }));
    }
  }

  removeUnlockedId(user: UserBackendInfo, unlockedId: number) {
    user.unlockedIds = user.unlockedIds.filter(id => id !== unlockedId);
  }

  removeQuestId(user: UserBackendInfo, questId: number) {
    user.completedQuestIds = user.completedQuestIds.filter(id => id !== questId);
  }

  refresh() {
    this.loadUsers();
  }

  askDeleteUser(userBackendInfo: PlanetUser) {
    this.userToDelete = userBackendInfo;
    this.showDeleteDialog = true;
  }

  cancelDeleteUser() {
    this.showDeleteDialog = false;
    this.userToDelete = null;
  }

  confirmDeleteUser() {
    if (!this.userToDelete) {
      return;
    }
    const userId = this.userToDelete.userId;
    this.deleteOnAllPlanets(this.userToDelete)
      .then(() => {
        this.messageService.add({
          severity: 'success',
          summary: `User deleted`,
          detail: `User '${userId}' and its base were deleted.`
        });
        this.cancelDeleteUser();
        this.loadUsers();
      })
      .catch(err => {
        this.messageService.add({
          severity: 'error',
          summary: `Can not delete user`,
          detail: err.message,
          sticky: true
        });
        this.cancelDeleteUser();
      });
  }

  /**
   * Every server deletes the base on its own planet; the user goes with the first call. The one with the
   * base comes first: if it does not answer, nothing is deleted yet and the user is still in the list.
   */
  private async deleteOnAllPlanets(user: PlanetUser): Promise<void> {
    const servers = [...await this.planetServers.servers()]
      .sort((a, b) => Number(b.path === user.basePlanet?.path) - Number(a.path === user.basePlanet?.path));
    for (const server of servers) {
      await new UserMgmtControllerClient(this.planetServers.adapter(server.path)).deleteUser(user.userId);
    }
  }

  /** The base is on the planet of the running game; the ids of another planet's bases mean others here. */
  canMoveTo(user: PlanetUser): boolean {
    return this.gameAvailable() && user.basePlanet?.path === getPlanetPath();
  }

  // True only while the game engine is running (in-game editor). Opened via the backend URL the WASM
  // client never boots, so there is no camera to move — the "Move to" button stays disabled there.
  gameAvailable(): boolean {
    const facade = this.gwtAngularService.gwtAngularFacade;
    return !!facade && !!facade.baseItemUiService && !!facade.gameUiControl;
  }

  // Scrolls the camera to a unit of the user's base. Repeated clicks cycle through that base's units.
  moveToBase(userBackendInfo: PlanetUser): void {
    const baseId = userBackendInfo.baseId;
    if (baseId === null || baseId === undefined || !this.canMoveTo(userBackendInfo)) {
      return;
    }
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
        summary: `No units found`,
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
}
