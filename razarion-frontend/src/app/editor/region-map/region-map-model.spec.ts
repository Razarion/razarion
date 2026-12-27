import {BotType, ServerGameEngineConfig} from '../../generated/razarion-share';
import {
  collectRegionFeatures,
  featureBounds,
  featureContains,
  insertCornerOnNearestEdge,
  isInsidePolygon,
  nearestCorner,
  selfIntersections,
  RegionFeature,
  startRegionForLevel
} from './region-map-model';

describe('region-map-model', () => {
  const rect = (x1: number, y1: number, x2: number, y2: number) =>
    ({polygon2D: {corners: [{x: x1, y: y1}, {x: x2, y: y1}, {x: x2, y: y2}, {x: x1, y: y2}], lines: []}, position: null, radius: null});

  // y 800-2100 with a square lake (400-800 / 1200-1600) cut out through a zero-width cut at y 1400 from the
  // west edge, as start region 134 round the Phase 2 lake.
  const WITH_HOLE = [
    {x: 0, y: 800}, {x: 1260, y: 800}, {x: 1260, y: 2100}, {x: 0, y: 2100}, {x: 0, y: 1400}, {x: 400, y: 1400},
    {x: 400, y: 1600}, {x: 800, y: 1600}, {x: 800, y: 1200}, {x: 400, y: 1200}, {x: 400, y: 1400}, {x: 0, y: 1400}
  ];

  const levelNumbers = new Map<number, number>([[272, 1], [277, 9], [283, 14], [286, 17]]);

  const config = {
    planetConfigId: 117,
    startRegionConfigs: [
      {id: 121, internalName: 'Phase 1', minimalLevelId: 272, region: rect(0, 0, 1260, 200)},
      {id: 122, internalName: 'Phase 2 region 1', minimalLevelId: 277, region: rect(0, 300, 1260, 1150)},
      {id: 134, internalName: 'Phase 2 region 2', minimalLevelId: 283, region: {polygon2D: {corners: WITH_HOLE, lines: []}, position: null, radius: null}},
      {id: 135, internalName: 'Phase 2 region 3', minimalLevelId: 286, region: rect(1260, 0, 2200, 2100)},
      {id: 999, internalName: 'No region', minimalLevelId: 272, region: null},
    ],
    resourceRegionConfigs: [{id: 1, internalName: 'res', count: 8, resourceItemTypeId: 2, region: rect(10, 10, 20, 20)}],
    boxRegionConfigs: [{id: 2, internalName: 'box', count: 3, boxItemTypeId: 4, region: {polygon2D: null, position: {x: 500, y: 500}, radius: 30}}],
    botConfigs: [
      {id: 3, internalName: 'outpost', type: BotType.OUTPOST, npc: false, realm: rect(100, 100, 200, 200), campRegion: null},
      {id: 4, internalName: 'camps', type: BotType.REGION, npc: false, realm: rect(-20, -20, 20, 20), campRegion: rect(300, 400, 900, 500), campCount: 5},
    ],
    serverLevelQuestConfigs: [{
      id: 5, internalName: 'L9', minimalLevelId: 277, questConfigs: [
        {id: 395, internalName: 'Land', conditionConfig: {conditionTrigger: 'SYNC_ITEM_POSITION', comparisonConfig: {placeConfig: null, startRegionId: 122}}},
        {id: 396, internalName: 'Kill', conditionConfig: {conditionTrigger: 'SYNC_ITEM_KILLED', comparisonConfig: {placeConfig: null, startRegionId: null}}},
      ]
    }],
  } as unknown as ServerGameEngineConfig;

  const features = collectRegionFeatures(config, levelNumbers);
  const byName = (name: string) => features.find(f => f.name === name)!;

  it('collects every region with a place and skips those without', () => {
    expect(features.filter(f => f.layer === 'start').map(f => f.id)).toEqual([121, 122, 134, 135]);
    expect(features.filter(f => f.layer === 'resource').length).toBe(1);
    expect(features.filter(f => f.layer === 'box').length).toBe(1);
    expect(features.filter(f => f.layer === 'quest').map(f => f.id)).toEqual([395]);
  });

  it('takes the camp region of a region bot, not its relative realm', () => {
    expect(byName('camps').polygons[0]).toEqual([{x: 300, y: 400}, {x: 900, y: 400}, {x: 900, y: 500}, {x: 300, y: 500}]);
    expect(byName('outpost').polygons[0][0]).toEqual({x: 100, y: 100});
  });

  it('gives a quest that checks a start region that start region as its place', () => {
    expect(byName('Land').polygons).toEqual(byName('Phase 2 region 1').polygons);
  });

  it('maps the minimal level id of a start region to its level number', () => {
    expect(byName('Phase 2 region 2').minimalLevel).toBe(14);
    expect(byName('Phase 2 region 2').info).toContain('L14');
  });

  it('leaves the lake of a region with a cut-in hole outside', () => {
    expect(isInsidePolygon(WITH_HOLE, {x: 600, y: 1400})).toBeFalse();
    expect(isInsidePolygon(WITH_HOLE, {x: 600, y: 900})).toBeTrue();
    expect(isInsidePolygon(WITH_HOLE, {x: 200, y: 1300})).toBeTrue();
    expect(isInsidePolygon(WITH_HOLE, {x: 600, y: 700})).toBeFalse();
  });

  it('finds points in circles', () => {
    expect(featureContains(byName('box'), {x: 520, y: 510})).toBeTrue();
    expect(featureContains(byName('box'), {x: 540, y: 530})).toBeFalse();
  });

  it('chooses the start region of the highest minimal level not above the player level', () => {
    const name = (f: RegionFeature | null) => f?.name;
    expect(name(startRegionForLevel(features, 1))).toBe('Phase 1');
    expect(name(startRegionForLevel(features, 8))).toBe('Phase 1');
    expect(name(startRegionForLevel(features, 9))).toBe('Phase 2 region 1');
    expect(name(startRegionForLevel(features, 13))).toBe('Phase 2 region 1');
    expect(name(startRegionForLevel(features, 14))).toBe('Phase 2 region 2');
    expect(name(startRegionForLevel(features, 21))).toBe('Phase 2 region 3');
  });

  it('bounds all features including circles', () => {
    expect(featureBounds(features)).toEqual({x1: 0, y1: 0, x2: 2200, y2: 2100});
    expect(featureBounds([])).toBeNull();
  });

  it('makes only the polygons of start, resource and box regions editable', () => {
    expect(byName('Phase 2 region 2').editable).toBeTrue();
    expect(byName('res').editable).toBeTrue();
    expect(byName('box').editable).toBeFalse(); // a circle
    expect(byName('outpost').editable).toBeFalse();
    expect(byName('Land').editable).toBeFalse();
  });

  it('keeps the config place object, so an edit can be written back', () => {
    expect(byName('Phase 2 region 1').place).toBe(config.startRegionConfigs[1].region!);
  });

  it('finds the nearest corner within the distance only', () => {
    const square = [{x: 0, y: 0}, {x: 100, y: 0}, {x: 100, y: 100}, {x: 0, y: 100}];
    expect(nearestCorner(square, {x: 95, y: 97}, 10)).toBe(2);
    expect(nearestCorner(square, {x: 50, y: 50}, 10)).toBeNull();
  });

  it('inserts a corner into the nearest edge', () => {
    const square = [{x: 0, y: 0}, {x: 100, y: 0}, {x: 100, y: 100}, {x: 0, y: 100}];
    expect(insertCornerOnNearestEdge(square, {x: 103, y: 40}, 10)).toBe(2);
    expect(square[2]).toEqual({x: 103, y: 40});
    expect(square.length).toBe(5);
    expect(insertCornerOnNearestEdge(square, {x: 50, y: 50}, 10)).toBeNull();
  });

  it('counts crossing edges but not the cut into a hole', () => {
    expect(selfIntersections(WITH_HOLE)).toBe(0);
    const bowTie = [{x: 0, y: 0}, {x: 100, y: 100}, {x: 100, y: 0}, {x: 0, y: 100}];
    expect(selfIntersections(bowTie)).toBe(1);
  });
});
