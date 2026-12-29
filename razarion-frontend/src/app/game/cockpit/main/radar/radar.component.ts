import {
  Component,
  ElementRef,
  EventEmitter,
  inject,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild
} from '@angular/core';
import { MiniViewField } from './mini-view-field';
import { GameUiControl } from 'src/app/gwtangular/GwtAngularFacade';
import { BabylonRenderServiceAccessImpl } from 'src/app/game/renderer/babylon-render-service-access-impl.service';
import { GwtAngularService } from 'src/app/gwtangular/GwtAngularService';
import { MiniTerrain } from './mini-terrain';
import { MiniItemView } from './mini-item-view';
import { MiniQuestMarker } from './mini-quest-marker';
import { MiniFog } from './mini-fog';
import { QuestMarkerService } from './quest-marker.service';
import { CockpitDisplayService } from '../../cockpit-display.service';
import { PresenceService } from '../../../presence/presence.service';
import {Button} from 'primeng/button';
import {Slider} from 'primeng/slider';
import {FormsModule} from '@angular/forms';
import {ViewField, ViewFieldListener} from '../../../renderer/view-field';
import {MapPoint} from './abstract-mini-map';

@Component({
  selector: 'radar',
  templateUrl: './radar.component.html',
  imports: [
    Button,
    Slider,
    FormsModule
  ],
  styleUrls: ['./radar.component.scss']
})
export class RadarComponent implements ViewFieldListener, OnInit, OnChanges, OnDestroy {
  public static readonly WIDTH = 200;
  public static readonly HEIGHT = 200;
  /** Two presses of the zoom button out from the 13 it was until 2026-12-29: more of the surroundings at first sight. */
  public static readonly DEFAULT_ZOOM = 5.8;
  public static readonly MAX_ZOOM = 15;
  /**
   * The size the terrain editor saves the planet image at. The map reads the image's own size,
   * so images saved at 1000 before 2026-12-11 keep working.
   */
  public static readonly MINI_MAP_IMAGE_WIDTH = 2048;
  public static readonly MINI_MAP_IMAGE_HEIGHT = 2048;
  /**
   * One zoom button press. The zoom is a factor, so a step is a factor too: in steps of one the
   * way from 13 to the whole planet took twelve presses, and 13 to 14 hardly changed anything.
   */
  private static readonly ZOOM_STEP_FACTOR = 1.5;
  /** One notch of a mouse wheel (deltaY 100). */
  private static readonly WHEEL_ZOOM_FACTOR = 1.25;
  /** A finger wanders a few pixels on a tap; the same threshold as TouchCameraControl. */
  private static readonly DRAG_THRESHOLD = 5;
  /** Below this finger gap a pinch ratio explodes. */
  private static readonly MIN_PINCH_DISTANCE = 20;
  /** A map dragged away goes back to the camera after this long untouched. */
  private static readonly FOLLOW_AGAIN_MS = 15000;
  /** ...or as soon as the camera has moved this far by other means: the player is back in the field. */
  private static readonly FOLLOW_AGAIN_CAMERA_METRES = 20;
  private static readonly ZOOM_ANIMATION_DURATION_MS = 2000;
  /**
   * The reveal flies in more slowly than the start: the whole planet is the point of it, and with
   * the ease-in it stays out there for most of this time.
   */
  private static readonly REVEAL_ANIMATION_DURATION_MS = 4000;
  /**
   * A reveal this soon after the map started is a reload of a player who already has a radar (the
   * radar and the level both arrive a moment after the map), not a radar built in front of them.
   */
  private static readonly REVEAL_TEASER_MIN_RUNNING_MS = 10000;
  /**
   * How long the map glows when a radar comes up. The zoom alone was easy to miss: on a phone the
   * map is a corner of 104 pixels and the eye is on the building that was just placed (phone test,
   * 2026-11-17). Four pulses of the CSS animation (radar.component.scss).
   */
  private static readonly ATTENTION_MS = 4800;
  /** A radar that loses and regains power a few times does not keep flashing at the player. */
  private static readonly ATTENTION_MIN_GAP_MS = 60000;
  /** Bound to the glow overlay in the template. */
  attentionActive = false;
  private attentionTimer: ReturnType<typeof setTimeout> | null = null;
  private lastAttentionAt = -Infinity;
  /** When the map last flew in from the whole planet - see drawAttention. */
  private lastRevealZoomAt = -Infinity;
  /** A fly-in this recent is still fresh in the player's eye: the glow does not repeat it. */
  private static readonly ATTENTION_ZOOM_GAP_MS = 30000;
  /**
   * Edge length of the map in pixels. The cockpit leaves it at the desktop's 200; the phone corner
   * runs it far smaller and swaps the value when the player expands the map, which is why this is
   * an input the component follows rather than a constant.
   */
  @Input() size = RadarComponent.WIDTH;
  /**
   * Zoom buttons and slider. They are a row of desktop-sized controls under the map - on a corner
   * map barely wider than they are they would take more room than the map itself, and there is
   * nothing to aim them at until the map is expanded.
   */
  @Input() showZoomControls = true;
  /**
   * The map is there from the first minute, for finding your way; a working radar adds what is not
   * yours - enemies and other bases. Before 23.09.2026 the whole map waited for the radar (quests
   * 361/362), and the quests where players lose their target most - 358, 363, 365 - all come first.
   */
  @Input() radarWorking = true;
  /**
   * Whether the whole planet is open on the map, or only Noob Island with clouds around it. The
   * cockpit opens it with the first radar; see MiniFog.
   */
  @Input() mapRevealed = true;
  /** A tap that moved the camera. The phone layout closes the expanded map on it. */
  @Output() mapClicked = new EventEmitter<void>();
  /**
   * A tap asks for the bigger map instead of moving the camera. The phone's corner map: at about a
   * hundred pixels a tap on it lands somewhere near where the player meant, and the camera jumping
   * away was a surprise to one who only wanted a closer look (phone test, 2026-12-13). Dragging and
   * pinching it still work.
   */
  @Input() tapExpands = false;
  @Output() expandRequested = new EventEmitter<void>();
  zoom = 1;
  readonly maxZoom = RadarComponent.MAX_ZOOM;
  private miniViewField!: MiniViewField;
  private miniTerrain!: MiniTerrain;
  private miniItemView!: MiniItemView;
  private miniQuestMarker!: MiniQuestMarker;
  private miniFog!: MiniFog;
  /**
   * Whether the layers exist. They need the engine's GameUiControl and planet, and since the map is
   * on screen from level 1 it is created with the cockpit - before the engine has handed those over.
   * While the radar gated it, the game was always long running by the time the map appeared.
   */
  private started = false;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private pulseFrame: number | null = null;
  private static readonly PULSE_MS = 1400;
  /** The pulse redraws only the marker layer, at about 30 frames a second: a 200-pixel canvas. */
  private static readonly PULSE_FRAME_MS = 33;
  private readonly markerListener = () => this.updateQuestMarker();
  private zoomAnimationId: number | null = null;
  private startedAt = 0;
  /** Where the map is centred while dragged away from the camera; null while it follows it. */
  private mapCenter: MapPoint | null = null;
  /** The camera's centre when the map was last dragged - see FOLLOW_AGAIN_CAMERA_METRES. */
  private cameraAtDetach: MapPoint | null = null;
  private followAgainTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pointers = new Map<number, { startX: number, startY: number, x: number, y: number }>();
  /** The gesture in progress has dragged or pinched, so lifting the finger is not a tap. */
  private gestureMoved = false;
  private pinchStartGap = 0;
  private pinchStartZoom = 1;
  private pinchAnchor: MapPoint | null = null;
  private readonly removeListeners: (() => void)[] = [];
  /** The zoom before the overview button, to go back to; null while not in the overview. */
  private overviewZoomBefore: number | null = null;

