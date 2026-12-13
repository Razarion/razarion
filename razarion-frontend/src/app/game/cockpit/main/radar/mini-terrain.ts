import { getMiniMapPlanetUrl } from 'src/app/common';
import { BabylonRenderServiceAccessImpl } from 'src/app/game/renderer/babylon-render-service-access-impl.service';
import { DecimalPosition, GameUiControl } from 'src/app/gwtangular/GwtAngularFacade';
import { AbstractGameCoordinates } from './abstract-game-coordinates';
import { whenStartModelsReady } from 'src/app/game/renderer/boot-gate';

/**
 * The ground: the planet image the terrain editor saves, laid over the whole planet.
 * <p>
 * Drawn in the same world coordinates as the units since 2026-12-11. It used to work out its own
 * shift from the image's size in pixels, which fixed the image at 1000 x 1000 and had to repeat
 * every rule of AbstractGameCoordinates by hand. Now the image may have any size - a sharper one
 * only needs saving again in the editor.
 */
export class MiniTerrain extends AbstractGameCoordinates {
    private imageElement?: HTMLImageElement;

    constructor(gameUiControl: GameUiControl, renderService: BabylonRenderServiceAccessImpl) {
        super(gameUiControl, renderService);
    }

    public show(imageLoaderCallback: () => void): void {
        // 288 KB, after the builder rather than beside it (boot-gate.ts whenStartModelsReady)
        whenStartModelsReady().then(() => this.loadImage(imageLoaderCallback));
    }

    private loadImage(imageLoaderCallback: () => void): void {
        let imageUrl: string = getMiniMapPlanetUrl(this.gameUiControl.getPlanetConfig().getId());
        let image = new Image();
        image.onload = () => {
            this.imageElement = image;
            imageLoaderCallback && imageLoaderCallback();
        };
        image.onerror = () => {
            console.warn("MiniTerrain loading image failed: " + imageUrl);
        };
        // No cache-busting timestamp: the server answers with an entity tag and no-cache, so the
        // browser keeps the image and only asks whether it is still current.
        image.src = imageUrl;
    }

    protected draw(ctx: CanvasRenderingContext2D): void {
        if (this.imageElement == null) {
            return;
        }
        const planetSize: DecimalPosition = this.gameUiControl.getPlanetConfig().getSize();
        // The world transformation has y pointing north; the image's first row is the north edge.
        ctx.translate(0, planetSize.getY());
        ctx.scale(1, -1);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(this.imageElement, 0, 0, planetSize.getX(), planetSize.getY());
    }
}
