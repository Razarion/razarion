import {of} from 'rxjs';
import {ProgressSaveService} from './progress-save.service';

describe('ProgressSaveService offer', () => {
  let service: ProgressSaveService;
  let cockpit: { showSaveProgressDialog: boolean };
  let posted: string[];
  let blocked: boolean;

  beforeEach(async () => {
    localStorage.removeItem('raz.progressSaveOffered');
    jasmine.clock().install();
    cockpit = {showSaveProgressDialog: false};
    posted = [];
    blocked = false;
    const http: any = {
      get: () => of({saved: false}),
      post: (_url: string, _body: any, options: any) => {
        posted.push(options.params.where);
        return of(null);
      }
    };
    const userService: any = {isLoggedIn: () => false};
    service = new ProgressSaveService(http, cockpit as any, userService, {add: () => undefined} as any);
    service.setBlocked(() => blocked);
    await service.loadState();
  });

  afterEach(() => {
    jasmine.clock().uninstall();
    localStorage.removeItem('raz.progressSaveOffered');
  });

  it('is not offered on level 10', () => {
    service.onLevel(9);
    service.onLevel(10);
    jasmine.clock().tick(60000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
  });

  it('comes right after the splash of reaching level 11', () => {
    service.onLevel(10);
    blocked = true;
    service.onLevel(11);
    jasmine.clock().tick(4000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
    blocked = false;
    jasmine.clock().tick(600);
    expect(cockpit.showSaveProgressDialog).toBeTrue();
    expect(posted).toEqual(['LEVEL_11']);
  });

  it('comes a while after loading on a later level', () => {
    service.onLevel(13);
    jasmine.clock().tick(40000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
    jasmine.clock().tick(6000);
    expect(cockpit.showSaveProgressDialog).toBeTrue();
    expect(posted).toEqual(['LEVEL_13']);
  });

  it('comes once per browser', () => {
    service.onLevel(10);
    service.onLevel(11);
    jasmine.clock().tick(4000);
    cockpit.showSaveProgressDialog = false;
    service.onLevel(12);
    jasmine.clock().tick(60000);
    expect(posted).toEqual(['LEVEL_11']);
  });
});
