import {Component, NgZone} from '@angular/core';
import {MainCockpit, RadarState} from "../../../gwtangular/GwtAngularFacade";
import {GameComponent} from '../../game.component';
import {PointerEventTypes, PointerInfo} from '@babylonjs/core/Events/pointerEvents';
import {Observer} from '@babylonjs/core/Misc/observable';
import {Nullable} from '@babylonjs/core/types';
import {BabylonRenderServiceAccessImpl} from '../../renderer/babylon-render-service-access-impl.service';
import {RadarComponent} from './radar/radar.component';
import {MinimapNavComponent} from './radar/minimap-nav.component';
import { CommonModule, NgClass } from '@angular/common';
import {TooltipModule} from 'primeng/tooltip';
import {Button} from 'primeng/button';
import {Dialog} from 'primeng/dialog';
import {LoginComponent} from '../../../auth/login/login.component';
import {UserService} from '../../../auth/user.service';
import {FirstInteractionTrackerService} from '../../tracking/first-interaction-tracker.service';
import {UserComponent} from '../../../auth/user/user.component';
import {CockpitDisplayService} from '../cockpit-display.service';
import {SetNameComponent} from '../../../auth/set-name/set-name.component';
import {SettingsComponent} from '../settings/settings.component';
import {TechTreeComponent} from '../techtree/tech-tree.component';
import {GwtAngularService} from '../../../gwtangular/GwtAngularService';
import {CompactLayoutService} from '../compact-layout.service';
import {SaveProgressComponent} from '../../progress/save-progress.component';
import {ProgressSaveService} from '../../progress/progress-save.service';
import {PresenceService} from '../../presence/presence.service';
import {MessageService} from 'primeng/api';
import {TipService} from '../../tip/tip.service';


@Component({
  selector: 'main-cockpit',
  templateUrl: 'main-cockpit.component.html',
  imports: [
    RadarComponent,
    MinimapNavComponent,
    NgClass,
    CommonModule,
    TooltipModule,
    Button,
    Dialog,
    LoginComponent,
    UserComponent,
    SetNameComponent,
    SettingsComponent,
    TechTreeComponent,
    SaveProgressComponent
  ],
  styleUrls: ['main-cockpit.component.scss']
})
export class MainCockpitComponent implements MainCockpit {
  editorDialog: boolean = false;
  showCursorPosition: boolean = false;
  cursorPosition?: string;
  private mouseObservable: Nullable<Observer<PointerInfo>> = null;
  levelNumber!: number;
  resources: number = 0;
  /**
   * Why the Razarion counter is worth looking at right now. EMPTY and FULL are the two states in
   * which the game stops responding to the player without saying so: broke, and the factories
   * quietly stop building; at the cap, and the harvesters bring in nothing. Both look the same
   * from the outside - the number does not move - which is how a player ends up staring at an
   * idle base wondering what is broken.
   */
  razarionState: 'OK' | 'EMPTY' | 'FULL' = 'OK';
  /**
   * Null until the first balance arrives, which suppresses the splash for that first update. A
   * player who joins already broke has not just run out of anything - the red field states it
   * without a splash claiming an event that did not happen. It also keeps the cockpit quiet
   * during startup, where the balance is 0 until a base exists.
   */
  private lastRazarionState: 'OK' | 'EMPTY' | 'FULL' | null = null;
  /**
   * An own factory stands still because the base cannot pay its next step (the server says so, see
   * SyncFactory.waitingForRazarion). The counter alone did not tell: the browser's count can show a
   * few Razarion the server does not have, and the factory just stopped (playtest 2026-12-28).
   */
  factoryWaitingForRazarion = false;
  /**
   * The cap, read once from the planet config. 0 means unlimited, so FULL can never trigger.
   * Null until the config is available, which keeps the very first update from claiming FULL.
   */
  private maxRazarion: number | null = null;
  // The planet the player is on, and whether it is PvP - read once the engine is up, see readPlanet
  planetName: string | null = null;
  planetPvp = false;
  displayHouseSpace = "";
  displayEnergyString = "";
  displayXp2LevelUp = "";
  /**
   * The same three readouts as numbers.
   * <p>
   * The strings above are what the phone menu shows and what the desktop showed until the cockpit
   * grew bars: "how close am I to the next level" and "how much power have I got left" are
   * questions a fraction answers slowly and a filled rail answers at a glance. Kept beside the
   * strings rather than replacing them - the compact menu still reads the strings, and the top bar
   * prints them next to its bars.
   */
  xp = 0;
  xp2LevelUp = 0;
  energyConsuming = 0;
  energyGenerating = 0;
  radarState!: RadarState;
  private radarSeen = false;
  private static readonly MAP_REVEAL_LEVEL = 4;
  WORKING = RadarState.WORKING;
  NO_POWER = RadarState.NO_POWER;
  blinkUnlockEnabled = false;
  /**
   * A level was reached that allows something the one before it did not, and the player has not
   * looked yet. Marks the tech tree and, on a phone, the menu it is behind.
   */
  techTreeNews = false;
  /** See offerNewBase. */
  showNewBaseOffer = false;
  /**
   * The mark stays until the tech tree is opened, but it only pings four times (the stylesheet) and
   * then stands still - a still ring asks for nothing the next real prompt has to compete with. It
   * comes from level 6 on only (MainCockpitService.FIRST_TECH_TREE_NEWS_LEVEL). This is the pause
   * that lets a mark already standing ping again for the next level's news.
   */
  private static readonly TECH_TREE_NEWS_RESTART_MILLIS = 50;
  private techTreeNewsTimeout: ReturnType<typeof setTimeout> | null = null;
  /** Cells in the power meter. An array because the template iterates it; the value is the index. */
  readonly powerSegments = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  constructor(public mainCockpitService: CockpitDisplayService,
              private zone: NgZone,
              private cockpitDisplayService: CockpitDisplayService,
              private gameComponent: GameComponent,
              private renderService: BabylonRenderServiceAccessImpl,
              private gwtAngularService: GwtAngularService,
              public compactLayout: CompactLayoutService,
              public userService: UserService,
              private firstInteractionTrackerService: FirstInteractionTrackerService,
              public progressSaveService: ProgressSaveService,
              public presenceService: PresenceService,
              private messageService: MessageService,
              private tipService: TipService) {
  }

