import {Telemetry} from "../../backend/telemetry";

/**
 * Always-on render telemetry: one summary line every {@link RenderTelemetry.PERIOD_MS} to the
 * server's telemetry endpoint ({@link Telemetry}), where it becomes readable in Cloud Logging.
 *
 * Why this exists. The engine tick has had a server-side diagnostic for years
 * ({@code PlanetServiceTracker}), and it is what proved the tick healthy on PROD after the
 * {@code -Pprod} build fix. The renderer had nothing comparable: the F8 overlay
 * ({@link BabylonPerfOverlay}) draws a per-frame curve that only ever exists on the machine
 * drawing it, so "lags a lot" from a player is unanswerable — we do not know their frame time,
 * their GPU, or whether they saw low FPS or a one-second freeze. Those are different bugs with
 * different fixes, and an average hides the second one, which is why this reports percentiles and
 * a max rather than a mean.
 *
 * Deliberately cheap: two array pushes per frame, one sort and one log line per period. No Babylon
 * dependency — the renderer feeds it, and the scene counters arrive through a supplier so this
 * file stays testable on its own.
 *
 * A hidden tab is dropped, not measured: requestAnimationFrame is throttled to ~1 Hz in the
 * background, so a backgrounded window would otherwise report 1 fps and a 1000 ms p50 and drown
 * the real numbers. Visibility changes reset the window rather than ending it.
 *
 * Set {@link RenderTelemetry.ENABLED} back to false once the render budget question is settled:
 * deploy.ps1 builds from the working tree, so a forgotten true ships one log line per 10 s and
 * player forever.
 */

/** Scene-size counters sampled once per period, supplied by the renderer. */
export interface RenderTelemetrySceneStats {
  meshes: number;
  activeMeshes: number;
  activeIndices: number;
  materials: number;
  /**
   * Of {@link meshes}, how many are switched off. Babylon walks the whole scene.meshes array
   * every frame and calls isReady() on each entry *before* it checks isEnabled(), so a disabled
   * mesh costs nearly as much per frame as a drawn one. PROD measured renderP50 rising linearly
   * with scene.meshes (1.32 us each, R^2 = 0.90) while activeMeshes stayed flat — this number
   * says how much of that array is scenery nobody can see.
   */
  disabledMeshes: number;
  /** How many entries are InstancedMesh, i.e. cheap to draw but still a full array entry. */
  instancedMeshes: number;
  /** Size of the ShadowGenerator's render list — a second per-frame walk over the same meshes. */
  shadowCasters: number;
  /** False once the adaptive quality has switched the shadows off for a slow session. */
  shadowsEnabled: boolean;
  /**
   * Edge length of the shadow map. Kept after the three shadow arms were removed, because unlike
   * an arm this varies per device by rule (see ShadowQuality) and a reader of the line otherwise
   * has no way to tell a 1024 phone from a 4096 desktop.
   */
  shadowMapSize: number;
  /**
   * The biggest mesh-name groups, "name:count" newest-first, e.g. "Rock:12000,Palm:8000".
   * Names are normalised (ids, indices and the "#inst" suffix stripped) so one model's thousands
   * of placements collapse into one bucket and the line names the actual owner of the array.
   */
  meshTop: string;
  /**
   * The biggest owners of the triangles actually drawn, "name:indices" in thousands. activeIndices
   * says how many there are; this says whose they are, which is the question a device that is slow
   * at drawing them raises.
   */
  indexTop: string;
  /**
   * Of {@link meshes}, how many the parked-mesh filter is keeping out of Babylon's per-frame walks
   * (-1 while the filter is bypassed). Together with {@link parkingFilter} this is the A/B: park
   * count and mesh count stay put across an F7 toggle, so any change in renderP50 is the filter's.
   */
  parkedMeshes: number;
  /** False after F7 — the same picture drawn the old, slower way. */
  parkingFilter: boolean;
  /**
   * Memory, added because nothing on this line could tell "this device is slower" from "this
   * device keeps stopping to tidy up" - and PROD says the 3-4 GB cohort is the second one.
   * See TextureMemory. Estimates in MB; -1 where the browser does not say (iOS has no
   * performance.memory).
   */
  heapUsedMb: number;
  heapLimitMb: number;
  /** Real GPU allocations, not Texture objects: several of those can share one allocation. */
  textureCount: number;
  textureMb: number;
  geometries: number;
  /** Backbuffer size in device pixels, i.e. what the GPU actually has to fill. */
  renderWidth: number;
  renderHeight: number;
  hardwareScaling: number;
  /** Unmasked GL renderer string where the browser exposes it. */
  gpu: string | null;
  /**
   * The 3D grass and bare ground clumps (ground-clumps.ts): how many stand now, how often they were
   * built anew in the period and the longest build (ms) - a build blocks the main thread, so it is
   * a long frame of its own, and this says whether the period's long frames are the clumps'.
   */
  clumps: number;
  clumpBuilds: number;
  clumpBuildMaxMs: number;
  /**
   * The glide of a unit to the position of a tick (see TickPacer): how long it lasts now, whether
   * it is the old fixed one (?fixedglide), and of the frames a unit was driving, how many it stood
   * at its target waiting for the next tick - the stop-and-go the follow camera shows, as a count.
   */
  glideMs: number;
  glideFixed: boolean;
  unitFrames: number;
  unitWaitFrames: number;
  /**
   * Units whose Babylon item was built in the period (a unit coming into view), the milliseconds
   * that took on the main thread, and whether the faster mesh copy was in place (fast-deep-copier).
   */
  creates: number;
  createMs: number;
  fastCopy: boolean;
}

