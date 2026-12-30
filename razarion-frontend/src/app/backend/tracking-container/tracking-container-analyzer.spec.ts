import {
  DEFAULT_FUNNEL_VIEW,
  FunnelView,
  QuestRowInfo,
  TrackingContainerAnalyzer
} from './tracking-container-analyzer';
import {
  PageRequest,
  PageRequestType,
  StartupTaskJson,
  StartupTerminatedJson,
  TrackingContainer,
  TrackingPlatform,
  UserActivity,
  UserActivityType
} from '../../generated/razarion-share';
import {createStatistics, FunnelTables} from './progress-statistic';

/**
 * The percentages in this table are read as evidence for where the players stop, so a number that
 * refers to the wrong row is worse than no number. What is pinned down here is which population
 * each row is a share of - and that sorting the rows for display cannot change it.
 */
describe('TrackingContainerAnalyzer level and quest statistics', () => {
  const CLICK_ID = 'rdt-1';

  function pageRequest(pageRequestType: PageRequestType, httpSessionId: string): PageRequest {
    return {pageRequestType, httpSessionId, rdtCid: CLICK_ID} as unknown as PageRequest;
  }

  function activity(userActivityType: UserActivityType, userId: string,
                    detail?: string, detail2?: string, httpSessionId?: string): UserActivity {
    return {userActivityType, userId, detail, detail2, httpSessionId} as unknown as UserActivity;
  }

  /**
   * One player who got as far as the given activities. Reaching the quest rows at all takes the
   * whole chain the funnel walks: a home visit, a game visit of the same visitor, the user created
   * in that http session, and a base.
   */
  function player(userId: string, ...activities: UserActivity[]) {
    const httpSessionId = `session-${userId}`;
    return {
      pageRequests: [
        pageRequest(PageRequestType.HOME, httpSessionId),
        pageRequest(PageRequestType.GAME, httpSessionId)
      ],
      userActivities: [
        activity(UserActivityType.USER_CREATED, userId, undefined, undefined, httpSessionId),
        activity(UserActivityType.BASE_CREATED, userId),
        ...activities
      ]
    };
  }

  function questPassed(userId: string, questId: number, level: number): UserActivity {
    return activity(UserActivityType.QUEST_PASSED, userId, String(questId), String(level));
  }

  function levelUp(userId: string, level: number): UserActivity {
    return activity(UserActivityType.LEVEL_UP, userId, String(level));
  }

  /**
   * A visitor is keyed by their click id where there is one, so every player would collapse into
   * one row if they shared it. Each gets their own.
   */
  function statistics(players: ReturnType<typeof player>[],
                      questInfo: (questId: number) => QuestRowInfo | undefined = () => undefined) {
    const analyzer = new TrackingContainerAnalyzer();
    analyzer.setView(TrackingPlatform.REDDIT);
    analyzer.setTrackingContainer({
      pageRequests: players.flatMap((one, index) => one.pageRequests
        .map(request => ({...request, rdtCid: `${CLICK_ID}-${index}`}))),
      userActivities: players.flatMap(one => one.userActivities),
      startupTerminatedJson: [],
      startupTaskJsons: [],
      tabHiddenJsons: []
    } as unknown as TrackingContainer);
    return analyzer.generateLevelQuestStatistics(players.length, questInfo);
  }

  function row(rows: ReturnType<typeof statistics>, name: string) {
    return rows.find(progressStatistic => progressStatistic.name === name);
  }

  /**
   * The regression this guards: the quest rows used to be chained to each other in the order the
   * quest ids appeared in the activity list and only then sorted by size, so the bigger of two
   * quests was divided by the smaller and showed over 100%. Chained they are again, but in the
   * order the rows are shown in.
   */
  it('measures the first quest against the players who built a base, the next against the quest above it', () => {
    // Quest 359 appears first in the stream and is passed less often than 358.
    const rows = statistics([
      player('u1', questPassed('u1', 359, 1), questPassed('u1', 358, 1)),
      player('u2', questPassed('u2', 358, 1)),
      player('u3', questPassed('u3', 358, 1)),
      player('u4')
    ]);

    expect(row(rows, 'Quest 358 (Level 1)')!.count).toBe(3);
    // 3 of 4 players with a base - not 3 of the single 359 pass, which was 300%.
    expect(row(rows, 'Quest 358 (Level 1)')!.percent).toBe(75);
    expect(row(rows, 'Quest 358 (Level 1)')!.referenceName).toBe('Level 1 reached (4)');
    // 1 of the 3 who built the factory - the question the table is read for.
    expect(row(rows, 'Quest 359 (Level 1)')!.percent).toBe(33);
    expect(row(rows, 'Quest 359 (Level 1)')!.referenceName).toBe('Quest 358 (3)');
  });

  it('measures a quest against the players who reached its level', () => {
    const rows = statistics([
      player('u1', levelUp('u1', 2), questPassed('u1', 363, 2)),
      player('u2', levelUp('u2', 2)),
      player('u3')
    ]);

    // Two of three players reached level 2, and one of those two passed the quest. Against all
    // three it would read 33%.
    expect(row(rows, 'Quest 363 (Level 2)')!.percent).toBe(50);
    expect(row(rows, 'Quest 363 (Level 2)')!.referenceName).toBe('Level 2 reached (2)');
  });

  /**
   * A level-up is not something a player does - it falls out of passing the quests of the level
   * before it. Its row restated the last quest row above it and put a stage in the funnel that
   * nobody can fail on its own. The count it carries is still needed, as the denominator of the
   * quests below it, which the test above is about.
   */
  it('does not show levels as stages', () => {
    const rows = statistics([
      player('u1', levelUp('u1', 2), levelUp('u1', 3)),
      player('u2', levelUp('u2', 2)),
      player('u3')
    ]);

    expect(rows.map(progressStatistic => progressStatistic.name)
      .filter(name => name.startsWith('Level'))).toEqual([]);
  });

  /**
   * A quest id says nothing about why a row is the one players fall off.
   */
  it('says what a quest asks for when the wording is known', () => {
    const rows = statistics([player('u1', questPassed('u1', 386, 1))],
      questId => questId === 386 ? {label: 'Build 1 Dockyard on a region', order: 0} : undefined);

    expect(rows[0].name).toBe('Quest 386 (Level 1): Build 1 Dockyard on a region');
  });

  it('leaves the row on the quest id alone when the wording is missing', () => {
    const rows = statistics([player('u1', questPassed('u1', 386, 1))]);

    expect(rows[0].name).toBe('Quest 386 (Level 1)');
  });

  function names(rows: ReturnType<typeof statistics>) {
    return rows.map(progressStatistic => progressStatistic.name)
      .filter(name => name.startsWith('Quest'));
  }

  /**
   * The order the game offers them in, which is neither the quest id nor how often each was
   * passed. Level 2 really does run 363, 364, 365, 361, 362.
   */
  it('shows the quests of a level in the order the game offers them', () => {
    const order: Record<number, number> = {363: 0, 364: 1, 365: 2, 361: 3, 362: 4};
    const rows = statistics(
      [player('u1', questPassed('u1', 362, 2), questPassed('u1', 365, 2),
        questPassed('u1', 361, 2), questPassed('u1', 363, 2), questPassed('u1', 364, 2))],
      questId => ({label: '', order: order[questId]}));

    expect(names(rows)).toEqual(['Quest 363 (Level 2)', 'Quest 364 (Level 2)',
      'Quest 365 (Level 2)', 'Quest 361 (Level 2)', 'Quest 362 (Level 2)']);
  });

  /**
   * What the user hit: at level 9 a handful of players have passed everything exactly once, so
   * every row said 1 and 100% and sorting by size left their sequence to whichever quest id
   * happened to appear first in the activity list.
   */
  it('keeps equal counts in the level order rather than in stream order', () => {
    const order: Record<number, number> = {393: 0, 395: 1, 396: 2, 400: 3, 401: 4};
    const rows = statistics(
      [player('u1', questPassed('u1', 400, 9), questPassed('u1', 401, 9),
        questPassed('u1', 396, 9), questPassed('u1', 395, 9), questPassed('u1', 393, 9))],
      questId => ({label: '', order: order[questId]}));

    expect(names(rows)).toEqual(['Quest 393 (Level 9)', 'Quest 395 (Level 9)',
      'Quest 396 (Level 9)', 'Quest 400 (Level 9)', 'Quest 401 (Level 9)']);
  });

  /**
   * A quest that belongs to no level has order -1 from the server. It goes to the end rather than
   * to the front, where -1 would otherwise put it: unplaced is not "first".
   */
  it('puts a quest with no place at the end, by id', () => {
    const rows = statistics(
      [player('u1', questPassed('u1', 359, 1), questPassed('u1', 358, 1),
        questPassed('u1', 357, 1))],
      questId => questId === 358 ? {label: '', order: 0} : {label: '', order: -1});

    expect(names(rows)).toEqual(['Quest 358 (Level 1)', 'Quest 357 (Level 1)',
      'Quest 359 (Level 1)']);
  });

  it('measures a quest against the one the game offers before it', () => {
    const order: Record<number, number> = {358: 0, 359: 1};
    const rows = statistics([
      player('u1', questPassed('u1', 359, 1), questPassed('u1', 358, 1)),
      player('u2', questPassed('u2', 358, 1))
    ], questId => ({label: '', order: order[questId]}));

    expect(names(rows)).toEqual(['Quest 358 (Level 1)', 'Quest 359 (Level 1)']);
    expect(row(rows, 'Quest 358 (Level 1)')!.percent).toBe(100);
    expect(row(rows, 'Quest 359 (Level 1)')!.percent).toBe(50);
  });

  /**
   * From level 9 on the player picks the order, so a quest can be passed more often than the one
   * listed before it. Left standing rather than hidden: the Of column says what it is a share of.
   */
  it('lets a freely ordered quest read over 100%', () => {
    const order: Record<number, number> = {393: 0, 395: 1};
    const rows = statistics([
      player('u1', levelUp('u1', 9), questPassed('u1', 395, 9)),
      player('u2', levelUp('u2', 9), questPassed('u2', 395, 9), questPassed('u2', 393, 9))
    ], questId => ({label: '', order: order[questId]}));

    expect(row(rows, 'Quest 395 (Level 9)')!.percent).toBe(200);
    expect(row(rows, 'Quest 395 (Level 9)')!.referenceName).toBe('Quest 393 (1)');
  });
});