  show(): void {
    this.zone.run(() => {
      this.cockpitDisplayService.showMainCockpit = true;
      this.cockpitDisplayService.showChatCockpit = true;
      this.presenceService.start();
    });
  }

  hide(): void {
    this.zone.run(() => {
      this.cockpitDisplayService.showMainCockpit = false;
      this.cockpitDisplayService.showChatCockpit = false;
    });
  }

  showRadar(radarState: RadarState): void {
    this.zone.run(() => {
      this.radarState = radarState;
      if (radarState !== RadarState.NONE) {
        this.radarSeen = true;
      }
    });
  }

  /**
   * Whether the minimap shows the whole planet or only Noob Island under clouds (MiniFog). Open for
   * good once the player has had a radar: losing its power takes the others off the map, not the
   * ground they have already seen. The level is the same rule across a reload, where the radar may
   * be gone - quests 361/362 build it on level 3, so every player on level 4 has had one.
   */
  get mapRevealed(): boolean {
    return this.radarSeen || (this.levelNumber ?? 0) >= MainCockpitComponent.MAP_REVEAL_LEVEL;
  }

  clean(): void {
    // TODO
  }

  displayEnergy(consuming: number, generating: number): void {
    this.zone.run(() => {
      this.energyConsuming = consuming;
      this.energyGenerating = generating;
      this.displayEnergyString = `${consuming} / ${generating}`;
    });
  }

  /**
   * Consumption has passed generation: the base is over its power budget. The one energy state
   * worth a colour, so the meter can say it without the player working the fraction out.
   */
  get powerOverloaded(): boolean {
    return this.energyConsuming > this.energyGenerating;
  }

  /**
   * How many cells of the power meter are lit - consumption as a share of generation, rounded up
   * so that drawing anything at all lights the first cell. Nothing generated yet but something
   * drawing is a full red row rather than an empty one: it is the worst case, not the emptiest.
   */
  get powerFilled(): number {
    const total = this.powerSegments.length;
    if (this.energyGenerating <= 0) {
      return this.energyConsuming > 0 ? total : 0;
    }
    return Math.min(total, Math.ceil(this.energyConsuming / this.energyGenerating * total));
  }

  /** Progress towards the next level, as a percentage for the rail under the top bar. */
  get xpPercent(): number {
    if (this.xp2LevelUp <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(100, this.xp / this.xp2LevelUp * 100));
  }

  displayItemCount(itemCount: number, usedHouseSpace: number, houseSpace: number): void {
    this.zone.run(() => {
      this.displayHouseSpace = `${usedHouseSpace} / ${houseSpace}`;
    });
  }

  displayLevel(levelNumber: number): void {
    this.zone.run(() => {
      this.levelNumber = levelNumber;
      this.readPlanet();
      this.cockpitDisplayService.currentLevelNumber = levelNumber;
      this.progressSaveService.onLevel(levelNumber);
    });
  }

