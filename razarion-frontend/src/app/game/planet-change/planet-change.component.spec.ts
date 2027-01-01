import {NgZone} from '@angular/core';
import {PlanetChangeComponent} from './planet-change.component';
import {BabylonRenderServiceAccessImpl} from '../renderer/babylon-render-service-access-impl.service';
import {TipService} from '../tip/tip.service';
import {getPlanetPath} from '../../auth/planet-path';

describe('Planet change', () => {
  const PATH_KEY = 'razarion.planetPath';
  let component: PlanetChangeComponent;
  let pathAtReload: string | undefined;

  function clean() {
    [PATH_KEY, PlanetChangeComponent.ARRIVAL_KEY, PlanetChangeComponent.FLASH_KEY]
      .forEach(key => localStorage.removeItem(key));
  }

  function create(): PlanetChangeComponent {
    const renderService = jasmine.createSpyObj<BabylonRenderServiceAccessImpl>('renderService',
      ['addBaseItemCreatedListener', 'removeBaseItemCreatedListener']);
    const tipService = jasmine.createSpyObj<TipService>('tipService', ['deactivate']);
    return new PlanetChangeComponent(new NgZone({}), renderService, tipService);
  }

  beforeEach(() => {
    clean();
    jasmine.clock().install();
    pathAtReload = undefined;
    component = create();
    spyOn(component, 'reloadPage').and.callFake(() => pathAtReload = getPlanetPath());
  });

  afterEach(() => {
    component.skipShow();
    jasmine.clock().uninstall();
    clean();
  });

  function fly(planetPath: string | null) {
    component.onPlanetChange(planetPath);
    component.skipShow();
    component.takeOff();
  }

  it('reloads straight to the server of the new planet', () => {
    fly('/planet2');
    jasmine.clock().tick(5000);
    expect(component.reloadPage).toHaveBeenCalledTimes(1);
    expect(pathAtReload).toBe('/planet2');
  });

  it('keeps the old path until the page reloads', () => {
    fly('/planet2');
    expect(getPlanetPath()).toBe('');
    expect(component.reloadPage).not.toHaveBeenCalled();
  });

  it('flies back to the root server', () => {
    localStorage.setItem(PATH_KEY, '/planet2');
    fly('');
    jasmine.clock().tick(5000);
    expect(pathAtReload).toBe('');
    expect(localStorage.getItem(PATH_KEY)).toBeNull();
  });

  it('leaves the path alone when the server did not name one', () => {
    fly(null);
    jasmine.clock().tick(5000);
    expect(component.reloadPage).toHaveBeenCalledTimes(1);
    expect(pathAtReload).toBe('');
  });

  it('tells the arrival on the page after the direct reload', () => {
    fly('/planet2');
    jasmine.clock().tick(5000);
    create();
    expect(localStorage.getItem(PlanetChangeComponent.ARRIVAL_KEY)).toBeNull();
  });
});