/** What a record carries of the campaign it came from - whichever of these survived the trip. */
interface Campaign {
  rdtCid?: string;
  twclid?: string;
  fbclid?: string;
  utmSource?: string;
  referer?: string;
  userAgent?: string;
}

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:153.0) Gecko/20100101 Firefox/153.0';

function request(pageRequestType: PageRequestType, httpSessionId: string,
                 campaign: Campaign = {}): PageRequest {
  return {pageRequestType, httpSessionId, ...campaign} as unknown as PageRequest;
}

function task(httpSessionId: string, campaign: Campaign = {},
              gameSessionUuid = 'game-1'): StartupTaskJson {
  return {httpSessionId, gameSessionUuid, taskEnum: 'PAGE_LOADED', ...campaign} as unknown as StartupTaskJson;
}

function startup(successful: boolean, httpSessionId: string, campaign: Campaign = {},
                 gameSessionUuid = 'game-1'): StartupTerminatedJson {
  return {successful, httpSessionId, gameSessionUuid, ...campaign} as unknown as StartupTerminatedJson;
}

function userCreated(userId: string, httpSessionId: string): UserActivity {
  return {userActivityType: UserActivityType.USER_CREATED, userId, httpSessionId} as unknown as UserActivity;
}

function baseCreated(userId: string): UserActivity {
  return {userActivityType: UserActivityType.BASE_CREATED, userId} as unknown as UserActivity;
}