export class RenderTelemetry {
  /** Master switch — see the class comment before leaving this on. */
  static readonly ENABLED = true;

  /** Matches PlanetServiceTracker's 100-tick dump, so both lines line up in the log by timestamp. */
  private static readonly PERIOD_MS = 10_000;
  /**
   * The first period is short, and it is short for one cohort: a mobile player who reaches a
   * running game stays a median of 22 seconds and then leaves. At ten seconds a period they
   * contribute one window at best, and the visibility reset usually takes even that - which is why
   * seven days of PROD telemetry reached almost no mobile session at all, exactly the sessions the
   * question is about. Three seconds lands a first line before they go.
   * <p>
   * Only the first: once a session has said something, ten seconds is the better window and the
   * lines stay comparable with everything measured so far. {@code seq=1} marks the short one.
   */
  private static readonly FIRST_PERIOD_MS = 3_000;
  /**
   * Below this a period says nothing - too few samples for a percentile to mean anything.
   * <p>
   * It now ends the period rather than discarding it: a phone at four frames a second reached
   * sixteen frames in ten seconds, failed this bar and reported nothing at all, session after
   * session. The device that cannot fill the window is the device the window was opened for. The
   * window stays open until it has enough, and {@code periodS} on the line says how long that took.
   */
  private static readonly MIN_FRAMES = 20;
  /**
   * The same bar for the short first period, scaled to it - and scaled by the worst case rather
   * than the typical one. A phone at five frames a second manages fifteen frames in three seconds
   * and would fail the normal bar, and a phone at five frames a second is precisely the device
   * this is trying to see. Eight frames give a usable median; they do not give a usable p99, and
   * a reader has {@code frames} on the line to tell the two apart.
   */
  private static readonly FIRST_MIN_FRAMES = 8;
  /** A frame this long is a visible hitch rather than merely a slow frame. */
  private static readonly LONG_FRAME_MS = [50, 100, 250];
  /** Keep the GPU string from turning the log line into a paragraph. */
  private static readonly GPU_MAX_CHARS = 64;

