import {ReloadBrake} from './reload-brake';

describe('ReloadBrake', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => sessionStorage.clear());

  it('lets the first reload through at once', () => {
    expect(ReloadBrake.mayReload(1000000)).toBeTrue();
  });

  it('holds the next one back for a while', () => {
    ReloadBrake.onReload(1000000);
    expect(ReloadBrake.mayReload(1003000)).toBeFalse();
    expect(ReloadBrake.mayReload(1000000 + ReloadBrake.MIN_GAP_MS)).toBeTrue();
  });

  it('reloads when there is no storage', () => {
    const broken = {getItem: () => { throw new Error('denied'); }} as unknown as Storage;
    expect(ReloadBrake.mayReload(1000000, broken)).toBeTrue();
  });
});