function reachedLevel(userId: string, level: number): UserActivity {
  return {userActivityType: UserActivityType.LEVEL_UP, userId, detail: String(level)} as unknown as UserActivity;
}

function analyzerFor(view: FunnelView, pageRequests: PageRequest[],
                     startupTerminatedJson: StartupTerminatedJson[] = [],
                     userActivities: UserActivity[] = [],
                     startupTaskJsons: StartupTaskJson[] = []): TrackingContainerAnalyzer {
  const analyzer = new TrackingContainerAnalyzer();
  analyzer.setTrackingContainer({
    pageRequests,
    userActivities,
    startupTerminatedJson,
    startupTaskJsons,
    tabHiddenJsons: []
  } as unknown as TrackingContainer);
  analyzer.setView(view);
  return analyzer;
}

function stage(tables: FunnelTables, name: string) {
  return [...tables.landingPage, ...tables.game].find(progressStatistic => progressStatistic.name === name);
}

/**
 * Which platform a visitor is counted under. The funnel used to ask for the click id alone, and a
 * click id is only handed out on a paid click - so everyone arriving from an organic post or a
 * shared link was invisible in the platform view while the history, which asks three questions,
 * listed them as X. That is how the funnel came to top out at level 2 with players on level 7 in
 * the table next to it.
 */