  private readonly frameMs: number[] = [];
  private readonly renderMs: number[] = [];
  /**
   * GL draw calls issued per frame, shadow pass included. Splits the per-visible-mesh cost the
   * PROD regression found (8.4 us per entry in scene.getActiveMeshes(), the biggest single term)
   * into the two things it could be: real GL submissions, or Babylon's own per-mesh bookkeeping
   * in _evaluateActiveMeshes. Terrain scenery is instanced, so a thousand active meshes that
   * collapse into a handful of draw calls would say the cost is bookkeeping and thin instances
   * are the fix; a thousand draw calls would say the opposite.
   */
  private readonly drawCalls: number[] = [];
  private readonly tickGapMs: number[] = [];
  private readonly clientTickMs: number[] = [];
  private readonly longFrames: number[] = [0, 0, 0];
  /**
   * Camera height above the terrain at the view centre, one sample per frame. Percentiles over
   * frames are percentiles over time, because frames are what time is made of here - so p50 is
   * the zoom the session actually played at, not a zoom it merely passed through.
   * <p>
   * It exists to answer whether the renderer textures can be made smaller. Their texel density
   * was measured against the starting view (height 30) and looked two to seven times finer than
   * the screen can show - but the zoom clamps down to 5, and at that end every ground texture is
   * already too coarse for the pixels it covers. Shrinking them is only defensible if nobody
   * goes there. This says whether anybody does.
   */
  private readonly cameraHeight: number[] = [];

  private periodStart: number | null = null;
  private lastFrameTime: number | null = null;
  private lastTickTime: number | null = null;
  private emitted = 0;

  constructor(private readonly sceneStats: () => RenderTelemetrySceneStats) {
    document.addEventListener("visibilitychange", () => this.reset());
  }

  /**
   * One rendered frame.
   *
   * @param now       performance.now() taken right after scene.render() returned
   * @param renderMs  CPU milliseconds spent inside scene.render()
   * @param drawCalls GL draw calls that frame took, or -1 where the engine keeps no counter
   * @param cameraHeight camera height above the terrain at the view centre, i.e. the zoom level
   */
  recordFrame(now: number, renderMs: number, drawCalls: number, cameraHeight: number): void {
    if (this.periodStart === null) {
      this.periodStart = now;
    }
    const periodStart = this.periodStart;
    if (this.lastFrameTime !== null) {
      const interval = now - this.lastFrameTime;
      this.frameMs.push(interval);
      for (let i = 0; i < RenderTelemetry.LONG_FRAME_MS.length; i++) {
        if (interval > RenderTelemetry.LONG_FRAME_MS[i]) {
          this.longFrames[i]++;
        }
      }
    }
    this.lastFrameTime = now;
    this.renderMs.push(renderMs);
    this.drawCalls.push(drawCalls);
    this.cameraHeight.push(cameraHeight);

    // Both conditions, not either: time alone would turn two frames into a percentile, and frames
    // alone would turn a burst into a period. A device that meets one of them late meets the pair
    // late, which is a longer period - never a lost one.
    if (now - periodStart >= this.periodLength() && this.frameMs.length >= this.minFrames()) {
      this.emit(now, periodStart);
    }
  }

  /**
   * One game-engine tick arriving on the main thread. Separates "the worker fell behind" from
   * "the renderer fell behind" — the two feel identical to a player and have nothing in common.
   *
   * @param clientTickMs main-thread milliseconds spent applying that tick
   */
  recordTick(clientTickMs: number): void {
    const now = performance.now();
    if (this.lastTickTime !== null) {
      this.tickGapMs.push(now - this.lastTickTime);
    }
    this.lastTickTime = now;
    this.clientTickMs.push(clientTickMs);
  }

  /**
   * How long the window being filled runs for. Keyed on what has actually been reported rather
   * than on how many windows were attempted: a first period thrown away for too few frames leaves
   * this short, so the next attempt is short too. A session that cannot fill three seconds will
   * not fill ten.
   */
  private periodLength(): number {
    return this.emitted === 0 ? RenderTelemetry.FIRST_PERIOD_MS : RenderTelemetry.PERIOD_MS;
  }

