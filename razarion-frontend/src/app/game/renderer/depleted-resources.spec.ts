import {DepletedResources, DepletedResourceWorld} from './depleted-resources';

describe('DepletedResources', () => {
  let fields: { x: number, y: number }[];
  let visible: boolean;
  let ground: boolean;
  let views: { visibility: number, disposed: boolean }[];
  let depleted: DepletedResources;

  beforeEach(() => {
    fields = [{x: 108, y: 100}];
    visible = true;
    ground = true;
    views = [];
    const world: DepletedResourceWorld = {
      inView: () => visible,
      nearestResource: (x, y) => [...fields].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0] ?? null,
      createView: () => {
        if (!ground) {
          return null;
        }
        const view = {visibility: 1, disposed: false};
        views.push(view);
        return {setVisibility: v => view.visibility = v, dispose: () => view.disposed = true};
      }
    };
    depleted = new DepletedResources(world);
    depleted.add(100, 100, 1, 0);
  });

  it('stays beside the new field, fades and goes', () => {
    depleted.update(1000);
    expect(views).toEqual([{visibility: 1, disposed: false}]);
    depleted.update(DepletedResources.LIFETIME_MS - DepletedResources.FADE_MS / 2);
    expect(views[0].visibility).toBeCloseTo(0.5);
    depleted.update(DepletedResources.LIFETIME_MS);
    expect(views[0].disposed).toBeTrue();
    expect(depleted.count()).toBe(0);
  });

  it('gives way to a field that comes back on the spot', () => {
    depleted.update(1000);
    fields.push({x: 100.5, y: 100});
    depleted.update(2000);
    expect(views[0].disposed).toBeTrue();
    expect(depleted.count()).toBe(0);
  });

  it('shows nothing when a reconnect deletes the field and brings it back', () => {
    depleted.update(DepletedResources.DELAY_MS - 1);
    fields.push({x: 100, y: 100});
    depleted.update(1000);
    expect(views.length).toBe(0);
    expect(depleted.count()).toBe(0);
  });

  it('is remembered off the screen and drawn when the player looks there', () => {
    visible = false;
    depleted.update(1000);
    expect(views.length).toBe(0);
    visible = true;
    depleted.update(2000);
    expect(views.length).toBe(1);
    visible = false;
    depleted.update(3000);
    expect(views[0].disposed).toBeTrue();
    visible = true;
    depleted.update(4000);
    expect(views.length).toBe(2);
  });

  it('waits for the ground', () => {
    ground = false;
    depleted.update(1000);
    ground = true;
    depleted.update(2000);
    expect(views.length).toBe(1);
  });
});