describe('TrackingContainerAnalyzer before anything has loaded', () => {
  /**
   * The container arrives about two minutes after the page does, and the platform and device
   * filters are reachable the whole time. Touching one of them threw
   * "Cannot read properties of undefined (reading 'pageRequests')" and left the funnel blank -
   * the field was declared with ! and read with a plain dot, so its ?? [] fallbacks never ran.
   */
  it('answers with empty counts instead of throwing', () => {
    const analyzer = new TrackingContainerAnalyzer();

    analyzer.setView(TrackingPlatform.META);
    analyzer.setDevice('Mobile');

    expect(() => analyzer.countHome()).not.toThrow();
    expect(analyzer.countHome()).toBe(0);
  });

  it('still works once the container turns up', () => {
    const analyzer = new TrackingContainerAnalyzer();
    analyzer.setView('all');
    analyzer.countHome();

    analyzer.setTrackingContainer({
      pageRequests: [request(PageRequestType.HOME, 'session-1', {utmSource: 'twitter'})]
    } as any);

    expect(analyzer.countHome()).toBe(1);
  });
});

describe('TrackingContainerAnalyzer platform resolution', () => {
  it('opens on a view that costs nothing to compute and can never be empty', () => {
    // Reddit was the default while every click id in the data was an X one, so it opened on an
    // empty funnel; X replaced it. X is not free, though: as the daily table's platform filter it
    // makes the server attribute over the whole page-request history, measured at 1013 s on PROD
    // for a page nobody had touched a setting on. 'all' is the superset of every platform, so it
    // cannot be the empty view Reddit was, and it needs no attribution pass.
    expect(DEFAULT_FUNNEL_VIEW).toBe('all');
  });

  it('counts a visitor whose campaign is named only by utm_source', () => {
    const analyzer = analyzerFor(TrackingPlatform.X, [
      request(PageRequestType.HOME, 'session-1', {utmSource: 'twitter'}),
      request(PageRequestType.GAME, 'session-1', {utmSource: 'twitter'})
    ]);

    expect(analyzer.countHome()).toBe(1);
    expect(analyzer.countGame()).toBe(1);
  });

  it('counts a visitor known only by the site they came from', () => {
    // A profile or tweet link carries nothing at all; t.co is X's own shortener.
    const analyzer = analyzerFor(TrackingPlatform.X, [
      request(PageRequestType.LANDING, 'session-1', {referer: 'https://t.co/6TzmtWLVdT'}),
      request(PageRequestType.GAME, 'session-1')
    ]);

    expect(analyzer.countGame()).toBe(1);
  });

  it('does not read a platform out of a host that merely ends in the same letters', () => {
    const analyzer = analyzerFor(TrackingPlatform.X, [
      request(PageRequestType.LANDING, 'session-1', {referer: 'https://notx.com/'}),
      request(PageRequestType.GAME, 'session-1')
    ]);

    expect(analyzer.countGame()).toBe(0);
  });

  it('leaves a visitor of the other platform out', () => {
    const analyzer = analyzerFor(TrackingPlatform.REDDIT, [
      request(PageRequestType.HOME, 'session-1', {twclid: 'tw-1'}),
      request(PageRequestType.HOME, 'session-2', {utmSource: 'twitter'}),
      request(PageRequestType.HOME, 'session-3', {rdtCid: 'rdt-1'})
    ]);

    expect(analyzer.countHome()).toBe(1);
  });

  it('does not merge two visitors of another platform into one', () => {
    const analyzer = analyzerFor(TrackingPlatform.REDDIT, [
      request(PageRequestType.HOME, 'session-1', {twclid: 'tw-1'}),
      request(PageRequestType.HOME, 'session-2', {twclid: 'tw-2'})
    ]);

    // Not 1: the two share no click id, they share the absence of one. That phantom visitor used
    // to come with a whole plausible funnel below it on a platform with no traffic at all.
    expect(analyzer.countHome()).toBe(0);
  });

  /**
   * The first Meta campaign tagged its links utm_source=instagram, and some placements delivered
   * fbclid as the only parameter there was. Both used to answer "organic" - the campaign was
   * invisible in the very tab it was meant to be read in.
   */
  it('counts an Instagram visitor under Meta', () => {
    const analyzer = analyzerFor(TrackingPlatform.META, [
      request(PageRequestType.HOME, 'session-1', {utmSource: 'instagram'}),
      request(PageRequestType.GAME, 'session-1', {utmSource: 'instagram'})
    ]);

    expect(analyzer.countHome()).toBe(1);
    expect(analyzer.countGame()).toBe(1);
  });

  it('counts a visitor whose ad link carried nothing but the Meta click id', () => {
    const analyzer = analyzerFor(TrackingPlatform.META, [
      request(PageRequestType.HOME, 'session-1', {fbclid: 'IwcGRvZgRle'}),
      request(PageRequestType.GAME, 'session-1', {fbclid: 'IwcGRvZgRle'})
    ]);

    expect(analyzer.countHome()).toBe(1);
    expect(analyzer.countGame()).toBe(1);
  });

  it('counts an own post under Social, not Meta, although Instagram added its click id', () => {
    const records = [
      request(PageRequestType.HOME, 'session-1', {utmSource: 'social-ig', fbclid: 'IwZXh0bgNhZW0'}),
      request(PageRequestType.GAME, 'session-1', {utmSource: 'social-ig', fbclid: 'IwZXh0bgNhZW0'})
    ];

    expect(analyzerFor(TrackingPlatform.SOCIAL, records).countHome()).toBe(1);
    expect(analyzerFor(TrackingPlatform.SOCIAL, records).countGame()).toBe(1);
    expect(analyzerFor(TrackingPlatform.META, records).countHome()).toBe(0);
  });

  it('counts a visitor known only by the Facebook page they came from', () => {
    // m.facebook.com is the referrer the phones arrived with on the first campaign day.
    const analyzer = analyzerFor(TrackingPlatform.META, [
      request(PageRequestType.LANDING, 'session-1', {referer: 'http://m.facebook.com'}),
      request(PageRequestType.GAME, 'session-1')
    ]);

    expect(analyzer.countGame()).toBe(1);
  });

  it('does not count a Meta visitor under X', () => {
    const analyzer = analyzerFor(TrackingPlatform.X, [
      request(PageRequestType.HOME, 'session-1', {fbclid: 'IwcGRvZgRle'}),
      request(PageRequestType.HOME, 'session-2', {twclid: 'tw-1'})
    ]);

    expect(analyzer.countHome()).toBe(1);
  });

  it('keeps two Meta visitors apart by their click id', () => {
    const analyzer = analyzerFor(TrackingPlatform.META, [
      request(PageRequestType.HOME, 'session-1', {fbclid: 'fb-1'}),
      request(PageRequestType.HOME, 'session-2', {fbclid: 'fb-2'})
    ]);

    expect(analyzer.countHome()).toBe(2);
  });

  it('reads zero for a platform without traffic instead of one phantom visitor', () => {
    const rows = createStatistics(analyzerFor(TrackingPlatform.REDDIT, [
        request(PageRequestType.HOME, 'session-1', {twclid: 'tw-1'}),
        request(PageRequestType.HOME_PLAY_CLICKED, 'session-1', {twclid: 'tw-1'}),
        request(PageRequestType.GAME, 'session-1', {twclid: 'tw-1'}),
        request(PageRequestType.HOME, 'session-2', {twclid: 'tw-2'})
      ],
      [startup(true, 'session-1', {twclid: 'tw-1'})],
      [userCreated('u1', 'session-1'), baseCreated('u1')]));

    expect(stage(rows, 'Landing page seen')!.count).toBe(0);
    expect(stage(rows, 'Play Now clicked')!.count).toBe(0);
    expect(stage(rows, 'Game opened (incl. direct links)')!.count).toBe(0);
    expect(stage(rows, 'Engine running')!.count).toBe(0);
    expect(stage(rows, 'Initial base created')!.count).toBe(0);
  });
});