  @ViewChild('miniMapElement', { static: true })
  miniMapElement!: ElementRef<HTMLDivElement>;
  @ViewChild('miniTerrainElement', { static: true })
  miniTerrainElement!: ElementRef<HTMLCanvasElement>;
  @ViewChild('miniFogElement', { static: true })
  miniFogElement!: ElementRef<HTMLCanvasElement>;
  @ViewChild('miniViewFieldElement', { static: true })
  miniViewFieldElement!: ElementRef<HTMLCanvasElement>;
  @ViewChild('miniItemViewElement', { static: true })
  miniItemViewElement!: ElementRef<HTMLCanvasElement>;
  @ViewChild('miniQuestMarkerElement', { static: true })
  miniQuestMarkerElement!: ElementRef<HTMLCanvasElement>;

  private readonly zone = inject(NgZone);
  private readonly cockpitDisplayService = inject(CockpitDisplayService);
  private readonly presenceService = inject(PresenceService);

  constructor(private gwtAngularService: GwtAngularService, private renderService: BabylonRenderServiceAccessImpl,
              private questMarkerService: QuestMarkerService) {
  }

  ngOnInit(): void {
    this.applyElementSize();
    this.listen();
    this.startWhenReady();
  }

  /**
   * Outside Angular: a drag sends a pointermove every frame, and inside every one of them would
   * end in a change detection run over the whole cockpit (see the pulse below).
   */
  private listen(): void {
    const element = this.miniMapElement.nativeElement;
    const add = <K extends keyof HTMLElementEventMap>(type: K, listener: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
      element.addEventListener(type, listener, options);
      this.removeListeners.push(() => element.removeEventListener(type, listener, options));
    };
    this.zone.runOutsideAngular(() => {
      add('pointerdown', event => this.onPointerDown(event));
      add('pointermove', event => this.onPointerMove(event));
      add('pointerup', event => this.onPointerUp(event));
      add('pointercancel', event => this.onPointerCancel(event));
      // Not passive: the page must not scroll or zoom under the wheel.
      add('wheel', event => this.onWheel(event), {passive: false});
      // A long press on a phone would open the image menu of the canvas.
      add('contextmenu', event => event.preventDefault());
    });
  }

