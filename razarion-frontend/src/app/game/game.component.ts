import {Component, effect, ElementRef, HostBinding, HostListener, NgZone, OnInit, ViewChild, Injector} from '@angular/core';
import {NgClass, NgTemplateOutlet} from '@angular/common';
import {reportStartupTiming} from './tracking/startup-timing';
import {StartupPayloadProbe} from './tracking/startup-payload';
import {FirstInteractionTrackerService} from './tracking/first-interaction-tracker.service';
import {ActivatedRoute} from '@angular/router';
import {environment} from 'src/environments/environment';
import {DirectorService} from './director/director.service';
import {ReplayService} from './replay/replay.service';

import {ScreenCoverComponent} from "./screen-cover/screen-cover.component";
import {GwtAngularService} from "../gwtangular/GwtAngularService";
import {BabylonRenderServiceAccessImpl} from './renderer/babylon-render-service-access-impl.service';
import {EditorModel} from '../editor/editor-model';
import {QuestCockpitComponent} from './cockpit/quest/quest-cockpit.component';
import {EditorPanelComponent} from '../editor/editor-panel/editor-panel.component';
import {MainCockpitComponent} from './cockpit/main/main-cockpit.component';
import {CrashPanelComponent} from '../editor/crash-panel/crash-panel.component';
import {ModelDialogPresenterImpl} from './model-dialog-presenter.impl';
import {ActionService} from './action.service';
import {ItemCockpitComponent} from './cockpit/item/item-cockpit.component';
import {Dialog} from 'primeng/dialog';
import {TooltipModule} from 'primeng/tooltip';
import {EditorDialogComponent} from '../editor/editor-dialog/editor-dialog.component';
import {DrawerModule} from 'primeng/drawer';
import {CockpitDisplayService} from './cockpit/cockpit-display.service';
import {UiSettingsService} from './ui-settings.service';
import {CompactLayoutService, CompactPanel} from './cockpit/compact-layout.service';
import {InventoryComponent} from './inventory/inventory.component';
import {UnlockComponent} from './unlock/unlock.component';
import {UserService} from '../auth/user.service';
import {ChatCockpitComponent} from './cockpit/chat/chat-cockpit.component';
import {EmoteBarComponent} from './emote/emote-bar.component';
import {EmoteService} from './emote/emote.service';
import {InfoDialogComponent} from './info-dialog/info-dialog.component';
import {BabylonAudioService} from './renderer/babylon-audio.service';
import {ServerRestartComponent} from './server-restart/server-restart.component';
import {PlanetChangeComponent} from './planet-change/planet-change.component';
import {RadarComponent} from './cockpit/main/radar/radar.component';
import {MinimapNavComponent} from './cockpit/main/radar/minimap-nav.component';
import {SelectionShortcutsService} from './selection-shortcuts.service';
import {TouchSelectionModeService} from './renderer/touch-selection-mode.service';
import {RadarState} from '../gwtangular/GwtAngularFacade';
import {notifyAngularReady} from '../wasm-boot';
import {OrderFollowService} from './order-follow.service';
import {StartBuilderSelectService} from './start-builder-select.service';
import {CommunityTickerComponent} from './cockpit/community-ticker/community-ticker.component';


import {ProgressSaveService} from './progress/progress-save.service';
@Component({
  templateUrl: 'game.component.html',
  imports: [
    ScreenCoverComponent,
    EditorPanelComponent,
    DrawerModule,
    MainCockpitComponent,
    QuestCockpitComponent,
    Dialog,
    EditorDialogComponent,
    ItemCockpitComponent,
    InventoryComponent,
    UnlockComponent,
    ChatCockpitComponent,
    EmoteBarComponent,
    InfoDialogComponent,
    ServerRestartComponent,
    PlanetChangeComponent,
    RadarComponent,
    MinimapNavComponent,
    NgClass,
    NgTemplateOutlet,
    TooltipModule,
    CommunityTickerComponent
],
  styleUrls: ['game.component.scss']
})
export class GameComponent implements OnInit {
  @ViewChild('loadingComponent', {static: true})
  loadingComponent!: ScreenCoverComponent;
  @ViewChild('canvas', {static: true})
  canvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('mainCockpit', {static: true})
  mainCockpitComponent!: MainCockpitComponent;
  @ViewChild('questCockpitContainer', {static: true})
  questCockpitContainer!: QuestCockpitComponent;
  @ViewChild('chatCockpitComponent', {static: true})
  chatCockpitComponent!: ChatCockpitComponent;
  @ViewChild('serverRestartComponent', {static: true})
  serverRestartComponent!: ServerRestartComponent;
  @ViewChild('planetChangeComponent', {static: true})
  planetChangeComponent!: PlanetChangeComponent;
  @HostBinding("style.--cursor")
  cursor: string = '';