/**
 * What ties the records of one visitor together. Both answers are needed: the click id survives a
 * session that does not, and the session carries everyone who never got a click id.
 */
describe('TrackingContainerAnalyzer visitor correlation', () => {
  it('keeps a visitor whose every request opened a new session as one visitor', () => {
    // A browser that accepts no cookies is handed a fresh http session per request - in a week of
    // production eleven thousand of them for a few hundred arrivals.
    const analyzer = analyzerFor(TrackingPlatform.X, [
      request(PageRequestType.HOME, 'session-1', {twclid: 'tw-1'}),
      request(PageRequestType.HOME, 'session-2', {twclid: 'tw-1'}),
      request(PageRequestType.GAME, 'session-3', {twclid: 'tw-1'})
    ]);

    expect(analyzer.countHome()).toBe(1);
    expect(analyzer.countGame()).toBe(1);
  });

  it('keeps two visitors without a click id apart by their http session', () => {
    const analyzer = analyzerFor('all', [
      request(PageRequestType.GAME, 'session-1'),
      // The same visitor reloading the game page is not a second visitor.
      request(PageRequestType.GAME, 'session-1'),
      request(PageRequestType.GAME, 'session-2')
    ]);

    expect(analyzer.countGame()).toBe(2);
  });

  it('joins a record that lost the click id to the visitor by its session', () => {
    // The click id reached the landing page and not the game url - a reload without it is enough.
    const analyzer = analyzerFor(TrackingPlatform.X, [
      request(PageRequestType.HOME, 'session-1', {twclid: 'tw-1'}),
      request(PageRequestType.GAME, 'session-1')
    ]);

    expect(analyzer.countGameFromHome()).toBe(1);
    expect(analyzer.countGame()).toBe(1);
  });

  it('skips a record that identifies nobody', () => {
    const analyzer = analyzerFor('all', [
      {pageRequestType: PageRequestType.GAME} as unknown as PageRequest,
      {pageRequestType: PageRequestType.GAME} as unknown as PageRequest
    ]);

    // Neither counted nor folded together: an absent key matches every other absent key.
    expect(analyzer.countGame()).toBe(0);
  });

  it('holds one boot together when every beacon of it opened a new session', () => {
    // The same cookie-less browser again: one run of the client arrived as a dozen http sessions
    // of one task each, and read as a dozen visitors who all opened the game and got no further.
    const analyzer = analyzerFor('all',
      [],
      [startup(true, 'session-12', {}, 'game-1')],
      [],
      [task('session-10', {}, 'game-1'), task('session-11', {}, 'game-1')]);

    expect(analyzer.countGame()).toBe(1);
    expect(analyzer.countEngineRunning()).toBe(1);
  });

  it('does not credit a visitor with another session\'s startup', () => {
    const analyzer = analyzerFor('all',
      [request(PageRequestType.GAME, 'session-1')],
      [startup(true, 'session-2', {}, 'game-2')]);

    // Two visitors, and only the one that reported a startup has an engine running.
    expect(analyzer.countGame()).toBe(2);
    expect(analyzer.countEngineRunning()).toBe(1);
  });
});

