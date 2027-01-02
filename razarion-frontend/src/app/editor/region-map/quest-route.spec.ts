import {BotType, ConditionTrigger, ServerGameEngineConfig} from '../../generated/razarion-share';
import {collectQuestRoute, nearestPoint, routeStops} from './quest-route';

const rect = (x1: number, y1: number, x2: number, y2: number) =>
  ({polygon2D: {corners: [{x: x1, y: y1}, {x: x2, y: y1}, {x: x2, y: y2}, {x: x1, y: y2}], lines: []}, position: null, radius: null});

describe('quest-route', () => {
  const levelNumbers = new Map<number, number>([[272, 1], [277, 9], [278, 10]]);
  const names = new Map<number, string>([[1, 'Viper'], [2, 'Tesla']]);
  const quest = (id: number, conditionTrigger: ConditionTrigger, comparison: any = {}) =>
    ({id, internalName: '', conditionConfig: {conditionTrigger, comparisonConfig: {typeCount: {}, botIds: [], ...comparison}}});
  const bot = (id: number, internalName: string, realm: any, itemTypeId: number) =>
    ({id, internalName, realm, type: BotType.OUTPOST, botEnragementStateConfigs: [{botItems: [{baseItemTypeId: itemTypeId}]}]});

  const config = {
    startRegionConfigs: [
      {id: 1, internalName: 'South', minimalLevelId: 272, region: rect(0, 0, 1000, 100), spawnPositions: [{x: 500, y: 50}]},
      {id: 2, internalName: 'North', minimalLevelId: 277, region: rect(0, 300, 1000, 900), spawnPositions: null}
    ],
    resourceRegionConfigs: [{id: 5, internalName: 'Field', region: rect(0, 80, 1000, 100)}],
    boxRegionConfigs: [],
    botConfigs: [
      bot(10, 'Far Tesla', rect(900, 800, 920, 820), 2),
      bot(11, 'Near Tesla', rect(480, 60, 500, 80), 2),
      {id: 12, internalName: 'Camps', realm: rect(-5, -5, 5, 5), campRegion: rect(0, 400, 1000, 500), type: BotType.REGION, botEnragementStateConfigs: []}
    ],
    // Not in the order of the levels
    serverLevelQuestConfigs: [
      {id: 2, internalName: '', minimalLevelId: 277, questConfigs: [
          quest(200, ConditionTrigger.SYNC_ITEM_CREATED, {typeCount: {1: 3}}),
          quest(201, ConditionTrigger.SYNC_ITEM_KILLED, {count: 1, botIds: [12]}),
          quest(202, ConditionTrigger.BOX_PICKED, {count: 1}),
          quest(203, ConditionTrigger.SYNC_ITEM_KILLED, {count: 1, playersOnly: true})
        ]},
      {id: 1, internalName: '', minimalLevelId: 272, questConfigs: [
          quest(100, ConditionTrigger.SYNC_ITEM_CREATED, {typeCount: {1: 1}}),
          quest(101, ConditionTrigger.HARVEST, {count: 1}),
          quest(102, ConditionTrigger.SYNC_ITEM_KILLED, {typeCount: {2: 1}}),
          quest(103, ConditionTrigger.SYNC_ITEM_POSITION, {placeConfig: {position: {x: 300, y: 200}, radius: 10}})
        ]}
    ]
  } as unknown as ServerGameEngineConfig;

  const steps = collectQuestRoute(config, levelNumbers, names);
  const step = (id: number) => steps.find(s => s.quest.id === id)!;

  it('orders by level and numbers within the level', () => {
    expect(steps.map(s => s.quest.id)).toEqual([100, 101, 102, 103, 200, 201, 202, 203]);
    expect(steps.map(s => s.number)).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
    expect(step(200).title).toBe('Build 3 Viper');
  });

  it('builds at the spawn point and harvests at the nearest edge of the field', () => {
    expect(step(100).kind).toBe('base');
    expect(step(100).position).toEqual({x: 500, y: 50});
    expect(step(101).position).toEqual({x: 500, y: 80});
  });

  it('takes the nearest bot that has the unit, and the quest place where there is one', () => {
    expect(step(102).botIds).toEqual([11]);
    expect(step(103).kind).toBe('place');
    expect(step(103).position).toEqual({x: 300, y: 200});
  });

  it('enters the next start region where the last quest was, and a camp region at its near edge', () => {
    expect(step(200).position).toEqual({x: 300, y: 300});
    expect(step(201).position).toEqual({x: 300, y: 400});
    expect(step(100).where).toBe('Base');
    expect(step(200).where).toBe('Base (place assumed)');
  });

  it('has no position where nothing fits, and leaves those and the base out of the line', () => {
    expect(step(202).position).toBeNull();
    expect(step(203).where).toContain('other players');
    expect(routeStops(steps, null).map(s => s.quest.id)).toEqual([101, 102, 103, 201]);
    expect(routeStops(steps, 9).map(s => s.quest.id)).toEqual([201]);
  });

  it('does not put a quest into the empty middle of a ring', () => {
    // A U, open to the north: its middle is outside
    const corners = [[0, 0], [100, 0], [100, 100], [90, 100], [90, 10], [10, 10], [10, 100], [0, 100]].map(([x, y]) => ({x, y}));
    const ring = {
      startRegionConfigs: [{id: 1, minimalLevelId: 272, region: null, spawnPositions: [{x: 50, y: 20}]}],
      serverLevelQuestConfigs: [{id: 1, minimalLevelId: 272, questConfigs: [
          quest(1, ConditionTrigger.SYNC_ITEM_POSITION, {placeConfig: {polygon2D: {corners, lines: []}}})]}]
    } as unknown as ServerGameEngineConfig;
    expect(collectQuestRoute(ring, levelNumbers, names)[0].position).toEqual({x: 50, y: 10});
  });

  it('finds the nearest point of a circle', () => {
    expect(nearestPoint({polygon2D: null, position: {x: 0, y: 0}, radius: 10}, {x: 30, y: 0})).toEqual({x: 10, y: 0});
  });
});