  /**
   * Whether the renderer's camera gives a usable view field yet. Every layer reads it; asked too
   * early, setupViewField() throws on the missing camera (PROD-local 23.09.2026: 'getViewMatrix' of
   * undefined), and the item layer's redraw loop died of it - own units then showed up only after
   * the player moved the map.
   */
  private viewFieldReady(): boolean {
    const center = this.renderService.getCurrentViewField()?.getCenter();
    return !!center && Number.isFinite(center.getX()) && Number.isFinite(center.getY());
  }

  private startWhenReady(): void {
    const facade = this.gwtAngularService.gwtAngularFacade;
    let ready = false;
    try {
      ready = !!facade?.gameUiControl?.getPlanetConfig() && !!facade.baseItemUiService && this.viewFieldReady();
    } catch (e) {
      ready = false;
    }
    if (!ready) {
      this.startTimer = setTimeout(() => this.startWhenReady(), 500);
      return;
    }
    this.startTimer = null;
    this.miniTerrain = new MiniTerrain(facade.gameUiControl, this.renderService);
    this.miniViewField = new MiniViewField(facade.gameUiControl, this.renderService);
    this.miniItemView = new MiniItemView(facade.gameUiControl, facade.baseItemUiService, this.renderService);
    this.miniItemView.setOnlineName(baseId => this.presenceService.onlineName(baseId));
    this.miniQuestMarker = new MiniQuestMarker(facade.gameUiControl, this.renderService);
    this.miniFog = new MiniFog(facade.gameUiControl, this.renderService);
    this.started = true;
    this.startedAt = performance.now();
    this.zoom = 1;
    this.miniTerrain.init(this.miniTerrainElement.nativeElement, this.size, this.size, this.zoom);
    this.miniFog.init(this.miniFogElement.nativeElement, this.size, this.size, this.zoom);
    this.miniFog.setRevealed(this.mapRevealed);
    this.miniViewField.init(this.miniViewFieldElement.nativeElement, this.size, this.size, this.zoom);
    this.miniItemView.init(this.miniItemViewElement.nativeElement, this.size, this.size, this.zoom);
    this.miniQuestMarker.init(this.miniQuestMarkerElement.nativeElement, this.size, this.size, this.zoom);
    this.miniItemView.setShowForeign(this.radarWorking);
    this.miniQuestMarker.setMarker(this.questMarkerService.get());
    this.questMarkerService.addListener(this.markerListener);
    this.updatePulse();

    this.renderService.addViewFieldListener(this);

    this.miniTerrain.show(() => {
      this.updateMiniMap();
      this.animateZoomIn(RadarComponent.DEFAULT_ZOOM, RadarComponent.ZOOM_ANIMATION_DURATION_MS);
    });
    this.miniItemView.startUpdater();
  }