/**
 * The game stage. A visitor who arrives without a query string produces no /game record at all -
 * the server only writes one when the url carries parameters - so the startup records are the only
 * proof that they opened the game. They were missing from every funnel row while the history had
 * them on level 7.
 */
describe('TrackingContainerAnalyzer game stage', () => {
  const landingOnlyVisitor = () => analyzerFor('all',
    [request(PageRequestType.LANDING, 'session-1', {referer: 'https://t.co/6TzmtWLVdT'})],
    [startup(true, 'session-1')],
    [userCreated('u1', 'session-1'), baseCreated('u1'), reachedLevel('u1', 2)],
    [task('session-1')]);

  it('counts a game opened without a page request of its own', () => {
    const rows = createStatistics(landingOnlyVisitor());

    expect(stage(rows, 'Game opened (incl. direct links)')!.count).toBe(1);
    expect(stage(rows, 'Engine running')!.count).toBe(1);
    expect(stage(rows, 'Initial base created')!.count).toBe(1);
  });

  it('counts that visitor under the platform their referrer names', () => {
    const analyzer = landingOnlyVisitor();
    analyzer.setView(TrackingPlatform.X);

    expect(analyzer.countGame()).toBe(1);
    expect(analyzer.getBaseCreatedUserIds().length).toBe(1);
  });

  it('does not build a base for a visitor who never opened the game', () => {
    const analyzer = analyzerFor('all',
      [request(PageRequestType.HOME, 'session-1', {twclid: 'tw-1'})],
      [],
      [userCreated('u1', 'session-1'), baseCreated('u1')]);

    expect(analyzer.getBaseCreatedUserIds().length).toBe(0);
  });
});

/**
 * The table has two halves and they do not describe the same population: everything above the game
 * rests on the landing pixel, everything below it also holds the visitors who never fired one.
 */
