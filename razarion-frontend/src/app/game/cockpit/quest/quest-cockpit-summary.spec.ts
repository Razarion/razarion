import {QuestCockpitComponent} from './quest-cockpit.component';

/**
 * The phone's quest strip: a quest with several item types was cut off after the first one
 * (playtest 2026-12-13, quest 396 Radar + Power Plant).
 */
describe('QuestCockpitComponent compactProgressSummary', () => {
  let cockpit: any;

  beforeEach(() => {
    cockpit = Object.create(QuestCockpitComponent.prototype);
    cockpit.timeRow = undefined;
  });

  it('keeps the full text of a single row', () => {
    cockpit.progressRows = [{text: 'Viper built 3 of 9', done: false, actual: 3, target: 9, name: 'Viper'}];
    expect(cockpit.compactProgressSummary).toBe('Viper built 3 of 9');
  });

  it('keeps the count when title and text do not fit', () => {
    cockpit.title = 'Sail to the marked region';
    cockpit.progressRows = [{text: 'Transporter with cargo on region 0 of 1', done: false, actual: 0, target: 1, name: 'Transporter'}];
    expect(cockpit.compactProgressSummary).toBe('Transporter 0/1');
  });

  it('says each item type by name and count when there are several', () => {
    cockpit.progressRows = [
      {text: 'Radar built 1 of 1', done: true, actual: 1, target: 1, name: 'Radar'},
      {text: 'Power Plant built 0 of 1', done: false, actual: 0, target: 1, name: 'Power Plant'}
    ];
    expect(cockpit.compactProgressSummary).toBe('✓ Radar · Power Plant 0/1');
  });

  it('keeps the time row and rows without a type name', () => {
    cockpit.progressRows = [
      {text: 'Harvest 10 of 50', done: false, actual: 10, target: 50},
      {text: 'Radar built 0 of 1', done: false, actual: 0, target: 1, name: 'Radar'}
    ];
    cockpit.timeRow = '2:00 left';
    expect(cockpit.compactProgressSummary).toBe('Harvest 10 of 50 · Radar 0/1 · 2:00 left');
  });
});

/** A quest against other players says who counts, and when bots count as well. */
describe('QuestCockpitComponent quest against other players', () => {
  function rowText(playersOnly: boolean, botBasesInformation: string | null): string {
    return setup(playersOnly, botBasesInformation).progressRows[0].text;
  }

  function setup(playersOnly: boolean, botBasesInformation: string | null): any {
    const cockpit = Object.create(QuestCockpitComponent.prototype);
    cockpit.conditionConfig = {
      getConditionTrigger: () => 'SYNC_ITEM_KILLED',
      getComparisonConfig: () => ({
        getCount: () => 2, toTypeCountAngular: () => null, getTimeSeconds: () => null, isPlayersOnly: () => playersOnly
      })
    };
    cockpit.questDescriptionConfig = {getConditionConfig: () => cockpit.conditionConfig};
    cockpit.questProgressInfo = {getCount: () => 1, getBotBasesInformation: () => botBasesInformation};
    cockpit.setupProgress();
    return cockpit;
  }

  it('names the other players', () => {
    expect(rowText(true, null)).toBe('Units or buildings of other players destroyed 1 of 2');
  });

  it('says that bots count too', () => {
    expect(rowText(true, 'All bots')).toBe('Units or buildings destroyed (bots count too) 1 of 2');
  });

  it('keeps the count on the phone strip', () => {
    const strip = (bots: string | null) => Object.assign(setup(true, bots), {title: 'Attack other players'}).compactProgressSummary;
    expect(strip(null)).toBe('1 of 2 destroyed');
    expect(strip('All bots')).toBe('1 of 2 (bots count too)');
  });

  it('leaves the other kill quests as they are', () => {
    expect(rowText(false, 'Uplink')).toBe('Units or buildings destroyed 1 of 2');
  });
});