  private minFrames(): number {
    return this.emitted === 0 ? RenderTelemetry.FIRST_MIN_FRAMES : RenderTelemetry.MIN_FRAMES;
  }

  private emit(now: number, periodStart: number): void {
    const periodMs = now - periodStart;
    const frames = this.frameMs.length;
    // A tab that was in the background for its whole life never fires visibilitychange, so the
    // reset that handles a tab being switched away never runs for it. Its frames are throttled to
    // about 1 Hz and would arrive as a device drawing one frame a second - which, now that a slow
    // period is no longer thrown away for being slow, is indistinguishable from the phones this
    // exists to find.
    if (document.visibilityState === 'hidden') {
      this.reset();
      return;
    }
    const stats = this.safeSceneStats();
    const frame = this.percentiles(this.frameMs);
    const render = this.percentiles(this.renderMs);
    const draw = this.percentiles(this.drawCalls);
    const gap = this.percentiles(this.tickGapMs);
    const apply = this.percentiles(this.clientTickMs);
    // Reported low end first, unlike every other series on this line: for a frame time the tail
    // that hurts is the slow one, for zoom it is the close one. p50 is the view the session
    // played at, min and p05 say how far in it ever went.
    const zoom = this.lowPercentiles(this.cameraHeight);
    const fps = frames / (periodMs / 1000);

    // Flat, unique key=value pairs on one line: the analysis is a regex over Cloud Logging output,
    // and the container log splits multi-line payloads into separate entries anyway.
    Telemetry.send(
      `[RenderTelemetry] session=${this.sessionUuid()} seq=${++this.emitted} ` +
      `periodS=${(periodMs / 1000).toFixed(1)} frames=${frames} fps=${fps.toFixed(1)} ` +
      `frameP50=${frame.p50.toFixed(1)} frameP95=${frame.p95.toFixed(1)} frameP99=${frame.p99.toFixed(1)} frameMax=${frame.max.toFixed(1)} ` +
      `long50=${this.longFrames[0]} long100=${this.longFrames[1]} long250=${this.longFrames[2]} ` +
      `renderP50=${render.p50.toFixed(1)} renderP95=${render.p95.toFixed(1)} renderMax=${render.max.toFixed(1)} ` +
      `drawP50=${draw.p50.toFixed(0)} drawMax=${draw.max.toFixed(0)} ` +
      `ticks=${this.tickGapMs.length} tickGapP50=${gap.p50.toFixed(0)} tickGapMax=${gap.max.toFixed(0)} ` +
      `tickApplyP50=${apply.p50.toFixed(1)} tickApplyMax=${apply.max.toFixed(1)} ` +
      `meshes=${stats.meshes} activeMeshes=${stats.activeMeshes} activeIndices=${stats.activeIndices} materials=${stats.materials} ` +
      `disabledMeshes=${stats.disabledMeshes} instanced=${stats.instancedMeshes} shadowCasters=${stats.shadowCasters} ` +
      `shadowMap=${stats.shadowMapSize} shadows=${stats.shadowsEnabled ? "on" : "off"} ` +
      `parked=${stats.parkedMeshes} parkingFilter=${stats.parkingFilter} ` +
      `meshTop="${this.clean(stats.meshTop)}" indexTop="${this.clean(stats.indexTop)}" ` +
      `heapMb=${stats.heapUsedMb} heapLimitMb=${stats.heapLimitMb} textures=${stats.textureCount} textureMb=${stats.textureMb} geometries=${stats.geometries} ` +
      `backbuffer=${stats.renderWidth}x${stats.renderHeight} scaling=${stats.hardwareScaling.toFixed(2)} dpr=${window.devicePixelRatio} ` +
      `zoomMin=${zoom.min.toFixed(1)} zoomP05=${zoom.p05.toFixed(1)} zoomP50=${zoom.p50.toFixed(1)} zoomP95=${zoom.p95.toFixed(1)} ` +
      `clumps=${stats.clumps} clumpBuilds=${stats.clumpBuilds} clumpBuildMax=${stats.clumpBuildMaxMs.toFixed(0)} ` +
      `glide=${stats.glideFixed ? 'fixed' : 'adaptive'} glideMs=${stats.glideMs.toFixed(0)} unitFrames=${stats.unitFrames} ` +
      `glideWaitPct=${stats.unitFrames > 0 ? (100 * stats.unitWaitFrames / stats.unitFrames).toFixed(1) : -1} ` +
      `creates=${stats.creates} createMs=${stats.createMs.toFixed(0)} ` +
      `createAvgMs=${stats.creates > 0 ? (stats.createMs / stats.creates).toFixed(1) : -1} copy=${stats.fastCopy ? 'fast' : 'babylon'} ` +
      `touch=${navigator.maxTouchPoints > 0} gpu="${this.shortGpu(stats.gpu)}"`
    );
    this.reset();
  }

