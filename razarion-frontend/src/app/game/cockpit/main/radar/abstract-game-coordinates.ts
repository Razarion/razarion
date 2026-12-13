import { DecimalPosition, GameUiControl } from 'src/app/gwtangular/GwtAngularFacade';
import { AbstractMiniMap, MapPoint } from './abstract-mini-map';
import { BabylonRenderServiceAccessImpl } from 'src/app/game/renderer/babylon-render-service-access-impl.service';
import { GwtInstance } from 'src/app/gwtangular/GwtInstance';

export abstract class AbstractGameCoordinates extends AbstractMiniMap {
    constructor(gameUiControl: GameUiControl, renderService: BabylonRenderServiceAccessImpl) {
        super(gameUiControl, renderService);
    }

    protected setupTransformation(zoom: number, ctx: CanvasRenderingContext2D, width: number, height: number): void {
        let planetSize: DecimalPosition = this.gameUiControl.getPlanetConfig().getSize();

        let scale: number = this.setupGameScale();

        let xShift: number = this.setupXShift(width, planetSize.getX(), scale, this.getMapCenter());
        let yShift: number = this.setupYShift(height, planetSize.getY(), scale, this.getMapCenter());


        ctx.scale(scale, -scale);
        ctx.translate(-xShift, -yShift);
    }

    public canvasToReal(canvasPositionX: number, canvasPositionY: number): DecimalPosition {
        let planetSize: DecimalPosition = this.gameUiControl.getPlanetConfig().getSize();

        let scale: number = this.setupGameScale();
        let real = GwtInstance.newDecimalPosition(canvasPositionX / scale, canvasPositionY / -scale);
        real = real.add(this.setupXShift(this.getWidth(), planetSize.getX(), scale, this.getMapCenter()), this.setupYShift(this.getHeight(), planetSize.getY(), scale, this.getMapCenter()));
        return real;
    }

    /** The inverse of {@link canvasToReal}: where a ground point lands on the canvas, in pixels. */
    public realToCanvas(realX: number, realY: number): { x: number, y: number } {
        let planetSize: DecimalPosition = this.gameUiControl.getPlanetConfig().getSize();
        let scale: number = this.setupGameScale();
        let xShift = this.setupXShift(this.getWidth(), planetSize.getX(), scale, this.getMapCenter());
        let yShift = this.setupYShift(this.getHeight(), planetSize.getY(), scale, this.getMapCenter());
        return {x: (realX - xShift) * scale, y: (realY - yShift) * -scale};
    }

    /** Map pixels per metre at the current zoom and size. */
    public getGameScale(): number {
        return this.setupGameScale();
    }

    /**
     * The centre the map really shows: the asked-for one stopped at the planet's edge. A drag keeps
     * this one rather than its own sum, or pulling past the edge would leave a stretch to pull back
     * through before the map moved again.
     */
    public clampedCenter(center: MapPoint): MapPoint {
        const planetSize: DecimalPosition = this.gameUiControl.getPlanetConfig().getSize();
        const scale = this.setupGameScale();
        return {
            x: AbstractGameCoordinates.clampCenter(center.x, this.getWidth() / scale / 2.0, planetSize.getX()),
            y: AbstractGameCoordinates.clampCenter(center.y, this.getHeight() / scale / 2.0, planetSize.getY())
        };
    }

    /** The centre the map shows right now, edge stop included. */
    public currentCenter(): MapPoint {
        return this.clampedCenter(this.getMapCenter());
    }

    protected toCanvasPixel(pixels: number): number {
        return pixels / this.setupGameScale();
    }

    /**
     * The map follows the camera and stops at the planet's edge, so it never shows what lies
     * beyond. Between 23.09. and 28.09.2026 it stayed centred instead: the desktop dock was round,
     * and a map stopped at the edge pushed the noob island - in the planet's lower left corner,
     * where every new player starts - into a corner the circle cut off. The dock is square now.
     * Since 2026-12-11 the ground image is drawn in these coordinates too (MiniTerrain), so it can no
     * longer drift apart from the units.
     */
    private setupXShift(width: number, planetSizeX: number, scale: number, center: MapPoint): number {
        const half = width / scale / 2.0;
        return AbstractGameCoordinates.clampCenter(center.x, half, planetSizeX) - half;
    }

    private setupYShift(height: number, planetSizeY: number, scale: number, center: MapPoint): number {
        const half = height / scale / 2.0;
        return AbstractGameCoordinates.clampCenter(center.y, half, planetSizeY) + half;
    }

    /**
     * The centre the map shows: the camera's, moved in just far enough that the window of
     * half-width half stays on [0, size]. A window wider than the planet is centred on it.
     */
    static clampCenter(center: number, half: number, size: number): number {
        if (2 * half >= size) {
            return size / 2;
        }
        return Math.min(Math.max(center, half), size - half);
    }
}