  ngOnChanges(changes: SimpleChanges): void {
    // The first change arrives before ngOnInit, which does the sizing itself.
    if (!this.started) {
      if (changes['size'] && !changes['size'].firstChange) {
        this.applyElementSize();
      }
      return;
    }
    if (changes['radarWorking'] && !changes['radarWorking'].firstChange) {
      this.miniItemView.setShowForeign(this.radarWorking);
      this.miniItemView.update();
      if (this.radarWorking && performance.now() - this.startedAt >= RadarComponent.REVEAL_TEASER_MIN_RUNNING_MS) {
        this.drawAttention();
      }
    }
    if (changes['mapRevealed'] && !changes['mapRevealed'].firstChange) {
      this.miniFog.setRevealed(this.mapRevealed);
      this.miniFog.update();
      // The first radar opens the planet, and the map shows it the way it once did on the radar
      // itself: from the whole planet down to the player. Since the map is on screen from level 1
      // the radar no longer appeared, so the size of the world went by unseen (2026-10-12).
      if (this.mapRevealed && performance.now() - this.startedAt >= RadarComponent.REVEAL_TEASER_MIN_RUNNING_MS) {
        this.cancelZoomAnimation();
        this.animateZoomIn(Math.max(this.zoom, RadarComponent.DEFAULT_ZOOM), RadarComponent.REVEAL_ANIMATION_DURATION_MS);
        this.lastRevealZoomAt = performance.now();
        // The radar usually stands before its power does (quest 362 before 361): then the glow
        // waits for the sweep to start, see the radarWorking branch above.
        if (this.radarWorking) {
          this.drawAttention();
        }
      }
    }
    if (changes['size'] && !changes['size'].firstChange) {
      // The same metres per pixel at the new size, so the expanded phone map shows more of the
      // planet instead of the same piece larger - which is what the zoom alone did until 2026-12-11.
      const previous = changes['size'].previousValue as number;
      if (previous > 0) {
        this.cancelZoomAnimation();
        this.overviewZoomBefore = null;
        this.zoom = RadarComponent.clampZoom(this.zoom * previous / this.size);
        this.setLayerZoom();
      }
      this.miniTerrain.resize(this.size, this.size);
      this.miniFog.resize(this.size, this.size);
      this.miniViewField.resize(this.size, this.size);
      this.miniItemView.resize(this.size, this.size);
      this.miniQuestMarker.resize(this.size, this.size);
      this.applyElementSize();
      this.updateMiniMap();
    }
  }

  /**
   * Makes the map glow for {@link ATTENTION_MS}: a radar has come up and the map now shows what
   * is out there. Called from ngOnChanges, so inside the Angular zone.
   */
  private drawAttention(): void {
    const now = performance.now();
    if (now - this.lastAttentionAt < RadarComponent.ATTENTION_MIN_GAP_MS) {
      return;
    }
    this.lastAttentionAt = now;
    // The fly-in from the whole planet belongs to the moment too. It used to come only with the
    // first radar of a player, so a radar built again later just blinked (desktop test, 2026-11-19).
    if (now - this.lastRevealZoomAt >= RadarComponent.ATTENTION_ZOOM_GAP_MS) {
      this.cancelZoomAnimation();
      this.animateZoomIn(Math.max(this.zoom, RadarComponent.DEFAULT_ZOOM), RadarComponent.REVEAL_ANIMATION_DURATION_MS);
      this.lastRevealZoomAt = now;
    }
    if (this.attentionTimer !== null) {
      clearTimeout(this.attentionTimer);
    }
    this.attentionActive = true;
    this.attentionTimer = setTimeout(() => {
      this.attentionTimer = null;
      this.attentionActive = false;
    }, RadarComponent.ATTENTION_MS);
  }

  private applyElementSize(): void {
    this.miniMapElement.nativeElement.style.setProperty("width", this.size + "px");
    this.miniMapElement.nativeElement.style.setProperty("height", this.size + "px");
  }

  ngOnDestroy(): void {
    this.removeListeners.forEach(remove => remove());
    if (this.startTimer !== null) {
      clearTimeout(this.startTimer);
    }
    if (!this.started) {
      return;
    }
    this.cancelZoomAnimation();
    this.stopPulse();
    this.clearFollowAgainTimer();
    if (this.attentionTimer !== null) {
      clearTimeout(this.attentionTimer);
    }
    this.renderService.removeViewFieldListener(this);
    this.questMarkerService.removeListener(this.markerListener);
    this.miniItemView.stopUpdater();
  }

