import {Injectable, inject} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {
  BotConfig,
  BoxItemTypeEditorControllerClient,
  LevelEditorControllerClient,
  ObjectNameId,
  PlanetEditorControllerClient,
  PlanetMgmtControllerClient,
  PlanetServerInfo,
  QuestPassRate,
  QuestPassRateControllerClient,
  ResourceItemTypeEditorControllerClient,
  ServerGameEngineConfig,
  ServerGameEngineEditorControllerClient
} from '../../../../../../src/app/generated/razarion-share';
import {BASE_ITEM_TYPE_EDITOR_PATH} from '../../../../../../src/app/common';
import {PlanetServersService} from '../../../../../../src/app/backend/planet-servers.service';
import {Entry, mergeEntries, mergeQuestGroups} from '../../../../../../src/app/editor/region-map/config-merge';

/** The lists with their own update endpoint and their own way to become live. Quests need none: the server reads them when it gives one. */
export type EditableLayer = 'start' | 'resource' | 'box' | 'bot';

export const RESTARTS: Record<EditableLayer, { label: string, warning: string | null }> = {
  start: {label: 'Restart planet (warm)', warning: 'Every player on this planet is interrupted and reloads.'},
  resource: {label: 'Restart resource regions', warning: null},
  box: {label: 'Restart box regions', warning: null},
  bot: {label: 'Restart bots', warning: 'All bots of this planet are removed and set up again.'}
};

export interface PlanetData {
  config: ServerGameEngineConfig;
  /** Edge length in metres */
  size: number;
  levelNumbers: Map<number, number>;
  itemTypeNames: Map<number, string>;
  resourceTypeNames: Map<number, string>;
  boxTypeNames: Map<number, string>;
}

/** What is on the server is not what the edit was made on */
export class ConflictError extends Error {
  constructor(readonly names: string[]) {
    super(`Changed on the server meanwhile: ${names.join(', ')}. Nothing of this type was saved. Reload and edit again.`);
  }
}

/**
 * Reads and writes the content of a planet without the game. Every call goes to the server that runs the
 * planet: the database is shared, a restart is not.
 */
@Injectable({providedIn: 'root'})
export class PlanetConfigService {
  private readonly httpClient = inject(HttpClient);
  private readonly planetServers = inject(PlanetServersService);

  async planets(): Promise<PlanetServerInfo[]> {
    try {
      // Not PlanetServersService.servers(), which asks the planet this browser last played on
      return await new PlanetMgmtControllerClient(this.planetServers.adapter('')).planetServers();
    } catch (e) {
      console.warn('Planets not available', e);
      throw new Error('The planets could not be read. Log in as admin at the top right, then press Reload.');
    }
  }

  async load(planet: PlanetServerInfo): Promise<PlanetData> {
    const adapter = this.planetServers.adapter(planet.path);
    const [config, planetConfig, levels, itemTypes, resourceTypes, boxTypes] = await Promise.all([
      new ServerGameEngineEditorControllerClient(adapter).read4Planet(planet.planetId),
      new PlanetEditorControllerClient(adapter).read(planet.planetId),
      new LevelEditorControllerClient(adapter).readAll(),
      adapter.request<ObjectNameId[]>({method: 'GET', url: `${BASE_ITEM_TYPE_EDITOR_PATH.substring(1)}/objectNameIds`}),
      new ResourceItemTypeEditorControllerClient(adapter).getObjectNameIds(),
      new BoxItemTypeEditorControllerClient(adapter).getObjectNameIds()
    ]);
    const names = (types: ObjectNameId[]) => new Map(types.map(t => [t.id, t.internalName]));
    return {
      config,
      size: Math.max(planetConfig.size?.x ?? 0, planetConfig.size?.y ?? 0),
      levelNumbers: new Map(levels.map(l => [l.id, l.number])),
      itemTypeNames: names(itemTypes),
      resourceTypeNames: names(resourceTypes),
      boxTypeNames: names(boxTypes)
    };
  }

