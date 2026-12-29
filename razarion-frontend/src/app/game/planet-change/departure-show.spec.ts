import {DepartureShow} from './departure-show';
import {BabylonRenderServiceAccessImpl} from '../renderer/babylon-render-service-access-impl.service';

describe('Departure show', () => {
  /** ServerGameEngineControl.DEPARTURE_MILLIS: after it the units are gone from the planet. */
  const SERVER_KEEPS_BASE_MS = 10000;

  beforeEach(() => jasmine.clock().install());
  afterEach(() => jasmine.clock().uninstall());

  it('is over before the server removes the base', () => {
    expect(DepartureShow.maxMs()).toBeLessThan(SERVER_KEEPS_BASE_MS - 1000);
  });

  it('lifts from the ground to the top', () => {
    expect(DepartureShow.height(-100)).toBe(0);
    expect(DepartureShow.height(300)).toBeLessThan(0.1);
    expect(DepartureShow.height(99999)).toBe(1);
  });

  it('finds the middle in game coordinates', () => {
    expect(DepartureShow.middleOf([{x: 0, z: 10}, {x: 10, z: 30}])).toEqual({x: 5, y: 20});
  });

  it('takes units side by side in one beam, others in their own', () => {
    const at = (x: number, z: number) => ({x, z});
    const units = [at(0, 0), at(30, 0), at(3, 3), at(31, 2)];
    expect(DepartureShow.groups(units, unit => unit)).toEqual([[at(0, 0), at(3, 3)], [at(30, 0), at(31, 2)]]);
  });

  it('ends even if nothing of the picture works', () => {
    spyOn(console, 'error');
    const broken = {
      setupCenterTerrainPosition: () => {
        throw new Error('no terrain');
      },
      getCameraTerrainDistance: () => 30,
      setCameraTerrainDistanceAt: () => undefined
    } as unknown as BabylonRenderServiceAccessImpl;
    const done = jasmine.createSpy('done');
    new DepartureShow(broken).play(done);
    jasmine.clock().tick(DepartureShow.maxMs());
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('does not end a second time once skipped', () => {
    const done = jasmine.createSpy('done');
    const show = new DepartureShow({} as BabylonRenderServiceAccessImpl);
    show.play(done);
    show.stop();
    jasmine.clock().tick(DepartureShow.maxMs());
    expect(done).not.toHaveBeenCalled();
  });
});
