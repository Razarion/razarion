import {HttpClient, HttpContext} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {firstValueFrom} from 'rxjs';
import {
  PlanetEditorControllerClient,
  PlanetServerInfo,
  ScatterBrushControllerClient,
  ScatterBrushEntity,
  TerrainEditorControllerClient,
  TerrainObjectConfig,
  TerrainObjectEditorControllerClient,
  TerrainObjectPosition
} from '../../../../../../../src/app/generated/razarion-share';
import {PLANET_PATH} from '../../../../../../../src/app/auth/planet-path';
import {PlanetServersService} from '../../../../../../../src/app/backend/planet-servers.service';
import {HeightMap} from '../../../../../../../src/app/editor/terrain-editor/height-map';
import {miniMapHeights, shadeMiniMap} from '../../../../../../../src/app/editor/terrain-editor/mini-map-shading';
import {objectChanges, objectConflicts} from '../../../../../../../src/app/editor/terrain-editor/terrain-object-draft';
import {ConflictError} from '../planet-config.service';

/** See RadarComponent.MINI_MAP_IMAGE_WIDTH */
const MINI_MAP_SIZE = 2048;

export interface TerrainData {
  map: HeightMap;
  objects: TerrainObjectPosition[];
  types: TerrainObjectConfig[];
  presets: ScatterBrushEntity[];
}

/** Reads and writes the ground and the terrain objects of a planet, at the server that runs it */
@Injectable({providedIn: 'root'})
export class TerrainService {
  private readonly httpClient = inject(HttpClient);
  private readonly planetServers = inject(PlanetServersService);

  async load(planet: PlanetServerInfo): Promise<TerrainData> {
    const adapter = this.planetServers.adapter(planet.path);
    const [heights, config, objects, types, presets] = await Promise.all([
      this.readHeights(planet),
      new PlanetEditorControllerClient(adapter).read(planet.planetId),
      this.readObjects(planet),
      new TerrainObjectEditorControllerClient(adapter).readAll(),
      this.readPresets(planet)
    ]);
    return {map: new HeightMap(heights, config.size?.x ?? 0, config.size?.y ?? 0), objects, types, presets};
  }

  /** Returns the objects as they are on the server then, the new ones with their ids. Throws ConflictError. */
  async saveObjects(planet: PlanetServerInfo, original: TerrainObjectPosition[], draft: TerrainObjectPosition[]): Promise<TerrainObjectPosition[]> {
    const changes = objectChanges(original, draft);
    const conflicts = objectConflicts(await this.readObjects(planet), original, changes);
    if (conflicts.length > 0) {
      throw new ConflictError([`${conflicts.length} of the terrain objects`]);
    }
    await this.client(planet).updateTerrain(planet.planetId, {
      createdTerrainObjects: changes.created,
      updatedTerrainObjects: changes.updated,
      deletedTerrainObjectsIds: changes.deleted
    });
    return this.readObjects(planet);
  }

  /** Returns the heights as they are on the server then. Throws ConflictError. */
  async saveHeights(planet: PlanetServerInfo, map: HeightMap): Promise<HeightMap> {
    const merged = map.mergeInto(await this.readHeights(planet));
    if (!merged) {
      throw new ConflictError(['the ground in the same place']);
    }
    await this.client(planet).updateCompressedHeightMap(planet.planetId, new Blob([await gzip(merged)], {type: 'application/octet-stream'}));
    return new HeightMap(merged, map.nodesX, map.nodesY);
  }

  /** The file the editor in the game wrote as well: the heights as the server stores them, gzip */
  async toFile(map: HeightMap): Promise<Blob> {
    return new Blob([await gzip(map.toUint16Array())], {type: 'application/octet-stream'});
  }

  async fromFile(file: File): Promise<Uint16Array> {
    try {
      return new Uint16Array(await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    } catch (e) {
      console.warn('[Studio] height map file', e);
      throw new Error(`${file.name} is not a height map.`);
    }
  }

  /** The image the players see on the radar: it is stored, and does not change with the ground by itself */
  async saveMiniMap(planet: PlanetServerInfo, map: HeightMap): Promise<HTMLCanvasElement> {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = MINI_MAP_SIZE;
    const context = canvas.getContext('2d')!;
    const image = context.createImageData(MINI_MAP_SIZE, MINI_MAP_SIZE);
    const heights = miniMapHeights((x, y) => map.nodeHeight(x, y), map.nodesX, map.nodesY, MINI_MAP_SIZE, MINI_MAP_SIZE);
    shadeMiniMap(heights, MINI_MAP_SIZE, MINI_MAP_SIZE, map.nodesX / MINI_MAP_SIZE, image.data);
    context.putImageData(image, 0, 0);
    // As TerrainEditorComponent.saveMiniMap
    await this.client(planet).updateMiniMapImage(planet.planetId, canvas.toDataURL('image/jpeg', 0.85));
    return canvas;
  }

  async readPresets(planet: PlanetServerInfo): Promise<ScatterBrushEntity[]> {
    return this.presetClient(planet).readAll();
  }

  /** With id null a new one. Returns its id. */
  async savePreset(planet: PlanetServerInfo, id: number | null, name: string, values: object): Promise<number> {
    const client = this.presetClient(planet);
    const presetId = id ?? (await client.create()).id;
    await client.update({id: presetId, internalName: name, presetJson: JSON.stringify(values)});
    return presetId;
  }

  async deletePreset(planet: PlanetServerInfo, id: number): Promise<void> {
    await this.presetClient(planet).delete(id);
  }

  private async readHeights(planet: PlanetServerInfo): Promise<Uint16Array> {
    return new Uint16Array(await firstValueFrom(this.httpClient.get(`/rest/terrainHeightMap/${planet.planetId}`, {
      responseType: 'arraybuffer', context: new HttpContext().set(PLANET_PATH, planet.path)
    })));
  }

  private async readObjects(planet: PlanetServerInfo): Promise<TerrainObjectPosition[]> {
    return this.client(planet).getTerrainObjectPositions(planet.planetId);
  }

  private client(planet: PlanetServerInfo): TerrainEditorControllerClient {
    return new TerrainEditorControllerClient(this.planetServers.adapter(planet.path));
  }

  private presetClient(planet: PlanetServerInfo): ScatterBrushControllerClient {
    return new ScatterBrushControllerClient(this.planetServers.adapter(planet.path));
  }
}

/** By the browser beside the page: 50 MB would stop it for seconds */
function gzip(heights: Uint16Array): Promise<ArrayBuffer> {
  return new Response(new Blob([heights as Uint16Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
}