describe('TrackingContainerAnalyzer funnel table', () => {
  const rows = () => createStatistics(analyzerFor('all', [
      // One visitor with the pixel, all the way through.
      request(PageRequestType.LANDING, 'session-1', {twclid: 'tw-1'}),
      request(PageRequestType.HOME, 'session-1', {twclid: 'tw-1'}),
      request(PageRequestType.HOME_PLAY_CLICKED, 'session-1', {twclid: 'tw-1'}),
      request(PageRequestType.GAME, 'session-1', {twclid: 'tw-1'}),
      // One who fired the pixel and stopped there.
      request(PageRequestType.HOME, 'session-2', {twclid: 'tw-2'}),
      // And one who arrived over a plain link: no pixel, no game record, only a startup.
      request(PageRequestType.LANDING, 'session-3', {referer: 'https://t.co/6TzmtWLVdT'})
    ],
    [startup(true, 'session-1', {twclid: 'tw-1'}, 'game-1'), startup(true, 'session-3', {}, 'game-3')]));

  it('measures the landing rows against the visitors who fired the pixel', () => {
    expect(stage(rows(), 'Landing page seen')!.count).toBe(2);
    expect(stage(rows(), 'Play Now clicked')!.percent).toBe(50);
    // One of the two pixel visitors reached the game - the third visitor is not in this number,
    // and dividing them by Home would say 150%.
    expect(stage(rows(), 'Game opened')!.count).toBe(1);
    expect(stage(rows(), 'Game opened')!.percent).toBe(50);
  });

  it('states the total game count without a percentage', () => {
    expect(stage(rows(), 'Game opened (incl. direct links)')!.count).toBe(2);
    expect(stage(rows(), 'Game opened (incl. direct links)')!.percent).toBeUndefined();
  });

  it('measures the game rows against the total', () => {
    expect(stage(rows(), 'Engine running')!.count).toBe(2);
    expect(stage(rows(), 'Engine running')!.percent).toBe(100);
  });

  it('states the landing sessions as context in the all view only', () => {
    // Two sessions asked for the landing page, and no row of either table refers to them.
    expect(rows().landingRequests).toBe(2);

    const platformRows = createStatistics(analyzerFor(TrackingPlatform.X,
      [request(PageRequestType.LANDING, 'session-1', {twclid: 'tw-1'})]));
    expect(platformRows.landingRequests).toBeUndefined();
  });

  it('names what every percentage is a share of', () => {
    expect(stage(rows(), 'Play Now clicked')!.referenceName).toBe('Landing page seen');
    expect(stage(rows(), 'Game opened')!.referenceName).toBe('Landing page seen');
    expect(stage(rows(), 'Engine running')!.referenceName).toBe('Game opened (incl. direct links)');
  });
});

/**
 * The device split. Whether the phones stop where the desktops do is the question the funnel could
 * not answer at all - and it is the one that moved most this year.
 */
describe('TrackingContainerAnalyzer device filter', () => {
  function visitors() {
    return analyzerFor('all', [
        request(PageRequestType.HOME, 'session-1', {twclid: 'tw-1', userAgent: PHONE}),
        request(PageRequestType.GAME, 'session-1', {twclid: 'tw-1', userAgent: PHONE}),
        request(PageRequestType.HOME, 'session-2', {twclid: 'tw-2', userAgent: DESKTOP}),
        request(PageRequestType.GAME, 'session-2', {twclid: 'tw-2', userAgent: DESKTOP}),
        // A visit whose records carry no user agent at all - not a device, a gap.
        request(PageRequestType.GAME, 'session-3', {twclid: 'tw-3'})
      ],
      [startup(true, 'session-1', {twclid: 'tw-1'}, 'game-1')],
      [userCreated('u1', 'session-1'), baseCreated('u1'), reachedLevel('u1', 2),
        userCreated('u2', 'session-2'), baseCreated('u2')]);
  }

  function countsFor(device: 'all' | 'Mobile' | 'Desktop' | 'Unknown') {
    const analyzer = visitors();
    analyzer.setDevice(device);
    return {home: analyzer.countHome(), game: analyzer.countGame(),
      bases: analyzer.getBaseCreatedUserIds().length};
  }

  it('counts every device when the filter is off', () => {
    expect(countsFor('all')).toEqual({home: 2, game: 3, bases: 2});
  });

  it('counts the phones on their own', () => {
    expect(countsFor('Mobile')).toEqual({home: 1, game: 1, bases: 1});
  });

  it('counts the desktops on their own', () => {
    expect(countsFor('Desktop')).toEqual({home: 1, game: 1, bases: 1});
  });

  it('keeps a visit without any user agent apart rather than folding it into a device', () => {
    expect(countsFor('Unknown')).toEqual({home: 0, game: 1, bases: 0});
  });

  it('reads the device off the first record that names one', () => {
    // The later beacons of a cookie-less browser arrive without a user agent; the visit is still
    // the phone that fired the first one.
    const analyzer = analyzerFor('all',
      [request(PageRequestType.GAME, 'session-1', {twclid: 'tw-1', userAgent: PHONE})],
      [startup(true, 'session-2', {twclid: 'tw-1'}, 'game-1')]);
    analyzer.setDevice('Mobile');

    expect(analyzer.countGame()).toBe(1);
    expect(analyzer.countEngineRunning()).toBe(1);
  });

  it('applies both filters at once', () => {
    const analyzer = visitors();
    analyzer.setView(TrackingPlatform.X);
    analyzer.setDevice('Mobile');

    expect(analyzer.countGame()).toBe(1);
  });
});

