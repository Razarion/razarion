import {isTouchDevice} from './prompt-geometry';

/**
 * "Tap to go there", at the tip of the out-of-view arrow.
 *
 * The arrow says where the target is but not how far, and on PROD 42 % of the players stuck with
 * the target out of view never found it again although nearly all of them had swiped before
 * (2026-09-23). The chip does what the minimap does: it takes the camera to the target in one tap.
 *
 * Plain DOM over the canvas, not Babylon GUI: a finger and a mouse both reach it the same way, and
 * a tap on it never falls through to the ground below as a move order.
 */
/** Marks an element the tips put over the picture themselves - see isCoveredByHtml. */
export const TIP_OVERLAY_ATTRIBUTE = 'data-raz-tip-overlay';

export class OutOfViewJump {
  /**
   * How far from the picture's centre the chip sits, as a share of its shorter side: just past the
   * tip of the arrow, which the material draws around the centre - not out at the edge, where the
   * minimap, the chat and the cockpit are.
   */
  private static readonly RADIUS_SHARE = 0.3;
  /** Never closer to an edge than this, so the chip stays whole on a narrow phone. */
  private static readonly EDGE_MARGIN_PX = 64;
  private element: HTMLButtonElement | null = null;
  private target: { x: number, y: number } | null = null;
  private onJump: ((x: number, y: number) => void) | null = null;

  constructor(private readonly canvas: () => HTMLCanvasElement | null) {
  }

  /**
   * @param angle the arrow's angle - 0 is east, counter-clockwise, north up the picture
   * @param anchor where the chip goes, in CSS pixels from the canvas' top left: just past the end of
   *               the trail on the ground. Without one it sits on the ray along the angle.
   */
  show(target: { x: number, y: number }, angle: number, onJump: (x: number, y: number) => void,
       anchor: { x: number, y: number } | null = null): void {
    const canvas = this.canvas();
    if (!canvas) {
      return;
    }
    this.target = target;
    this.onJump = onJump;
    if (!this.element) {
      this.element = this.create();
      // Fixed to the window rather than inside the canvas' container, which is not positioned:
      // the place is computed from the canvas' own rectangle either way.
      document.body.appendChild(this.element);
    }
    this.place(canvas, angle, anchor);
  }

  hide(): void {
    this.element?.remove();
    this.element = null;
    this.target = null;
    this.onJump = null;
  }

  isShown(): boolean {
    return this.element !== null;
  }

  private create(): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = isTouchDevice() ? 'Tap to go there' : 'Click to go there';
    button.setAttribute('aria-label', 'Move the camera to the target');
    // The tips' own hint, not part of the HUD: BabylonRenderServiceAccessImpl#isCoveredByHtml looks
    // through it, or the target it brought into the middle of the picture counted as covered by it.
    button.setAttribute(TIP_OVERLAY_ATTRIBUTE, '');
    Object.assign(button.style, {
      position: 'fixed',
      zIndex: '5',
      transform: 'translate(-50%, -50%)',
      padding: '8px 14px',
      minHeight: '40px',
      border: '2px solid #e8b400',
      borderRadius: '10px',
      background: '#0b7a1a',
      color: '#ffffff',
      font: '600 14px sans-serif',
      whiteSpace: 'nowrap',
      cursor: 'pointer',
      touchAction: 'manipulation',
      boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
    } as Partial<CSSStyleDeclaration>);
    // pointerdown, not click: stopping it here is what keeps the canvas from seeing a press and
    // starting a pan or a terrain tap under the chip.
    button.addEventListener('pointerdown', event => event.stopPropagation());
    button.addEventListener('click', event => {
      event.stopPropagation();
      const target = this.target;
      const onJump = this.onJump;
      if (target && onJump) {
        onJump(target.x, target.y);
      }
    });
    return button;
  }

  /**
   * At the anchor, or on the ray from the picture's centre along the arrow; either way kept inside
   * the picture.
   */
  private place(canvas: HTMLCanvasElement, angle: number, anchor: { x: number, y: number } | null): void {
    const canvasRect = canvas.getBoundingClientRect();
    const halfWidth = Math.max(0, canvasRect.width / 2 - OutOfViewJump.EDGE_MARGIN_PX * 1.6);
    const halfHeight = Math.max(0, canvasRect.height / 2 - OutOfViewJump.EDGE_MARGIN_PX);
    if (anchor) {
      const x = Math.min(Math.max(anchor.x - canvasRect.width / 2, -halfWidth), halfWidth);
      const y = Math.min(Math.max(anchor.y - canvasRect.height / 2, -halfHeight), halfHeight);
      const center = {x: canvasRect.left + canvasRect.width / 2, y: canvasRect.top + canvasRect.height / 2};
      // The end of the trail is out near the edge, where the quest panel and the minimap are: on
      // PROD the chip sat half under them (playtest 2026-12-23). Back along the trail until clear.
      const place = pullTowardCenter({x: center.x + x, y: center.y + y}, center,
        point => this.isClearOfHud(canvas, point));
      this.element!.style.left = `${place.x}px`;
      this.element!.style.top = `${place.y}px`;
      return;
    }
    const dx = Math.cos(angle);
    const dy = -Math.sin(angle); // north is up the picture
    const scale = Math.min(
      Math.min(canvasRect.width, canvasRect.height) * OutOfViewJump.RADIUS_SHARE,
      Math.abs(dx) > 1e-6 ? halfWidth / Math.abs(dx) : Number.POSITIVE_INFINITY,
      Math.abs(dy) > 1e-6 ? halfHeight / Math.abs(dy) : Number.POSITIVE_INFINITY);
    const left = canvasRect.left + canvasRect.width / 2 + dx * scale;
    const top = canvasRect.top + canvasRect.height / 2 + dy * scale;
    this.element!.style.left = `${left}px`;
    this.element!.style.top = `${top}px`;
  }

  /**
   * Whether the chip, centred on the point, shows the picture all around: its centre and corners
   * each hit the canvas first, looking through the tips' own overlays (the chip among them).
   */
  private isClearOfHud(canvas: HTMLCanvasElement, point: { x: number, y: number }): boolean {
    const halfWidth = (this.element?.offsetWidth ?? 0) / 2;
    const halfHeight = (this.element?.offsetHeight ?? 0) / 2;
    const probes = [[0, 0], [-halfWidth, -halfHeight], [halfWidth, -halfHeight], [-halfWidth, halfHeight], [halfWidth, halfHeight]];
    try {
      return probes.every(([dx, dy]) => {
        const hit = document.elementsFromPoint(point.x + dx, point.y + dy)
          .find(element => !element.closest('[' + TIP_OVERLAY_ATTRIBUTE + ']'));
        return hit === canvas;
      });
    } catch (error) {
      return true;
    }
  }
}

/** How many places along the way back toward the centre are tried. */
const PULL_STEPS = 6;
/** Never closer to the centre than this share of the way: the target comes into the middle there. */
const PULL_MIN_SHARE = 0.25;

/**
 * The first place, going from the start back toward the centre, that isFree accepts; the start
 * itself when none is. Pure, for the spec.
 */
export function pullTowardCenter(start: { x: number, y: number }, center: { x: number, y: number },
                                 isFree: (point: { x: number, y: number }) => boolean): { x: number, y: number } {
  for (let i = 0; i <= PULL_STEPS; i++) {
    const share = 1 - (1 - PULL_MIN_SHARE) * i / PULL_STEPS;
    const point = {x: center.x + (start.x - center.x) * share, y: center.y + (start.y - center.y) * share};
    if (isFree(point)) {
      return point;
    }
  }
  return start;
}