  editorModels: EditorModel[] = [];
  modelDialogPresenter: ModelDialogPresenterImpl;

  /**
   * The corner minimap on a phone. Large enough that the view field rectangle and the coloured item
   * dots (drawn at 0.4 * zoom pixels, so ~5px at the default zoom) can be told apart, small enough
   * to leave the playfield readable next to the icon bar.
   */
  protected readonly compactRadarSize = 104;
  protected expandedRadarSize = GameComponent.calculateExpandedRadarSize();
  protected radarExpanded = false;
  protected readonly WORKING = RadarState.WORKING;

  constructor(private gwtAngularService: GwtAngularService,
              public cockpitDisplayService: CockpitDisplayService,
              public compactLayout: CompactLayoutService,
              private babylonRenderServiceAccessImpl: BabylonRenderServiceAccessImpl,
              private babylonAudioService: BabylonAudioService,
              private injector: Injector,
              private actionService: ActionService,
              public selectionShortcuts: SelectionShortcutsService,
              public touchSelectionMode: TouchSelectionModeService,
              private userService: UserService,
              private directorService: DirectorService,
              private replayService: ReplayService,
              protected uiSettingsService: UiSettingsService,
              private route: ActivatedRoute,
              private firstInteractionTrackerService: FirstInteractionTrackerService,
              private startupPayloadProbe: StartupPayloadProbe,
              private zone: NgZone) {
    this.modelDialogPresenter = new ModelDialogPresenterImpl(this.zone, cockpitDisplayService);
    // Turning the chat off while its overlay is open would leave the layout believing a panel is
    // up: the panel itself goes invisible, but the minimap stays hidden behind nothing.
    this.uiSettingsService.chatVisible$.subscribe(visible => {
      if (!visible) {
        this.compactLayout.closeIfOpen('chat');
      }
    });
    // An expanded map covers the screen, and so does an opening panel. Leaving it expanded would
    // mean closing the panel uncovers a full-screen map the player did not ask for again.
    effect(() => {
      if (this.compactLayout.openPanel()) {
        this.radarExpanded = false;
      }
    });
  }

  /**
   * The expanded map is a square, so the short side of the screen decides. The margin keeps the
   * status strip, the quest line and the icon bar clear of it; the lower bound stops a very small
   * screen from expanding to something no bigger than the corner map.
   */
  private static calculateExpandedRadarSize(): number {
    if (typeof window === 'undefined') {
      return RadarComponent.WIDTH;
    }
    const short = Math.min(window.innerWidth, window.innerHeight);
    return Math.max(180, Math.min(short - 96, 420));
  }

  /**
   * The expanded map is the thing the player is looking at: it stands over the build tip and the
   * emote picker (.compact-radar-expanded), and an open picker is closed - it would sit behind the
   * map, open and out of reach (phone test, 2026-12-13).
   */
  protected toggleRadarExpanded(): void {
    this.radarExpanded = !this.radarExpanded;
    this.backdropPressed = false;
    if (this.radarExpanded) {
      this.injector.get(EmoteService).closePicker();
    }
  }

  /** A finger went down on the backdrop of the big map - see onRadarBackdropClick. */
  protected backdropPressed = false;

  /**
   * Closes the big map, but only for a tap that started on the backdrop. The tap on the corner map
   * that opens it ends in a click too, and by then the map has moved to the middle of the screen
   * and the backdrop is under the finger: it closed again at once (phone test, 2026-12-13).
   */
  protected onRadarBackdropClick(): void {
    if (this.backdropPressed) {
      this.radarExpanded = false;
    }
    this.backdropPressed = false;
  }

  @HostListener('window:resize')
  protected onWindowResize(): void {
    this.expandedRadarSize = GameComponent.calculateExpandedRadarSize();
  }

