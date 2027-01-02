import {BotConfig} from '../../generated/razarion-share';
import {BabylonTerrainTileImpl} from '../../game/renderer/babylon-terrain-tile.impl';
import {GROUND_BOX_LENGTH, GROUND_SLOPE_DEGREES, groundFromRealm, paintGround, realmFromGround, slopeAt, slopeUp, SLOPE_UPS} from './bot-ground';

describe('bot-ground', () => {
  const rect = (x1: number, y1: number, x2: number, y2: number) =>
    ({polygon2D: {corners: [{x: x1, y: y1}, {x: x2, y: y1}, {x: x2, y: y2}, {x: x1, y: y2}], lines: []}, position: null, radius: null});

  it('has the sizes of the renderer', () => {
    expect(GROUND_BOX_LENGTH).toBe(BabylonTerrainTileImpl.BOT_BOX_LENGTH);
    expect(GROUND_SLOPE_DEGREES).toBe(BabylonTerrainTileImpl.BOT_BOX_Z_ROTATION);
  });

  it('makes the slopes the editor in the game made', () => {
    // Read from the planets: one that leads north and one that leads east, on ground at 1 m and 4.05 m
    const north = slopeAt({x: 1712, y: 1376}, 'north', 1);
    expect([north.xPos, north.yPos]).toEqual([1712, 1376.2912645817328]);
    expect(north.height).toBeCloseTo(-0.49842637366364806, 10);
    expect(north.yRot).toBeCloseTo(4.7124, 4);
    expect(north.zRot).toBeCloseTo(0.3840, 4);
    const east = slopeAt({x: 1552, y: 216}, 'east', 4.05);
    expect([east.xPos, east.yPos, east.yRot]).toEqual([1552.2912645817328, 216, 0]);
    expect(east.height).toBeCloseTo(2.551573626336352, 10);
    SLOPE_UPS.forEach(up => expect(slopeUp(slopeAt({x: 0, y: 0}, up, 0))).toBe(up));
  });

  it('paints on the grid of the boxes that are there, each place once, and erases', () => {
    const bot = {groundBoxPositions: [{x: 3, y: 5}], botGroundSlopeBoxes: [], groundBoxHeight: null} as unknown as BotConfig;
    expect(paintGround(bot, 'box', 'east', {x: 10, y: 6}, false)).toBeTrue();
    expect(bot.groundBoxPositions[1]).toEqual({x: 11, y: 5});
    expect(paintGround(bot, 'box', 'east', {x: 12, y: 4}, false)).toBeFalse();
    expect(paintGround(bot, 'box', 'east', {x: 14, y: 5}, true)).toBeFalse();
    expect(paintGround(bot, 'box', 'east', {x: 21.2, y: 5}, true)).toBeTrue();
    expect(bot.groundBoxPositions[2]).toEqual({x: 21, y: 5});
    // Slopes of two directions side by side reach a little into each other
    expect(paintGround(bot, 'slope', 'east', {x: 3, y: 13}, false)).toBeTrue();
    expect(paintGround(bot, 'slope', 'west', {x: 11, y: 13}, false)).toBeTrue();
    expect(paintGround(bot, 'slope', 'north', {x: 11, y: 13}, false)).toBeFalse();
    expect(bot.botGroundSlopeBoxes.length).toBe(2);
    expect(paintGround(bot, 'erase', 'east', {x: 11, y: 13}, false)).toBeTrue();
    expect(paintGround(bot, 'erase', 'east', {x: 4, y: 6}, false)).toBeTrue();
    expect([bot.groundBoxPositions.length, bot.botGroundSlopeBoxes.length]).toEqual([2, 1]);
    expect(paintGround(bot, 'erase', 'east', {x: 100, y: 100}, false)).toBeFalse();
  });

  it('fills a polygon and a circle', () => {
    expect(groundFromRealm(rect(-4, -4, 20, 12))).toEqual([{x: 0, y: 0}, {x: 0, y: 8}, {x: 8, y: 0}, {x: 8, y: 8}, {x: 16, y: 0}, {x: 16, y: 8}]);
    expect(groundFromRealm({polygon2D: null, position: {x: 0, y: 0}, radius: 8}).length).toBe(5);
  });

  it('goes round boxes and slopes and back', () => {
    const bot = {groundBoxPositions: [{x: 0, y: 0}, {x: 8, y: 0}], botGroundSlopeBoxes: [{xPos: 8, yPos: 8}]} as BotConfig;
    expect(realmFromGround(bot)!.polygon2D!.corners.map(c => [c.x, c.y])).toEqual(jasmine.arrayWithExactContents(
      [[-4, -4], [12, -4], [12, 12], [4, 12], [4, 4], [-4, 4]]));
    expect(realmFromGround({groundBoxPositions: [], botGroundSlopeBoxes: []} as unknown as BotConfig)).toBeNull();
  });
});