  /**
   * Puts the edits of regions or bots into the list as it is on the server now. Throws ConflictError.
   * Returns the ids the server gave to new bots, by their negative ids.
   */
  async saveList(planet: PlanetServerInfo, layer: EditableLayer, original: ServerGameEngineConfig, draft: ServerGameEngineConfig): Promise<Map<number, number>> {
    const client = this.client(planet);
    const fresh = await client.read4Planet(planet.planetId);
    switch (layer) {
      case 'start':
        await client.updateStartRegionConfig(fresh.id, withoutNewIds(merge(fresh.startRegionConfigs, original.startRegionConfigs, draft.startRegionConfigs)));
        break;
      case 'resource':
        await client.updateResourceRegionConfig(fresh.id, withoutNewIds(merge(fresh.resourceRegionConfigs, original.resourceRegionConfigs, draft.resourceRegionConfigs)));
        break;
      case 'box':
        await client.updateBoxRegionConfig(fresh.id, withoutNewIds(merge(fresh.boxRegionConfigs, original.boxRegionConfigs, draft.boxRegionConfigs)));
        break;
      case 'bot': {
        const bots = merge(fresh.botConfigs, original.botConfigs, draft.botConfigs);
        await client.updateBotConfig(fresh.id, bots.map(b => b.id < 0 ? {...b, id: 0} : b));
        const added = bots.filter(b => b.id < 0);
        return added.length > 0 ? this.newBotIds(client, planet, fresh.botConfigs, added) : new Map();
      }
    }
    return new Map();
  }

  /** The server does not say which ids it gave: the new ones are given in the order of the list */
  private async newBotIds(client: ServerGameEngineEditorControllerClient, planet: PlanetServerInfo, before: BotConfig[], added: BotConfig[]): Promise<Map<number, number>> {
    const now = (await client.read4Planet(planet.planetId)).botConfigs
      .filter(b => !before.some(o => o.id === b.id))
      .sort((a, b) => a.id - b.id);
    if (now.length !== added.length || now.some((b, i) => b.internalName !== added[i].internalName)) {
      throw new Error('The bots are saved, but the new ones were not found again. Reload before you go on.');
    }
    return new Map(added.map((b, i) => [b.id, now[i].id]));
  }

  async saveQuests(planet: PlanetServerInfo, original: ServerGameEngineConfig, draft: ServerGameEngineConfig): Promise<void> {
    const client = this.client(planet);
    const fresh = await client.read4Planet(planet.planetId);
    const merged = mergeQuestGroups(fresh.serverLevelQuestConfigs, original.serverLevelQuestConfigs, draft.serverLevelQuestConfigs);
    const conflicts = [...merged.conflicts.map(g => `the quests of a level (group ${g.id})`), ...merged.quests];
    if (conflicts.length > 0) {
      throw new ConflictError(conflicts);
    }
    await client.updateServerLevelQuestConfig(fresh.id, merged.entries.map(group => ({
      ...group,
      id: group.id !== null && group.id < 0 ? null : group.id,
      // 0 is a new quest: the server reads the id as a plain number
      questConfigs: group.questConfigs.map(q => q.id < 0 ? {...q, id: 0} : q)
    })));
  }

  passRates(planet: PlanetServerInfo, days: number): Promise<QuestPassRate[]> {
    return new QuestPassRateControllerClient(this.planetServers.adapter(planet.path)).load(days) as Promise<QuestPassRate[]>;
  }

  private client(planet: PlanetServerInfo): ServerGameEngineEditorControllerClient {
    return new ServerGameEngineEditorControllerClient(this.planetServers.adapter(planet.path));
  }

  restart(planet: PlanetServerInfo, layer: EditableLayer): Promise<void> {
    const client = new PlanetMgmtControllerClient(this.planetServers.adapter(planet.path));
    switch (layer) {
      case 'start':
        return client.restartPlanetWarm() as Promise<void>;
      case 'resource':
        return client.restartResourceRegions() as Promise<void>;
      case 'box':
        return client.restartBoxRegions() as Promise<void>;
      case 'bot':
        return client.restartBots() as Promise<void>;
    }
  }
}

/** The server gives an id to a region without one */
function withoutNewIds<T extends Entry>(regions: T[]): T[] {
  return regions.map(r => r.id !== null && r.id < 0 ? {...r, id: null} : r);
}

function merge<T extends Entry & { internalName: string }>(fresh: T[], original: T[], draft: T[]): T[] {
  const result = mergeEntries(fresh, original, draft);
  if (result.conflicts.length > 0) {
    throw new ConflictError(result.conflicts.map(c => c.internalName));
  }
  return result.entries;
}