/** The planet filter of the game table. The landing page belongs to no planet. */
describe('TrackingContainerAnalyzer planet filter', () => {
  const GENESIS = 120;
  const NEMESIS = 117;
  const PLANETS = [{planetId: GENESIS, name: 'Genesis', path: '', minimalLevel: 1},
    {planetId: NEMESIS, name: 'Nemesis', path: '/planet2', minimalLevel: 12}];

  /** One player who flew: he built on both planets and passed a quest on each. */
  function analyzerFor(stamped: boolean, planet: number | null) {
    const at = (planetId: number, minute: number) =>
      ({serverTime: new Date(2026, 11, 29, 10, minute), userId: 'u1', planetId: stamped ? planetId : null});
    const analyzer = new TrackingContainerAnalyzer();
    analyzer.setTrackingContainer({
      pageRequests: [{pageRequestType: PageRequestType.HOME, httpSessionId: 's1'}],
      startupTaskJsons: [],
      startupTerminatedJson: [
        {...at(GENESIS, 1), httpSessionId: 's1', gameSessionUuid: 'g1', successful: true},
        {...at(NEMESIS, 21), httpSessionId: 's1', gameSessionUuid: 'g2', successful: true},
        // Another visitor, who never got to Nemesis
        {...at(GENESIS, 1), userId: 'u2', httpSessionId: 's2', gameSessionUuid: 'g3', successful: true}],
      userActivities: [
        {...at(GENESIS, 0), userActivityType: UserActivityType.USER_CREATED, httpSessionId: 's1'},
        {...at(GENESIS, 0), userId: 'u2', userActivityType: UserActivityType.USER_CREATED, httpSessionId: 's2'},
        {...at(GENESIS, 2), userActivityType: UserActivityType.BASE_CREATED},
        {...at(GENESIS, 3), userActivityType: UserActivityType.QUEST_PASSED, detail: '358', detail2: '1'},
        {...at(GENESIS, 20), userActivityType: UserActivityType.LEVEL_UP, detail: '12'},
        {...at(NEMESIS, 22), userActivityType: UserActivityType.BASE_CREATED},
        {...at(NEMESIS, 23), userActivityType: UserActivityType.QUEST_PASSED, detail: '500', detail2: '12'}]
    } as unknown as TrackingContainer);
    analyzer.setPlanets(PLANETS);
    analyzer.setPlanet(planet);
    return analyzer;
  }

  function counts(stamped: boolean, planet: number | null) {
    const tables = createStatistics(analyzerFor(stamped, planet));
    return {
      home: tables.landingPage[0].count,
      rows: tables.game.map(row => row.count),
      quests: tables.game.slice(3).map(row => String(row.name).split(' ')[1])
    };
  }

  // The stamp decides; without one the level the player had at that moment gives the same answer
  [true, false].forEach(stamped => {
    it(`splits the game table by planet, planet stamped: ${stamped}`, () => {
      expect(counts(stamped, null)).toEqual({home: 1, rows: [2, 2, 1, 1, 1], quests: ['358', '500']});
      expect(counts(stamped, GENESIS)).toEqual({home: 1, rows: [2, 2, 1, 1], quests: ['358']});
      expect(counts(stamped, NEMESIS)).toEqual({home: 1, rows: [1, 1, 1, 1], quests: ['500']});
    });
  });

  it('measures the first quest of the second planet against its first level', () => {
    const row = createStatistics(analyzerFor(true, NEMESIS)).game[3];
    expect(row.percent).toBe(100);
    expect(row.referenceName).toBe('Level 12 reached (1)');
  });
});
