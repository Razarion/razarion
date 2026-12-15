import {SelectionShortcutsService} from './selection-shortcuts.service';

/**
 * The "All" button beside the attack chip (2026-09-30): quest 379 asks for a group, and on a phone
 * the box that selects one was found but not worked. One tap has to put every attack unit in the
 * hand, also those the camera does not show yet.
 */
const HYDRA = 12;

describe('SelectionShortcutsService selectAll', () => {
  let rendered: number[];
  let selected: number[][];
  let byId: number[][];
  let aliveIds: () => ReadonlySet<number> | null;
  let centers: { x: number, y: number }[];
  let reported: string[];
  let service: SelectionShortcutsService;
  let view: { x: number, y: number } | null;
  const vipers = [{id: 1, itemTypeId: 7, x: 10, y: 20}, {id: 2, itemTypeId: 7, x: 30, y: 40}, {id: 3, itemTypeId: 7, x: 50, y: 60}];

  beforeEach(() => {
    jasmine.clock().install();
    rendered = [];
    view = null;
    selected = [];
    byId = [];
    aliveIds = () => null;
    centers = [];
    reported = [];
    const renderer = {
      getBabylonBaseItemsByDiplomacy: () => rendered.map(id => ({getId: () => id})),
      getCurrentViewField: () => ({
        contains: (p: { getX: () => number, getY: () => number }) =>
          view !== null && Math.abs(p.getX() - view.x) <= 20 && Math.abs(p.getY() - view.y) <= 35,
        getScreenCenter: () => null
      }),
      setViewFieldCenter: (x: number, y: number) => centers.push({x, y})
    };
    const selection = {
      selectOwnItems: (items: { getId: () => number }[], _byGame?: boolean,
                       unrendered?: { units: { id: number }[], alive: () => ReadonlySet<number> | null }) => {
        selected.push(items.map(item => item.getId()));
        byId.push((unrendered?.units ?? []).map(unit => unit.id));
        if (unrendered) aliveIds = unrendered.alive;
      }
    };
    const facade = {
      baseItemUiService: {getMyOwnSyncItemTickInfos: () => vipers},
      itemTypeService: {
        getBaseItemTypeAngular: (id: number) => ({getId: () => id}),
        getAllBaseItemTypes: () => [7, HYDRA].map(id => ({
          getId: () => id, getBuilderType: () => null, getFactoryType: () => null, getHarvesterType: () => null,
          getWeaponType: () => ({}), getPhysicalAreaConfig: () => ({fulfilledMovable: () => true, getTerrainType: () => id === HYDRA ? 'WATER' : 'LAND'})
        }))
      }
    };
    const tracker = {report: (kind: string, detail?: string) => reported.push(kind + '|' + detail)};
    service = new SelectionShortcutsService(renderer as any, selection as any, {gwtAngularFacade: facade} as any, tracker as any);
  });

  afterEach(() => jasmine.clock().uninstall());

  it('selects every attack unit at once when all are on screen, without moving the camera', () => {
    rendered = [1, 2, 3];
    view = {x: 30, y: 40};
    service.selectAll('attack');
    expect(selected).toEqual([[1, 2, 3]]);
    expect(centers).toEqual([]);
    expect(reported).toEqual(['SELECT_ALL|category=attack']);
  });

  it('selects the ones off screen by id at once and takes the camera to the one in their middle', () => {
    rendered = [1];
    service.selectAll('attack');
    expect(selected).toEqual([[1]]);
    expect(byId).toEqual([[2, 3]]);
    expect(centers).toEqual([{x: 30, y: 40}]);
  });

  // Quest 379: the Viper of 364 stays at the Extractor of 365, ~70 m from the two new ones, and
  // the old selection took only what the camera showed - two of three (2026-11-27).
  it('selects all three when none of them is on screen', () => {
    rendered = [];
    service.selectAll('attack');
    expect(selected).toEqual([[]]);
    expect(byId).toEqual([[1, 2, 3]]);
  });

  // Hawk-36 (phone, 2026-12-13): Vipers on land and Hydras on a lake 900 m away. The camera went to
  // the middle of all of them, empty ground between the two groups.
  it('takes the camera to the biggest group, not to the empty middle between groups', () => {
    vipers.push({id: 4, itemTypeId: 7, x: 900, y: 940}, {id: 5, itemTypeId: 7, x: 910, y: 950});
    try {
      rendered = [];
      service.selectAll('attack');
      expect(centers).toEqual([{x: 30, y: 40}]);
      expect(byId).toEqual([[1, 2, 3, 4, 5]]);
    } finally {
      vipers.splice(3, 2);
    }
  });

  it('hands the selection the living own units, so a dead one can be dropped', () => {
    rendered = [1];
    service.selectAll('attack');
    expect([...aliveIds()!]).toEqual([1, 2, 3]);
  });

  // Two groups 90 m apart: their middle is within 60 m of every unit and still empty ground.
  it('puts the camera on a unit when the groups stand less than 120 m apart', () => {
    const own = vipers.splice(0, 3);
    vipers.push({id: 1, itemTypeId: 7, x: 0, y: 0}, {id: 2, itemTypeId: 7, x: 4, y: 0},
      {id: 3, itemTypeId: 7, x: 90, y: 0}, {id: 4, itemTypeId: 7, x: 94, y: 0}, {id: 5, itemTypeId: 7, x: 98, y: 0});
    try {
      service.selectAll('attack');
      expect(centers).toEqual([{x: 94, y: 0}]);
    } finally {
      vipers.splice(0, 5, ...own);
    }
  });

  it('leaves the camera where it is while one of the units is in the picture', () => {
    rendered = [1];
    view = {x: 10, y: 20};
    service.selectAll('attack');
    expect(centers).toEqual([]);
    expect(byId).toEqual([[2, 3]]);
  });

  describe('with Hydras on a lake', () => {
    beforeEach(() => {
      jasmine.clock().mockDate(new Date(2026, 11, 15));
      vipers.push({id: 4, itemTypeId: HYDRA, x: 900, y: 940}, {id: 5, itemTypeId: HYDRA, x: 910, y: 950});
    });

    afterEach(() => vipers.splice(3, 2));

    it('takes the kind of the biggest group when none is in the picture', () => {
      service.selectAll('attack');
      expect(byId).toEqual([[1, 2, 3]]);
      expect(centers).toEqual([{x: 30, y: 40}]);
    });

    it('takes the kind in the picture', () => {
      view = {x: 905, y: 945};
      service.selectAll('attack');
      expect(byId).toEqual([[4, 5]]);
      expect(centers).toEqual([]);
      expect(reported).toEqual(['SELECT_ALL|category=attack terrain=water']);
    });

    it('switches on a second press, not on a double tap and not later on', () => {
      service.selectAll('attack');
      jasmine.clock().tick(200);
      service.selectAll('attack');
      jasmine.clock().tick(1000);
      service.selectAll('attack');
      jasmine.clock().tick(5000);
      service.selectAll('attack');
      expect(byId).toEqual([[1, 2, 3], [1, 2, 3], [4, 5], [1, 2, 3]]);
    });
  });
});