  /**
   * Drop the current period and start a new one. Used both after emitting and whenever the tab's
   * visibility flips — the frames either side of that flip are not comparable.
   */
  private reset(): void {
    this.frameMs.length = 0;
    this.renderMs.length = 0;
    this.drawCalls.length = 0;
    this.tickGapMs.length = 0;
    this.clientTickMs.length = 0;
    this.cameraHeight.length = 0;
    this.longFrames.fill(0);
    this.periodStart = null;
    this.lastFrameTime = null;
    this.lastTickTime = null;
  }

  /** The same idea as {@link percentiles}, read from the other end - see the call site for why. */
  private lowPercentiles(values: number[]): { min: number, p05: number, p50: number, p95: number } {
    if (values.length === 0) {
      return {min: -1, p05: -1, p50: -1, p95: -1};
    }
    const sorted = [...values].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    return {min: sorted[0], p05: at(0.05), p50: at(0.5), p95: at(0.95)};
  }

  private percentiles(values: number[]): { p50: number, p95: number, p99: number, max: number } {
    if (values.length === 0) {
      return {p50: 0, p95: 0, p99: 0, max: 0};
    }
    const sorted = [...values].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    return {p50: at(0.5), p95: at(0.95), p99: at(0.99), max: sorted[sorted.length - 1]};
  }

  /**
   * The uuid the startup tracking and the engine already share, so a lagging period can be joined
   * back to that session's device, campaign source and quest progress in MongoDB.
   */
  private sessionUuid(): string {
    return (window as any).RAZ_gameSessionUuid ?? "unknown";
  }

  private shortGpu(gpu: string | null): string {
    if (!gpu) {
      return "unknown";
    }
    const clean = this.clean(gpu);
    return clean.length > RenderTelemetry.GPU_MAX_CHARS
      ? clean.substring(0, RenderTelemetry.GPU_MAX_CHARS)
      : clean;
  }

  /** A quote inside a value would break the key="value" shape the line promises. */
  private clean(value: string): string {
    return value.replace(/"/g, "'");
  }

  /** A broken counter must not cost the whole period's numbers. */
  private safeSceneStats(): RenderTelemetrySceneStats {
    try {
      return this.sceneStats();
    } catch (e) {
      return {
        meshes: -1, activeMeshes: -1, activeIndices: -1, materials: -1,
        disabledMeshes: -1, instancedMeshes: -1, shadowCasters: -1, shadowsEnabled: true,
        shadowMapSize: -1, meshTop: "unknown", indexTop: "unknown",
        heapUsedMb: -1, heapLimitMb: -1, textureCount: -1, textureMb: -1, geometries: -1,
        parkedMeshes: -1, parkingFilter: false,
        renderWidth: -1, renderHeight: -1, hardwareScaling: -1, gpu: null,
        clumps: -1, clumpBuilds: -1, clumpBuildMaxMs: -1,
        glideMs: -1, glideFixed: false, unitFrames: 0, unitWaitFrames: 0,
        creates: 0, createMs: 0, fastCopy: false
      };
    }
  }
}
