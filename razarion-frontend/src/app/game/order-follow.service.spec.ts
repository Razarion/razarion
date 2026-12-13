import {NgZone} from '@angular/core';
import {groupCenter, OrderFollowService} from './order-follow.service';
import {OrderNote} from './action.service';
import {TipItemState} from '../gwtangular/GwtAngularFacade';

const HARVESTER = 6;
const VIPER = 7;
const FACTORY = 8;

describe('OrderFollowService auto harvest', () => {
  let now: number;
  let items: TipItemState[];
  let tipActive: boolean;
  let tipKind: string;
  let inView: (x: number, y: number) => boolean;
  let follows: { target: () => { x: number, y: number } | null, onTakeOver: () => void, stop: jasmine.Spy }[];
  let reports: string[];
  let orderListener: (order: OrderNote) => void;
  let selected: number[];
  let flights: { x: number, y: number }[];

  function item(id: number, itemTypeId: number, x: number, y: number, extra: Partial<TipItemState> = {}): TipItemState {
    return {
      id, itemTypeId, own: true, x, y, idle: true, buildup: 1, factoryBuildQueue: [], constructingTypeId: 0,
      constructing: 0, cargo: [], ...extra
    };
  }

  /** In steps, so performance.now() moves along with the timers. */
  function advance(millis: number): void {
    for (let done = 0; done < millis; done += 100) {
      now += 100;
      jasmine.clock().tick(100);
    }
  }

  beforeEach(() => {
    jasmine.clock().install();
    now = 1000;
    spyOn(performance, 'now').and.callFake(() => now);
    items = [];
    tipActive = true;
    tipKind = 'HARVEST';
    inView = () => true;
    follows = [];
    reports = [];
    selected = [];
    flights = [];
    const actionService = {addOrderListener: (listener: (order: OrderNote) => void) => orderListener = listener};
    const renderService = {
      setArrowJumpFraming: () => undefined,
      getCurrentViewField: () => ({contains: (p: any) => inView(p.getX(), p.getY())}),
      followViewFieldCenter: (target: () => { x: number, y: number } | null, onTakeOver: () => void) => {
        const stop = jasmine.createSpy('stop');
        follows.push({target, onTakeOver, stop});
        return stop;
      },
      flyViewFieldCenter: (x: number, y: number) => {
        flights.push({x, y});
        return Promise.resolve();
      }
    };
    const selectionService = {getSelectedOwnItemIds: () => selected};
    const gwtAngularService = {
      gwtAngularFacade: {
        baseItemUiService: {getTipItemStates: () => items},
        itemTypeService: {
          getBaseItemTypeAngular: (id: number) => ({getHarvesterType: () => id === HARVESTER ? {} : null})
        }
      }
    };
    const tipService = {isActive: () => tipActive, tipKind: () => tipActive ? tipKind : null};
    const tracker = {report: (kind: string, detail: string) => reports.push(kind + ' ' + detail)};
    const zone = {runOutsideAngular: (fn: () => any) => fn()} as unknown as NgZone;
    new OrderFollowService(actionService as any, renderService as any, gwtAngularService as any, tipService as any,
      selectionService as any, tracker as any, zone);
    // First look: whatever stands there already is not new
    advance(500);
  });

  afterEach(() => jasmine.clock().uninstall());

  it('follows a new harvester that drives off on its own until it has harvested a moment', () => {
    items.push(item(10, HARVESTER, 100, 100, {idle: false}));
    advance(500);
    // Still on screen: no camera yet
    advance(200);
    expect(follows.length).toBe(0);

    inView = (x) => x < 110;
    items[0] = item(10, HARVESTER, 120, 100, {idle: false});
    advance(200);
    expect(follows.length).toBe(1);
    expect(reports).toContain('ORDER_FOLLOW kind=autoHarvest');
    expect(follows[0].target()).toEqual({x: 120, y: 100});

    items[0] = item(10, HARVESTER, 130, 100, {idle: false, harvesting: true, harvestX: 134, harvestY: 100});
    advance(200);
    expect(follows[0].target()).toEqual({x: 132, y: 100});
    expect(follows[0].stop).not.toHaveBeenCalled();

    advance(2200);
    expect(follows[0].stop).toHaveBeenCalled();
  });

  it('leaves the camera alone when harvester and crystal stay in the picture', () => {
    items.push(item(10, HARVESTER, 100, 100, {idle: false}));
    advance(500);
    items[0] = item(10, HARVESTER, 105, 100, {idle: false, harvesting: true, harvestX: 108, harvestY: 100});
    advance(3000);
    expect(follows.length).toBe(0);
  });

  it('ignores a new harvester that stays idle', () => {
    inView = () => false;
    items.push(item(10, HARVESTER, 100, 100));
    advance(4000);
    items[0] = item(10, HARVESTER, 100, 100, {idle: false});
    advance(1000);
    expect(follows.length).toBe(0);
  });

  it('ignores harvesters that were there before and units that are no harvesters', () => {
    inView = () => false;
    items.push(item(11, VIPER, 100, 100, {idle: false}));
    advance(1000);
    expect(follows.length).toBe(0);
  });

  it('does nothing without a tip', () => {
    tipActive = false;
    inView = () => false;
    // Past the step from one quest to the next
    advance(5500);
    items.push(item(10, HARVESTER, 100, 100, {idle: false}));
    advance(1000);
    expect(follows.length).toBe(0);
  });

  it('leaves a harvester the player gave an order to the order follow', () => {
    inView = () => false;
    items.push(item(10, HARVESTER, 100, 100, {idle: false}));
    tipActive = false;
    orderListener({kind: 'move', unitIds: [10], targetId: null, targetTypeId: null, target: {x: 200, y: 200}});
    tipActive = true;
    advance(1000);
    expect(reports).not.toContain('ORDER_FOLLOW kind=autoHarvest');
  });

  it('ends when the player moves the camera', () => {
    inView = () => false;
    items.push(item(10, HARVESTER, 100, 100, {idle: false}));
    advance(700);
    expect(follows.length).toBe(1);
    follows[0].onTakeOver();
    expect(reports).toContain('ORDER_FOLLOW_TAKEOVER kind=autoHarvest after=0-2');
  });

  /** The factory at 0/0, selected; the harvester it made drives off to the right and harvests. */
  function harvestAwayFromFactory(): void {
    items.push(item(1, FACTORY, 0, 0));
    selected = [1];
    advance(500);
    inView = (x) => x < 110;
    items.push(item(10, HARVESTER, 100, 100, {idle: false}));
    advance(500);
    items[1] = item(10, HARVESTER, 120, 100, {idle: false});
    advance(200);
    expect(follows.length).toBe(1);
    // The camera is at the harvester now: the factory is out of the picture
    inView = (x) => x > 50;
    items[1] = item(10, HARVESTER, 130, 100, {idle: false, harvesting: true, harvestX: 134, harvestY: 100});
    advance(200);
  }

  it('follows a harvester that comes out between two quests', () => {
    // 359 passes as the harvester leaves the factory; 363 has no tip yet
    tipActive = false;
    inView = () => false;
    items.push(item(10, HARVESTER, 100, 100));
    advance(1000);
    tipActive = true;
    items[0] = item(10, HARVESTER, 100, 100, {idle: false});
    advance(1000);
    expect(follows.length).toBe(1);
  });

  it('goes back to the factory between two quests', () => {
    harvestAwayFromFactory();
    // 363 passes as the harvesting starts; 364 has no tip yet
    tipActive = false;
    advance(2200);
    expect(flights).toEqual([{x: 0, y: 0}]);
  });

  it('goes back to the selected factory once the harvester has harvested a moment', () => {
    harvestAwayFromFactory();
    expect(flights.length).toBe(0);
    advance(2200);
    expect(follows[0].stop).toHaveBeenCalled();
    expect(flights).toEqual([{x: 0, y: 0}]);
    expect(reports).toContain('ORDER_FOLLOW_RETURN kind=autoHarvest');
  });

  it('stays where the player moved the camera', () => {
    harvestAwayFromFactory();
    follows[0].onTakeOver();
    advance(2200);
    expect(flights.length).toBe(0);
  });

  it('stays when nothing but the harvester is selected', () => {
    harvestAwayFromFactory();
    selected = [10];
    advance(2200);
    expect(flights.length).toBe(0);
  });

  it('stays when the selection is in the picture', () => {
    harvestAwayFromFactory();
    inView = () => true;
    advance(2200);
    expect(flights.length).toBe(0);
  });

  it('stays when a new order ends the follow', () => {
    harvestAwayFromFactory();
    orderListener({kind: 'move', unitIds: [10], targetId: null, targetTypeId: null, target: {x: 130, y: 100}});
    advance(2200);
    expect(flights.length).toBe(0);
  });

  it('leaves the camera to a build tip', () => {
    // 489 passes as the harvester leaves the factory, 396 asks for radar and power plant at once
    tipKind = 'BUILD';
    inView = () => false;
    items.push(item(10, HARVESTER, 100, 100, {idle: false}));
    advance(1000);
    expect(follows.length).toBe(0);
    expect(reports).not.toContain('ORDER_FOLLOW kind=autoHarvest');
  });

  it('ends a follow from between two quests once a build tip is up, and goes back to the selection', () => {
    harvestAwayFromFactory();
    tipKind = 'BUILD';
    advance(200);
    expect(follows[0].stop).toHaveBeenCalled();
    expect(flights).toEqual([{x: 0, y: 0}]);
  });
});

