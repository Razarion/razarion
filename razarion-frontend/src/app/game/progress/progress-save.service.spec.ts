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

  it('is not offered during quest 405, the first of level 11', () => {
    service.onLevel(10);
    service.onQuest(404);
    service.onLevel(11);
    jasmine.clock().tick(10000);
    service.onQuest(405);
    jasmine.clock().tick(120000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
  });

  it('does not take the level-up for the end of 405 while the panel still shows 404', () => {
    service.onLevel(10);
    service.onQuest(404);
    service.onLevel(11);
    jasmine.clock().tick(60000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
  });

  it('comes right after the splash of passing quest 405', () => {
    service.onLevel(10);
    service.onQuest(404);
    service.onLevel(11);
    service.onQuest(405);
    blocked = true;
    service.onQuest(null);
    service.onQuest(419);
    jasmine.clock().tick(4000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
    blocked = false;
    jasmine.clock().tick(600);
    expect(cockpit.showSaveProgressDialog).toBeTrue();
    expect(posted).toEqual(['AFTER_QUEST_405']);
  });

  it('comes right after 405 on a page that opened during it', () => {
    service.onLevel(11);
    service.onQuest(405);
    jasmine.clock().tick(60000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
    service.onQuest(419);
    jasmine.clock().tick(4000);
    expect(cockpit.showSaveProgressDialog).toBeTrue();
    expect(posted).toEqual(['AFTER_QUEST_405']);
  });

  it('comes a while after loading on level 11 past quest 405', () => {
    service.onLevel(11);
    service.onQuest(412);
    jasmine.clock().tick(40000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
    jasmine.clock().tick(6000);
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
    service.onLevel(11);
    service.onQuest(405);
    service.onQuest(419);
    jasmine.clock().tick(4000);
    cockpit.showSaveProgressDialog = false;
    service.onLevel(12);
    service.onQuest(417);
    jasmine.clock().tick(60000);
    expect(posted).toEqual(['AFTER_QUEST_405']);
  });
});