  /**
   * A tap on the map: the camera goes there. Only a tap - a finger that moved or a second finger
   * makes it a drag or a pinch of the map itself (2026-12-11).
   */
  private jumpTo(canvasX: number, canvasY: number): void {
    if (!this.started) {
      return;
    }
    // No jumping away before the base stands. On PROD 05.-14.10.2026, 222 sessions tapped the map
    // while the start placer was open - often their first tap - and 20 % of them placed a base, against
    // 76 % of those who did not: the ghost stayed behind, and dragged to where the map had taken them it
    // was outside the start region. The map still shows where the player is.
    // Only for a newcomer. A player further on who lost or gave up a base chooses where to start
    // again, and the map is how they get there (reported 18.10.2026).
    // Dragging and zooming the map stay free: they do not move the camera.
    if (this.renderService.startPlacerHome && (this.cockpitDisplayService.currentLevelNumber ?? 1) <= 1) {
      this.renderService.reportFirstInteraction('MINIMAP_JUMP', 'blocked=start');
      return;
    }
    const real = this.miniViewField.canvasToReal(canvasX, canvasY);
    // Following the camera again: it is about to be where the tap was.
    this.followCamera(false);
    this.renderService.setViewFieldCenter(real.getX(), real.getY());
    // The one camera move that was never counted: without it nobody can tell whether the map is
    // used for finding the way, which is what it is on screen from level 1 for.
    this.renderService.reportFirstInteraction('MINIMAP_JUMP');
    this.zone.run(() => this.mapClicked.emit());
  }

  /**
   * The camera to a ground point, from one of the map's shortcut buttons (MinimapNavComponent).
   * Like a tap on the map the map follows the camera again, but unlike it the phone keeps the big
   * map open: the player hops between targets and watches where the camera went (2026-12-13).
   */
  public jumpCameraTo(x: number, y: number): void {
    this.followCamera(false);
    this.overviewZoomBefore = null;
    this.renderService.setViewFieldCenter(x, y);
  }

  /** Whether the map shows the overview right now - the button lights up. */
  get inOverview(): boolean {
    return this.overviewZoomBefore !== null;
  }

  /**
   * The whole of what is open on the map in one view, and back with the second press: the planet
   * once the radar opened it, before that the part without clouds (MiniFog.openArea). Moves the map, not the camera.
   */
  public toggleOverview(): void {
    if (!this.started) {
      return;
    }
    this.cancelZoomAnimation();
    if (this.overviewZoomBefore !== null) {
      this.zoom = this.overviewZoomBefore;
      this.overviewZoomBefore = null;
      this.followCamera(false);
      this.changeZoom();
      return;
    }
    this.overviewZoomBefore = this.zoom;
    const planetSize = this.gwtAngularService.gwtAngularFacade.gameUiControl.getPlanetConfig().getSize();
    if (this.mapRevealed) {
      this.zoom = 1;
      this.changeZoom();
      return;
    }
    const area = this.miniFog.openArea();
    const xs = area.map(p => p.x);
    const ys = area.map(p => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    // A little room around it, so the soft edge of the clouds is in the picture too.
    this.zoom = RadarComponent.clampZoom(Math.min(
      planetSize.getX() / ((maxX - minX) * 1.15),
      planetSize.getY() / ((maxY - minY) * 1.15)));
    this.setLayerZoom();
    this.setMapCenter({x: (minX + maxX) / 2, y: (minY + maxY) / 2});
    this.scheduleFollowAgain();
  }

  /** Where a pointer is on the map, in its CSS pixels - inside the border the canvases start at. */
  private toCanvas(event: { clientX: number, clientY: number }): MapPoint {
    const element = this.miniMapElement.nativeElement;
    const rect = element.getBoundingClientRect();
    return {x: event.clientX - rect.left - element.clientLeft, y: event.clientY - rect.top - element.clientTop};
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    event.preventDefault();
    try {
      this.miniMapElement.nativeElement.setPointerCapture(event.pointerId);
    } catch (e) {
      // capture is a nicety: without it a drag that leaves the map just ends there
    }
    if (this.pointers.size === 0) {
      this.gestureMoved = false;
    }
    const at = this.toCanvas(event);
    this.pointers.set(event.pointerId, {startX: at.x, startY: at.y, x: at.x, y: at.y});
    if (this.pointers.size === 2) {
      this.startPinch();
    }
  }

  private onPointerMove(event: PointerEvent): void {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer || !this.started) {
      return;
    }
    const at = this.toCanvas(event);
    const dx = at.x - pointer.x;
    const dy = at.y - pointer.y;
    pointer.x = at.x;
    pointer.y = at.y;
    if (this.pointers.size >= 2) {
      this.updatePinch();
      return;
    }
    if (!this.gestureMoved) {
      if (Math.hypot(at.x - pointer.startX, at.y - pointer.startY) < RadarComponent.DRAG_THRESHOLD) {
        return;
      }
      this.gestureMoved = true;
      this.miniMapElement.nativeElement.classList.add('radar-map-dragging');
      this.renderService.reportFirstInteraction('MINIMAP_PAN');
      // The first step makes up for the threshold, so the ground stays under the finger.
      this.panBy(at.x - pointer.startX, at.y - pointer.startY);
      return;
    }
    this.panBy(dx, dy);
  }