  /** The chat icon of the phone layout. Opening is measured - see CHAT_OPENED. */
  protected onChatIcon(): void {
    const opening = !this.compactLayout.isOpen('chat');
    const unread = this.compactLayout.chatUnread();
    this.compactLayout.toggle('chat');
    if (opening) {
      this.firstInteractionTrackerService.report('CHAT_OPENED', 'unread=' + (unread ? 'yes' : 'no'));
    }
  }

  /** The online count of the phone layout: opens the chat - measured apart from the chat icon. */
  protected onOnlineTap(): void {
    if (!this.compactLayout.isOpen('chat')) {
      this.compactLayout.open('chat');
      this.firstInteractionTrackerService.report('CHAT_OPENED', 'from=online');
    }
  }

  ngOnInit(): void {
    // Before anything else: where the seconds before this moment went. Half of the in-app sessions
    // never get further than roughly here, and until now nothing said whether they were spent
    // downloading or parsing.
    reportStartupTiming(this.firstInteractionTrackerService);
    // And what those seconds were spent downloading. Started here rather than from the renderer on
    // purpose: a session whose engine never runs still downloads, and it is the one we cannot see.
    this.startupPayloadProbe.start();
    this.userService.checkToken()
      .then(() => {
        this.initAndStart();
        // After a save or sign-in link: say how it went. Then whether this player is saved at all.
        const progressSaveService = this.injector.get(ProgressSaveService);
        progressSaveService.announceLinkOutcome();
        progressSaveService.loadState();
      });
  }

  private initAndStart(): void {
    this.gwtAngularService.crashListener = () => this.addEditorModel(new EditorModel("Crash Information Panel", CrashPanelComponent));
    this.gwtAngularService.gwtAngularFacade.modelDialogPresenter = this.modelDialogPresenter;
    this.babylonRenderServiceAccessImpl.setup(this.canvas.nativeElement);
    this.babylonAudioService.init();

    this.gwtAngularService.gwtAngularFacade.screenCover = this.loadingComponent;
    this.gwtAngularService.gwtAngularFacade.babylonRenderServiceAccess = this.babylonRenderServiceAccessImpl;
    this.gwtAngularService.gwtAngularFacade.mainCockpit = this.mainCockpitComponent;
    this.gwtAngularService.gwtAngularFacade.questCockpit = this.questCockpitContainer;
    // The island sale of level 9 waits for the level-up splash, so its notice is not hidden under it.
    this.questCockpitContainer.clearRegion.setBlocked(() => !!this.modelDialogPresenter.title || this.modelDialogPresenter.showNext);
    // So does the offer to save one's progress that comes with level 11.
    this.injector.get(ProgressSaveService).setBlocked(() => !!this.modelDialogPresenter.title || this.modelDialogPresenter.showNext);
    this.gwtAngularService.gwtAngularFacade.chatCockpit = this.chatCockpitComponent;
    this.gwtAngularService.gwtAngularFacade.serverRestartPresenter = this.serverRestartComponent;
    this.gwtAngularService.gwtAngularFacade.planetChangePresenter = this.planetChangeComponent;
    this.gwtAngularService.gwtAngularFacade.baseItemPlacerPresenter = this.babylonRenderServiceAccessImpl.createBaseItemPlacerPresenter();
    this.actionService.setRendererService(this.babylonRenderServiceAccessImpl);
    // Created with the game: from here on the camera goes along with the orders of a guided quest.
    this.injector.get(OrderFollowService);
    // And the builder of the start base comes selected.
    this.injector.get(StartBuilderSelectService);

    if (environment.gwtMock) {
      // Fetched only in the mock build. Injected in the constructor, this service was created for
      // every player, and through it the terrain editor and its thirty barrel imports of
      // @babylonjs/core were in everyone's first page load - for code that does nothing unless
      // environment.gwtMock is set.
      import('./game-mock.service').then(module =>
        this.injector.get(module.GameMockService).startGame(true, this));
    } else {
      this.startGame();
    }

    // Director mode (/director route): film the live world for social clips.
    // The game boots exactly as normal; this only hands camera control to the
    // DirectorService and starts it polling the studio command channel.
    if (this.route.snapshot.data['director']) {
      this.directorService.activate(this.babylonRenderServiceAccessImpl);
    }
    if (this.replayMode) {
      this.replayService.activate(this.babylonRenderServiceAccessImpl);
    }
  }

  /** Replay mode (/replay route): watching a recording, not playing - see ReplayService. */
  protected get replayMode(): boolean {
    return !!this.route.snapshot.data['replay'];
  }