describe('OrderFollowService spread out units', () => {
  let now: number;
  let items: TipItemState[];
  let follows: { target: () => { x: number, y: number } | null, onTakeOver: () => void, stop: jasmine.Spy }[];
  let orderListener: (order: OrderNote) => void;

  function unit(id: number, x: number, y: number): TipItemState {
    return {
      id, itemTypeId: VIPER, own: true, x, y, idle: false, buildup: 1, factoryBuildQueue: [], constructingTypeId: 0,
      constructing: 0, cargo: []
    };
  }

  function advance(millis: number): void {
    for (let done = 0; done < millis; done += 100) {
      now += 100;
      jasmine.clock().tick(100);
    }
  }

  beforeEach(() => {
    jasmine.clock().install();
    now = 1000;
    spyOn(performance, 'now').and.callFake(() => now);
    items = [];
    follows = [];
    const renderService = {
      setArrowJumpFraming: () => undefined,
      getCurrentViewField: () => ({contains: () => false}),
      followViewFieldCenter: (target: () => { x: number, y: number } | null, onTakeOver: () => void) => {
        const stop = jasmine.createSpy('stop');
        follows.push({target, onTakeOver, stop});
        return stop;
      },
      flyViewFieldCenter: () => Promise.resolve()
    };
    const gwtAngularService = {
      gwtAngularFacade: {
        baseItemUiService: {getTipItemStates: () => items},
        itemTypeService: {getBaseItemTypeAngular: () => ({getHarvesterType: () => null})}
      }
    };
    new OrderFollowService({addOrderListener: (listener: (order: OrderNote) => void) => orderListener = listener} as any,
      renderService as any, gwtAngularService as any, {isActive: () => true, tipKind: () => 'ATTACK'} as any,
      {getSelectedOwnItemIds: () => []} as any, {report: () => undefined} as any,
      {runOutsideAngular: (fn: () => any) => fn()} as unknown as NgZone);
  });

  afterEach(() => jasmine.clock().uninstall());

  it('follows one group, not the empty ground between two (phone, 2026-12-11)', () => {
    // Three at the lake, three on the far coast, all sent east
    items.push(unit(1, 0, 0), unit(2, 4, 0), unit(3, 0, 4), unit(4, 200, 0), unit(5, 204, 0), unit(6, 200, 4));
    orderListener({kind: 'move', unitIds: [1, 2, 3, 4, 5, 6], targetId: null, targetTypeId: null, target: {x: 400, y: 0}});
    expect(follows.length).toBe(1);
    // The group nearer the target, of two the same size
    expect(follows[0].target()!.x).toBeCloseTo(201.33, 1);

    // The other group gets closer, the camera stays with the first
    items = [unit(1, 150, 0), unit(2, 154, 0), unit(3, 150, 4), unit(4, 230, 0), unit(5, 234, 0), unit(6, 230, 4)];
    advance(200);
    expect(follows[0].target()!.x).toBeCloseTo(231.33, 1);
  });

  it('goes to the next group when the anchor is gone', () => {
    items.push(unit(1, 0, 0), unit(2, 4, 0), unit(4, 200, 0), unit(5, 204, 0));
    orderListener({kind: 'move', unitIds: [1, 2, 4, 5], targetId: null, targetTypeId: null, target: {x: 400, y: 0}});
    expect(follows[0].target()!.x).toBeCloseTo(202, 1);
    items = [unit(1, 10, 0), unit(2, 14, 0), unit(4, 214, 0)];
    advance(200);
    // 5, the nearest to the target, was the anchor; of 4 alone and 1+2 together, 1+2 are the bigger group
    expect(follows[0].target()!.x).toBeCloseTo(12, 1);
  });
});

describe('groupCenter', () => {
  it('is the plain centre of units that stand together', () => {
    expect(groupCenter([{id: 1, x: 0, y: 0}, {id: 2, x: 10, y: 0}], null, null))
      .toEqual({center: {x: 5, y: 0}, anchorId: null});
  });

  it('is null without units', () => {
    expect(groupCenter([], null, null)).toBeNull();
  });

  it('takes the biggest group of units far apart', () => {
    const result = groupCenter([{id: 1, x: 0, y: 0}, {id: 2, x: 300, y: 0}, {id: 3, x: 304, y: 0}], null, {x: 0, y: 0});
    expect(result!.center).toEqual({x: 302, y: 0});
  });

  it('keeps to the anchor it is given', () => {
    const result = groupCenter([{id: 1, x: 0, y: 0}, {id: 2, x: 300, y: 0}, {id: 3, x: 304, y: 0}], 1, null);
    expect(result).toEqual({center: {x: 0, y: 0}, anchorId: 1});
  });
});
