import { BabylonRenderServiceAccessImpl } from 'src/app/game/renderer/babylon-render-service-access-impl.service';
import { DecimalPosition, GameUiControl } from 'src/app/gwtangular/GwtAngularFacade';
import {ViewField} from "../../../renderer/view-field";

/** A point on the ground, in metres. */
export interface MapPoint {
    x: number;
    y: number;
}

export abstract class AbstractMiniMap {
    /**
     * Above this the canvas would cost more memory than it gains in sharpness: an expanded phone
     * map of 420 CSS pixels is already 1260 device pixels square at three.
     */
    private static readonly MAX_PIXEL_RATIO = 3;
    private canvasElement!: HTMLCanvasElement;
    private width!: number;
    private height!: number;
    private pixelRatio = 1;
    private ctx!: CanvasRenderingContext2D;
    private viewField?: ViewField;
    private zoom!: number;
    /**
     * Where the map is centred when the player has dragged it away from the camera; null while it
     * follows the camera. Every layer gets the same value from RadarComponent, or the ground and
     * the units on it drift apart.
     */
    private mapCenter: MapPoint | null = null;

    constructor(
        protected readonly gameUiControl: GameUiControl,
        protected readonly renderService: BabylonRenderServiceAccessImpl) {
        this.gameUiControl = gameUiControl;
    }

    protected abstract setupTransformation(zoom: number, ctx: CanvasRenderingContext2D, width: number, height: number): void;

    protected abstract draw(ctx: CanvasRenderingContext2D): void;

    public init(canvasElement: Element, width: number, height: number, zoom: number): void {
        this.canvasElement = canvasElement as HTMLCanvasElement;
        this.ctx = this.canvasElement.getContext("2d") as CanvasRenderingContext2D;
        this.zoom = zoom;
        this.resize(width, height);
    }

    /**
     * Changes the drawing surface without touching what is drawn on it. The phone radar sits in the
     * corner at about a hundred pixels and grows to most of the screen when the player expands it -
     * as one component, not two. Two instances would each hold their own view field listener and
     * item updater, and MiniTerrain would fetch the planet image a second time (a revalidation at
     * least, and a full download whenever the browser has not kept it).
     * <p>
     * width and height are CSS pixels, and everything drawn is placed in them. The canvas itself has
     * as many pixels as the screen does: at one canvas pixel per CSS pixel a phone with a pixel
     * ratio of 2.6 stretched the whole map - ground, units, the view field's frame - by that much
     * (2026-12-11).
     * <p>
     * The canvas is cleared by the assignment; the caller redraws.
     */
    public resize(width: number, height: number): void {
        this.pixelRatio = Math.min(Math.max(window.devicePixelRatio || 1, 1), AbstractMiniMap.MAX_PIXEL_RATIO);
        this.canvasElement.width = Math.round(width * this.pixelRatio);
        this.canvasElement.height = Math.round(height * this.pixelRatio);
        this.canvasElement.style.width = width + 'px';
        this.canvasElement.style.height = height + 'px';
        this.width = width;
        this.height = height;
    }

    public update(): void {
        this.clearCanvas();

        this.ctx.save();
        this.resetToCssPixels(this.ctx);
        this.setupTransformation(this.zoom, this.ctx, this.width, this.height);
        this.draw(this.ctx);
        this.ctx.restore();
    }

    protected clearCanvas(): void {
        this.ctx.save();
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, this.canvasElement.width, this.canvasElement.height);
        this.ctx.restore();
    }

    /**
     * Drops the world transformation: from here on the drawing is in CSS pixels of the map, origin
     * top left, y down. Where a layer used to set the identity for this, which now would be the
     * canvas's device pixels.
     */
    protected resetToCssPixels(ctx: CanvasRenderingContext2D): void {
        ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    }

    /** Device pixels per CSS pixel. Shadows are not transformed and have to be scaled by hand. */
    protected getPixelRatio(): number {
        return this.pixelRatio;
    }

    protected setupGameScale(): number {
        let planetSize: DecimalPosition = this.gameUiControl.getPlanetConfig().getSize();
        let scale: number = Math.min(this.width / planetSize.getX(), this.height / planetSize.getY());
        scale *= this.zoom;
        return scale;
    }

    public setViewField(viewField: ViewField): void {
        this.viewField = viewField;
    }

    protected getViewField(): ViewField {
        if (!this.viewField) {
            this.viewField = this.renderService.getCurrentViewField();
        }
        return this.viewField;
    }

    /** null: back to following the camera. */
    public setMapCenter(mapCenter: MapPoint | null): void {
        this.mapCenter = mapCenter;
    }

    /** The point the map is centred on before it is stopped at the planet's edge. */
    protected getMapCenter(): MapPoint {
        if (this.mapCenter) {
            return this.mapCenter;
        }
        const center = this.getViewField().getCenter();
        return {x: center.getX(), y: center.getY()};
    }

    protected getWidth(): number {
        return this.width;
    }

    protected getHeight(): number {
        return this.height;
    }

    public setZoom(zoom: number): void {
        this.zoom = zoom;
    }

    protected getZoom(): number {
        return this.zoom;
    }
}