  /** The badge in replay mode: what is played, and the moment of it. */
  protected get replayLabel(): string {
    const playhead = this.replayService.playhead();
    const baseId = this.replayService.baseId();
    if (playhead == null) {
      return 'REPLAY';
    }
    return `REPLAY · base ${baseId} · ${new Date(playhead).toLocaleTimeString()}`;
  }

  /**
   * The facade is wired, so the engine may call into it. The module itself has been downloading
   * since main.ts, long before this component existed - see wasm-boot.
   */
  private startGame(): void {
    notifyAngularReady();
  }

  getGameComponent(): GameComponent {
    return this;
  }

  /**
   * Whether a cockpit panel is on screen right now.
   * <p>
   * Two conditions, and both have to hold in compact mode: the game says the panel has something to
   * show, and the player has opened it. On the desktop only the first applies - there every panel
   * has its own corner and none of them is in the way.
   */
  protected isPanelVisible(panel: CompactPanel): boolean {
    const available = this.isPanelAvailable(panel);
    if (!this.compactLayout.compact()) {
      return available;
    }
    return available && this.compactLayout.isOpen(panel);
  }

  /**
   * Whether the game has this panel to show at all. The chat additionally answers to the settings
   * dialog: the cockpit flag says a chat exists, the setting says the player wants to look at it.
   * Also read by the template, which must not offer an icon for a panel that cannot open.
   */
  protected isPanelAvailable(panel: CompactPanel): boolean {
    // The cockpit, the quest and the chat would be the watcher's, who is nobody here
    if (this.replayMode) {
      return false;
    }
    switch (panel) {
      case 'main':
        return this.cockpitDisplayService.showMainCockpit;
      case 'item':
        return this.cockpitDisplayService.showItemCockpit;
      case 'quest':
        return this.cockpitDisplayService.showQuestCockpit;
      case 'chat':
        return this.cockpitDisplayService.showChatCockpit && this.uiSettingsService.chatVisible;
    }
  }

  /**
   * The two panels a player still has the field in mind behind: the build menu, which opens itself
   * as soon as a builder is selected, and the quest they tapped open to read. Both are short, so
   * the map can move up out from behind them instead of going away - see .compact-radar-docked.
   * <p>
   * The menu and the chat are the other kind: panels you open, read and close again, tall enough
   * to reach the top of the screen, and with nothing on them a map helps with. Those still hide it.
   */
  protected isRadarDocked(): boolean {
    const panel = this.compactLayout.openPanel();
    return panel === 'item' || panel === 'quest';
  }

  /** A map behind an opaque panel is worse than no map: it would take taps meant for the panel. */
  protected isRadarHidden(): boolean {
    return this.compactLayout.openPanel() !== null && !this.isRadarDocked();
  }

  /** True while a director recording is running — drives the REC badge. */
  protected get recording(): boolean {
    return this.directorService.recording();
  }

  /** Only director mode shows the channel badge; a player must never see it. */
  protected get directorMode(): boolean {
    return !!this.route.snapshot.data['director'];
  }

  /**
   * What the badge says. The studio can only report clients whose polls reached the server, so a
   * client rejected at the door is invisible over there and has to say so here.
   */
  protected get directorChannel(): string {
    switch (this.directorService.channelState()) {
      case 'connected': return 'DIRECTOR · Studio verbunden';
      case 'unauthorized': return 'DIRECTOR · nicht als Admin angemeldet — in DIESEM Tab anmelden';
      case 'disabled': return 'DIRECTOR · auf diesem Server abgeschaltet';
      case 'offline': return 'DIRECTOR · Server antwortet nicht';
      default: return 'DIRECTOR · verbinde…';
    }
  }

  protected get directorChannelOk(): boolean {
    return this.directorService.channelState() === 'connected';
  }

  openInventory() {
    this.cockpitDisplayService.showInventory = true;
  }

  openUnlock() {
    this.cockpitDisplayService.showUnlock = true;
  }

  addEditorModel(editorModel: EditorModel) {
    this.editorModels.push(editorModel);
    this.cockpitDisplayService.showQuestCockpit = false;
    this.cockpitDisplayService.showChatCockpit = false;
  }

  removeEditorModel(editorModel: EditorModel) {
    this.editorModels.splice(this.editorModels.indexOf(editorModel), 1);
  }

}