  private onPointerUp(event: PointerEvent): void {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) {
      return;
    }
    this.pointers.delete(event.pointerId);
    if (this.pointers.size === 0) {
      this.miniMapElement.nativeElement.classList.remove('radar-map-dragging');
      if (!this.gestureMoved && this.tapExpands) {
        this.renderService.reportFirstInteraction('MINIMAP_EXPAND', 'input=tap');
        this.zone.run(() => this.expandRequested.emit());
      } else if (!this.gestureMoved) {
        this.jumpTo(pointer.x, pointer.y);
      } else {
        this.scheduleFollowAgain();
      }
    } else {
      this.endPinch();
    }
  }

  private onPointerCancel(event: PointerEvent): void {
    if (!this.pointers.delete(event.pointerId)) {
      return;
    }
    // A cancelled pointer never taps.
    this.gestureMoved = true;
    if (this.pointers.size === 0) {
      this.miniMapElement.nativeElement.classList.remove('radar-map-dragging');
      this.scheduleFollowAgain();
    } else {
      this.endPinch();
    }
  }

  /** Grab the ground: the point under the finger stays under it. */
  private panBy(dx: number, dy: number): void {
    const scale = this.miniViewField.getGameScale();
    const center = this.miniViewField.currentCenter();
    this.setMapCenter({x: center.x - dx / scale, y: center.y + dy / scale});
  }

  private startPinch(): void {
    if (!this.started) {
      return;
    }
    this.overviewZoomBefore = null;
    const [a, b] = [...this.pointers.values()];
    this.gestureMoved = true;
    this.cancelZoomAnimation();
    this.pinchStartGap = Math.max(Math.hypot(a.x - b.x, a.y - b.y), RadarComponent.MIN_PINCH_DISTANCE);
    this.pinchStartZoom = this.zoom;
    const real = this.miniViewField.canvasToReal((a.x + b.x) / 2, (a.y + b.y) / 2);
    this.pinchAnchor = {x: real.getX(), y: real.getY()};
    this.renderService.reportFirstInteraction('MINIMAP_ZOOM', 'input=pinch');
  }

  /**
   * The ground point that was between the fingers stays between them, and the gap scales the zoom:
   * two fingers also drag the map.
   */
  private updatePinch(): void {
    if (!this.pinchAnchor) {
      return;
    }
    const [a, b] = [...this.pointers.values()];
    const gap = Math.max(Math.hypot(a.x - b.x, a.y - b.y), RadarComponent.MIN_PINCH_DISTANCE);
    this.zoom = RadarComponent.clampZoom(this.pinchStartZoom * gap / this.pinchStartGap);
    this.setLayerZoom();
    this.placeUnder(this.pinchAnchor, (a.x + b.x) / 2, (a.y + b.y) / 2);
  }

  /** A finger lifted from a pinch: the one left drags on from where it is. */
  private endPinch(): void {
    this.pinchAnchor = null;
    for (const pointer of this.pointers.values()) {
      pointer.startX = pointer.x;
      pointer.startY = pointer.y;
    }
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    if (!this.started || event.deltaY === 0) {
      return;
    }
    this.overviewZoomBefore = null;
    this.cancelZoomAnimation();
    // Lines and pages count as notches; pixel deltas (touchpads) zoom in proportion.
    const notches = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY / 100 : Math.sign(event.deltaY);
    const at = this.toCanvas(event);
    this.zoomAround(this.zoom * Math.pow(RadarComponent.WHEEL_ZOOM_FACTOR, -notches), at.x, at.y);
    this.renderService.reportFirstInteraction('MINIMAP_ZOOM', 'input=wheel');
    this.scheduleFollowAgain();
  }

  /** Zooms keeping the ground point under the canvas position where it is - the mouse's. */
  private zoomAround(zoom: number, canvasX: number, canvasY: number): void {
    const real = this.miniViewField.canvasToReal(canvasX, canvasY);
    this.zoom = RadarComponent.clampZoom(zoom);
    this.setLayerZoom();
    this.placeUnder({x: real.getX(), y: real.getY()}, canvasX, canvasY);
  }

  /** Centres the map so that the ground point lands on the canvas position. */
  private placeUnder(real: MapPoint, canvasX: number, canvasY: number): void {
    const scale = this.miniViewField.getGameScale();
    this.setMapCenter({
      x: real.x - (canvasX - this.size / 2) / scale,
      y: real.y + (canvasY - this.size / 2) / scale
    });
  }

  /** Takes the map away from the camera, to the given centre stopped at the planet's edge. */
  private setMapCenter(center: MapPoint): void {
    if (!this.mapCenter) {
      const camera = this.renderService.getCurrentViewField()?.getCenter();
      this.cameraAtDetach = camera ? {x: camera.getX(), y: camera.getY()} : null;
    }
    this.clearFollowAgainTimer();
    this.mapCenter = this.miniViewField.clampedCenter(center);
    this.applyMapCenter();
    this.updateMiniMap();
  }

  /** Back to following the camera. */
  private followCamera(redraw = true): void {
    this.clearFollowAgainTimer();
    if (!this.mapCenter) {
      return;
    }
    this.mapCenter = null;
    this.cameraAtDetach = null;
    this.applyMapCenter();
    if (redraw && this.started) {
      this.updateMiniMap();
    }
  }

  private applyMapCenter(): void {
    if (!this.started) {
      return;
    }
    this.miniTerrain.setMapCenter(this.mapCenter);
    this.miniFog.setMapCenter(this.mapCenter);
    this.miniViewField.setMapCenter(this.mapCenter);
    this.miniItemView.setMapCenter(this.mapCenter);
    this.miniQuestMarker.setMapCenter(this.mapCenter);
  }

  private scheduleFollowAgain(): void {
    if (!this.mapCenter) {
      return;
    }
    this.clearFollowAgainTimer();
    this.followAgainTimer = setTimeout(() => {
      this.followAgainTimer = null;
      if (this.pointers.size === 0) {
        this.followCamera();
      }
    }, RadarComponent.FOLLOW_AGAIN_MS);
  }

  private clearFollowAgainTimer(): void {
    if (this.followAgainTimer !== null) {
      clearTimeout(this.followAgainTimer);
      this.followAgainTimer = null;
    }
  }

  onViewFieldChanged(viewField: ViewField): void {
    if (!this.started) {
      return;
    }
    this.miniTerrain.setViewField(viewField);
    this.miniFog.setViewField(viewField);
    this.miniViewField.setViewField(viewField);
    this.miniItemView.setViewField(viewField);
    this.miniQuestMarker.setViewField(viewField);

    // The camera moved by other means than this map - keys, a drag in the field, the quest's "go
    // there": the player is looking at the field again, and the map comes back with them.
    if (this.mapCenter && this.cameraAtDetach && this.pointers.size === 0) {
      const center = viewField.getCenter();
      if (Math.hypot(center.getX() - this.cameraAtDetach.x, center.getY() - this.cameraAtDetach.y) > RadarComponent.FOLLOW_AGAIN_CAMERA_METRES) {
        this.followCamera(false);
      }
    }

    this.updateMiniMap();
  }

  zoomInButtonClick() {
    this.zoomByButton(RadarComponent.ZOOM_STEP_FACTOR);
  }

  zoomOuButtonClick() {
    this.zoomByButton(1 / RadarComponent.ZOOM_STEP_FACTOR);
  }

  /** Around the middle of the map, wherever it is - dragged away or on the camera. */
  private zoomByButton(factor: number): void {
    if (!this.started) {
      return;
    }
    this.overviewZoomBefore = null;
    this.cancelZoomAnimation();
    if (this.mapCenter) {
      this.zoomAround(this.zoom * factor, this.size / 2, this.size / 2);
    } else {
      // On the camera it stays on the camera.
      this.zoom = RadarComponent.clampZoom(this.zoom * factor);
      this.changeZoom();
    }
    this.renderService.reportFirstInteraction('MINIMAP_ZOOM', 'input=button');
    this.scheduleFollowAgain();
  }

  /**
   * The slider on the expanded phone map, 0..100 over the zoom's logarithm: a factor zoom on a
   * straight slider crowded the whole useful range into its first few millimetres.
   */
  get zoomSlider(): number {
    return Math.log(this.zoom) / Math.log(RadarComponent.MAX_ZOOM) * 100;
  }

  set zoomSlider(value: number) {
    this.zoom = RadarComponent.clampZoom(Math.pow(RadarComponent.MAX_ZOOM, value / 100));
  }

  onZoomSliderChange() {
    this.overviewZoomBefore = null;
    this.cancelZoomAnimation();
    this.changeZoom();
  }

  private static clampZoom(zoom: number): number {
    return Math.min(Math.max(zoom, 1), RadarComponent.MAX_ZOOM);
  }

  private animateZoomIn(targetZoom: number, duration: number) {
    this.overviewZoomBefore = null;
    const startZoom = 1;
    const startTime = performance.now();
    // The fly-in ends on the player, not on wherever the map was dragged.
    this.followCamera(false);

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / duration, 1);
      const eased = t * t * t * t * t; // ease-in quintic
      this.zoom = t < 1
        ? startZoom + (targetZoom - startZoom) * eased
        : targetZoom;
      this.changeZoom();

      if (t < 1) {
        this.zoomAnimationId = requestAnimationFrame(step);
      } else {
        this.zoomAnimationId = null;
      }
    };

    // Outside Angular like the pulse: nothing a frame of it changes is in a template.
    this.zoomAnimationId = this.zone.runOutsideAngular(() => requestAnimationFrame(step));
  }

  private cancelZoomAnimation() {
    if (this.zoomAnimationId !== null) {
      cancelAnimationFrame(this.zoomAnimationId);
      this.zoomAnimationId = null;
    }
  }

  private changeZoom() {
    if (!this.started) {
      return;
    }
    this.setLayerZoom();
    if (this.mapCenter) {
      // Zoomed out, the same centre may now lie too near the edge.
      this.mapCenter = this.miniViewField.clampedCenter(this.mapCenter);
      this.applyMapCenter();
    }
    this.updateMiniMap();
  }

  private setLayerZoom(): void {
    if (!this.started) {
      return;
    }
    this.miniTerrain.setZoom(this.zoom);
    this.miniFog.setZoom(this.zoom);
    this.miniViewField.setZoom(this.zoom);
    this.miniItemView.setZoom(this.zoom);
    this.miniQuestMarker.setZoom(this.zoom);
  }

  private updateMiniMap() {
    this.miniTerrain.update();
    this.miniFog.update();
    this.miniViewField.update();
    this.miniItemView.update();
    this.miniQuestMarker.update();
  }

  private updateQuestMarker(): void {
    this.miniQuestMarker.setMarker(this.questMarkerService.get());
    this.miniQuestMarker.update();
    this.updatePulse();
  }

  /** Runs the marker's pulse while there is a marker, and not otherwise. */
  private updatePulse(): void {
    if (!this.miniQuestMarker.hasMarker()) {
      this.stopPulse();
      return;
    }
    if (this.pulseFrame !== null) {
      return;
    }
    let last = 0;
    const step = (now: number) => {
      if (!this.started || !this.miniQuestMarker.hasMarker()) {
        this.pulseFrame = null;
        return;
      }
      if (now - last >= RadarComponent.PULSE_FRAME_MS) {
        last = now;
        this.miniQuestMarker.setPhase((now % RadarComponent.PULSE_MS) / RadarComponent.PULSE_MS);
        try {
          this.miniQuestMarker.update();
        } catch (e) {
          // the next frame tries again
        }
      }
      this.pulseFrame = requestAnimationFrame(step);
    };
    // Outside Angular: it draws on the radar canvas, and inside every frame of it ended in a change
    // detection run over the whole cockpit - 90 a second on a Pixel 7 (2026-10-12)
    this.pulseFrame = this.zone.runOutsideAngular(() => requestAnimationFrame(step));
  }

  private stopPulse(): void {
    if (this.pulseFrame !== null) {
      cancelAnimationFrame(this.pulseFrame);
      this.pulseFrame = null;
    }
  }

}