  displayResources(resources: number): void {
    this.zone.run(() => {
      this.resources = resources;
      this.readMaxRazarion();
      this.readPlanet();
      this.razarionState = this.factoryWaitingForRazarion ? 'EMPTY' : this.toRazarionState(resources);
      // Only the edge is announced, and never the first one. The state itself is on screen for as
      // long as it lasts, in the colour of the field; a splash on every update would be one per
      // tick.
      const firstUpdate = this.lastRazarionState === null;
      if (this.razarionState !== this.lastRazarionState) {
        this.lastRazarionState = this.razarionState;
        if (firstUpdate) {
          // Nothing to announce yet - this is the state the player arrived in, not a change.
        } else if (this.razarionState === 'EMPTY') {
          this.gameComponent.modelDialogPresenter.post(this.factoryWaitingForRazarion ? "Not enough Razarion" : "Out of Razarion",
            ["Harvest more, then building goes on"]);
        } else if (this.razarionState === 'FULL') {
          this.gameComponent.modelDialogPresenter.post("Razarion full",
            ["Harvesting earns nothing until you spend"]);
        }
      }
    });
  }

  displayRadarsWithoutPower(radarIds: string): void {
    // An icon over each radar without power, where the player looks - as over a waiting factory
    this.renderService.setRadarsWithoutPower(MainCockpitComponent.toIds(radarIds));
  }

  private static toIds(ids: string | null): number[] {
    return (ids ?? '').split(',').filter(id => id.length > 0).map(id => Number(id));
  }

  displayFactoryWaitingForRazarion(factoryIds: string): void {
    const ids = MainCockpitComponent.toIds(factoryIds);
    // An icon over each of them - where the player looks while the factory stands still
    this.renderService.setFactoriesWaitingForRazarion(ids);
    this.zone.run(() => {
      this.factoryWaitingForRazarion = ids.length > 0;
      // Recomputes the field: waiting shows as empty, and turning empty posts the splash once
      this.displayResources(this.resources);
    });
  }

  razarionTooltip(): string {
    if (this.factoryWaitingForRazarion) {
      return 'Not enough Razarion to go on building. Send a harvester to a Razarion field - building goes on by itself.';
    }
    switch (this.razarionState) {
      case 'EMPTY':
        return 'Out of Razarion - factories and builders have stopped. Send a harvester to a Razarion field.';
      case 'FULL':
        return 'Razarion at the maximum - harvesting brings in nothing until you spend some.';
      default:
        return 'Razarion';
    }
  }

  private toRazarionState(resources: number): 'OK' | 'EMPTY' | 'FULL' {
    if (resources <= 0) {
      return 'EMPTY';
    }
    if (this.maxRazarion === null) {
      // Cap not known yet - saying FULL here would be a guess, and the wrong one at game start.
      return 'OK';
    }
    // 0 means unlimited, as PlayerBase.addResource reads it.
    if (this.maxRazarion > 0 && resources >= this.maxRazarion) {
      return 'FULL';
    }
    return 'OK';
  }

  /**
   * The cap lives in the planet config, which only exists once the engine has started - the
   * cockpit is built before that is true, so this is read on first use instead of in the
   * constructor. Failing to read it leaves maxRazarion null, and a null cap simply means no FULL
   * warning: the safe way to be wrong here.
   */
  private readPlanet(): void {
    if (this.planetName !== null) {
      return;
    }
    try {
      const planetConfig = this.gwtAngularService.gwtAngularFacade.gameUiControl.getPlanetConfig();
      this.planetName = planetConfig.getInternalName() ?? '';
      this.planetPvp = planetConfig.isPvp();
    } catch (e) {
      // Engine not up yet. Tried again on the next level or resource update.
    }
  }

  private readMaxRazarion(): void {
    if (this.maxRazarion !== null) {
      return;
    }
    try {
      this.maxRazarion = this.gwtAngularService.gwtAngularFacade
        .gameUiControl.getPlanetConfig().getMaxRazarion();
    } catch (e) {
      // Engine not up yet. Tried again on the next resource update.
    }
  }

  displayXps(xp: number, xp2LevelUp: number): void {
    this.zone.run(() => {
      this.xp = xp;
      this.xp2LevelUp = xp2LevelUp;
      this.displayXp2LevelUp = `${xp} / ${xp2LevelUp}`;
    });
  }

  onInventory(): void {
    this.gameComponent.openInventory();
  }

  onUnlock(): void {
    this.gameComponent.openUnlock();
  }

  onInfo(): void {
    this.cockpitDisplayService.openInfoDialog('info');
  }

  blinkAvailableUnlock(show: boolean): void {
    this.zone.run(() => {
      this.blinkUnlockEnabled = show;
    });
  }

