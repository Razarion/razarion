import {NgZone} from '@angular/core';
import {ModelDialogPresenterImpl} from './model-dialog-presenter.impl';
import {CockpitDisplayService} from './cockpit/cockpit-display.service';

describe('ModelDialogPresenterImpl quest passed', () => {
  const zone = {run: (fn: () => any) => fn()} as unknown as NgZone;

  beforeEach(() => jasmine.clock().install());
  afterEach(() => jasmine.clock().uninstall());

  it('names the quest just passed, once (quest 388, phone, 2026-12-11)', () => {
    const display = new CockpitDisplayService();
    const presenter = new ModelDialogPresenterImpl(zone, display);
    display.lastPassedQuest = '✓ Destroy · Tower 1 of 1';
    presenter.showQuestPassed();
    expect(presenter.title).toBe('Quest passed');
    expect(presenter.messageLines).toEqual(['✓ Destroy · Tower 1 of 1']);
    expect(display.lastPassedQuest).toBeNull();

    jasmine.clock().tick(1100);
    presenter.showQuestPassed();
    expect(presenter.messageLines).toBeUndefined();
  });

  it('adds the level up to the line of the quest', () => {
    const display = new CockpitDisplayService();
    const presenter = new ModelDialogPresenterImpl(zone, display);
    display.lastPassedQuest = '✓ Build · Hydra 1 of 1';
    presenter.showQuestPassed();
    presenter.showLevelUp();
    expect(presenter.messageLines).toEqual(['✓ Build · Hydra 1 of 1', 'Level up']);
  });
});
