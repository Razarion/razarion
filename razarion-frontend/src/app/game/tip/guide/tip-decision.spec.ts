import {TipItemState} from '../../../gwtangular/GwtAngularFacade';
import {decide, DecisionInput} from './tip-decision';

/**
 * The decision as a pure function, for what the test bed cannot show: the unlock hint is plain DOM
 * on the HUD (UnlockTip), outside the faked world.
 */
describe('tip-decision', () => {
  const FACTORY = 4;
  const BADGER = 30;

  function item(id: number, itemTypeId: number, x = 0, y = 0): TipItemState {
    return {
      id, itemTypeId, own: true, x, y, idle: true, buildup: 1, factoryBuildQueue: [], constructingTypeId: 0,
      constructing: 0, cargo: []
    };
  }

  function input(limit: number, selected: number[] = []): DecisionInput {
    return {
      quest: {questId: 444, tip: 'FABRICATE', actorTypeId: FACTORY, targetTypeId: BADGER, group: false},
      items: [item(1, FACTORY)],
      selectedIds: new Set(selected),
      orders: new Map(),
      onScreen: () => true,
      viewCenter: {x: 0, y: 0},
      placer: {active: false, typeId: null},
      buttonBlock: () => null,
      factoriesFor: () => [FACTORY],
      resourcesOnScreen: [],
      nearestResource: () => null,
      region: null,
      regionDistance: () => null,
      containerTypesFor: () => [],
      containerRange: () => 0,
      unloadBlock: () => null,
      sellBlock: () => null,
      itemLimit: typeId => typeId === BADGER ? limit : 10,
      isHarvester: () => false,
      canAfford: () => true,
      markedTargetId: null
    };
  }

  it('444, the Badger not unlocked yet: the hint goes to the unlock button, not to a greyed one', () => {
    expect(decide(input(0)).guidance.kind).toBe('unlock');
    expect(decide(input(0, [1])).guidance.kind).toBe('unlock');
  });

  it('444, the Badger unlocked: the factory, then its Badger button', () => {
    expect(decide(input(1)).guidance).toEqual({kind: 'prompt', itemId: 1, resource: false, text: 'Click to select'});
    expect(decide(input(1, [1])).guidance).toEqual({kind: 'button', itemTypeId: BADGER});
  });

  it('the factory stands still for lack of Razarion: the harvester, not silence', () => {
    const HARVESTER = 2;
    const factory = {...item(1, FACTORY), idle: false, factoryBuildQueue: [BADGER], constructingTypeId: BADGER};
    const world: DecisionInput = {
      ...input(1), items: [factory, item(2, HARVESTER)], isHarvester: typeId => typeId === HARVESTER,
      nearestResource: () => ({x: 10, y: 0})
    };
    expect(decide(world).guidance.kind).toBe('quiet');
    expect(decide({...world, waitsForRazarion: id => id === 1}).guidance)
      .toEqual({kind: 'prompt', itemId: 2, resource: false, text: 'Click to select'});
  });
});