  /**
   * Called from the engine when a level allows something the one before it did not. The zone, as
   * everywhere on this bridge: the call arrives from the worker and the bar has to repaint on it.
   */
  techTreeHasNews(): void {
    this.zone.run(() => {
      this.firstInteractionTrackerService.report('TECH_TREE_OFFERED');
      if (this.techTreeNewsTimeout !== null) {
        clearTimeout(this.techTreeNewsTimeout);
      }
      // Off for a frame and on again, so a mark still standing from the level before pings anew:
      // the four pings are a CSS animation, and it only restarts when the class comes back.
      this.techTreeNews = false;
      this.techTreeNewsTimeout = setTimeout(() => this.zone.run(() => {
        this.techTreeNews = true;
        this.techTreeNewsTimeout = null;
      }), MainCockpitComponent.TECH_TREE_NEWS_RESTART_MILLIS);
    });
  }

  /**
   * The server refused the building the player just placed: the ground there does not fit it (the
   * master checks the whole circle, the placer may have judged it otherwise). Until now nothing was
   * said - the builder stood and the quest tip promised "On the way" for 15 s.
   */
  buildRejected(itemTypeId: number): void {
    this.zone.run(() => {
      this.firstInteractionTrackerService.report('BUILD_REJECTED', 'type=' + itemTypeId);
      let name = 'It';
      try {
        name = this.gwtAngularService.gwtAngularFacade.itemTypeService.getBaseItemTypeAngular(itemTypeId).getName() || name;
      } catch (e) {
        // unknown type: the generic text
      }
      this.messageService.add({
        severity: 'warn',
        summary: 'Cannot build here',
        detail: name + ' does not fit on this spot. Place it a little further away.',
        life: 5000
      });
      this.tipService.onBuildRejected();
    });
  }

  /** No Harvester and no Razarion for one: the server gave him this unit (DeadEndProtection.java). */
  unitGiven(itemTypeId: number): void {
    this.zone.run(() => {
      this.firstInteractionTrackerService.report('UNIT_GIVEN', 'type=' + itemTypeId);
      this.messageService.add({
        severity: 'success',
        summary: 'Reinforcements!',
        detail: 'You ran out of Razarion. Here is a new Harvester - it brings in more.',
        life: 8000
      });
    });
  }

  /** Neither a Builder nor a Factory is left: this base can never be built up again. */
  offerNewBase(offer: boolean): void {
    this.zone.run(() => {
      if (offer && !this.showNewBaseOffer) {
        this.firstInteractionTrackerService.report('NEW_BASE_OFFERED');
      }
      this.showNewBaseOffer = offer;
    });
  }

  acceptNewBase(): void {
    this.showNewBaseOffer = false;
    this.firstInteractionTrackerService.report('NEW_BASE_ACCEPTED');
    this.gwtAngularService.gwtAngularFacade.itemCockpitBridge.surrenderBase();
  }

  /**
   * Opens the tech tree and takes the mark down. Both entry points go through here - the button in
   * the desktop bar and the row in the phone's menu - so neither can leave the mark standing.
   */
  openTechTree(): void {
    if (this.techTreeNews) {
      // Only when it was actually asked for, so the count answers "did the prompt work" rather
      // than "how often is the tech tree opened", which is a different question.
      this.firstInteractionTrackerService.report('TECH_TREE_OPENED');
    }
    this.techTreeNews = false;
    if (this.techTreeNewsTimeout !== null) {
      clearTimeout(this.techTreeNewsTimeout);
      this.techTreeNewsTimeout = null;
    }
    this.mainCockpitService.showTechTreeDialog = true;
  }

  isLoggedIn(): boolean {
    return this.userService.isLoggedIn();
  }

  isAdmin(): boolean {
    return this.userService.isAdmin();
  }

  /** The phone menu has a row instead of a checkbox, so the row itself does the flipping. */
  onToggleCursorPosition(): void {
    this.showCursorPosition = !this.showCursorPosition;
    this.onShowCursorPosition();
  }

  onShowCursorPosition(): void {
    if (this.showCursorPosition) {
      this.cursorPosition = " x:---.-- y:---.-- height:---.--";
      this.mouseObservable = this.renderService.getScene().onPointerObservable.add((pointerInfo) => {
          if (pointerInfo.type === PointerEventTypes.POINTERMOVE) {
            let terrainPisckInfo = this.renderService.setupTerrainPickPoint();
            if (terrainPisckInfo.pickedPoint) {
              this.cursorPosition = ` x: ${terrainPisckInfo.pickedPoint.x.toFixed(2)}, y: ${terrainPisckInfo.pickedPoint.z.toFixed(2)}, height: ${terrainPisckInfo.pickedPoint.y.toFixed(2)}`;
            }
          }
        }
      );
    } else {
      if (this.mouseObservable) {
        this.renderService.getScene().onPointerObservable.remove(this.mouseObservable);
        this.mouseObservable = null;
      }
      this.cursorPosition = undefined;
    }
  }
}
