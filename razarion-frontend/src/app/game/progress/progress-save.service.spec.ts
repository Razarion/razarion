import {of} from 'rxjs';
import {ProgressSaveService} from './progress-save.service';

describe('ProgressSaveService offer', () => {
  let service: ProgressSaveService;
  let cockpit: { showSaveProgressDialog: boolean };
  let posted: string[];
  let blocked: boolean;
  let closed: string[];

  beforeEach(async () => {
    localStorage.removeItem('raz.progressSaveOffered');
    jasmine.clock().install();
    cockpit = {showSaveProgressDialog: false};
    posted = [];
    blocked = false;
    closed = [];
    const http: any = {
      get: () => of({saved: false}),
      post: (url: string, _body: any, options: any) => {
        if (url.endsWith('/closed')) {
          closed.push(options.params.how);
          return of(null);
        }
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

  it('is not offered on level 11 to 13, not after quest 405 any more', () => {
    service.onLevel(10);
    service.onQuest(404);
    service.onLevel(11);
    service.onQuest(405);
    service.onQuest(419);
    service.onLevel(12);
    service.onLevel(13);
    service.onQuest(417);
    service.onQuest(491);
    jasmine.clock().tick(120000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
  });

  it('is not offered during quest 492, the last of level 13', () => {
    service.onLevel(13);
    service.onQuest(492);
    jasmine.clock().tick(120000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
  });

  it('comes right after the level-up splash of passing quest 492', () => {
    service.onLevel(13);
    service.onQuest(492);
    blocked = true;
    service.onLevel(14);
    jasmine.clock().tick(4000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
    blocked = false;
    jasmine.clock().tick(600);
    expect(cockpit.showSaveProgressDialog).toBeTrue();
    expect(posted).toEqual(['AFTER_QUEST_492']);
  });

  it('comes a while after loading on level 14', () => {
    service.onLevel(14);
    service.onQuest(421);
    jasmine.clock().tick(40000);
    expect(cockpit.showSaveProgressDialog).toBeFalse();
    jasmine.clock().tick(6000);
    expect(cockpit.showSaveProgressDialog).toBeTrue();
    expect(posted).toEqual(['LEVEL_14']);
  });

  it('comes a while after loading on a later level', () => {
    service.onLevel(15);
    jasmine.clock().tick(46000);
    expect(posted).toEqual(['LEVEL_15']);
  });

  it('comes once per browser', () => {
    service.onLevel(13);
    service.onQuest(492);
    service.onLevel(14);
    jasmine.clock().tick(4000);
    cockpit.showSaveProgressDialog = false;
    service.onLevel(15);
    jasmine.clock().tick(60000);
    expect(posted).toEqual(['AFTER_QUEST_492']);
  });

  it('records how the dialog was closed', () => {
    service.open('AFTER_QUEST_492');
    service.close('BUTTON');
    expect(cockpit.showSaveProgressDialog).toBeFalse();
    service.onDialogHidden();
    service.open('MENU');
    service.onDialogHidden(); // the cross or Escape
    expect(closed).toEqual(['BUTTON', 'X']);
  });

  it('does not record a close after a link was asked for', async () => {
    service.open('AFTER_QUEST_492');
    await service.requestLink('a@b.c');
    service.onDialogHidden();
    expect(closed).toEqual([]);
  });
});
