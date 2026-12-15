import {REGION_PHASE2, TipTestbed} from './tip-testbed';
import {ItemTypeId} from './fake-item-types';
import {Unit} from './fake-world';
import {tipCase} from './tip-case';

/**
 * Catalog section 5, TRN: crossing the water off the noob island - quest 392 split in three
 * (2026-09-22): load the builder (485), sail the loaded transporter to the coast (486), unload the
 * builder onto the Phase 2 region (392).
 *
 * The scene is the base after quest 389: the builder at the origin, the dockyard at the shore and
 * the transporter it made next to it, the camera on all three. The Phase 2 coast is 80 units to the
 * north-east, the circle of water off it at (72, 32).
 */
describe('Tip test bed - transport', () => {

  interface Scene {
    builder: Unit;
    dockyard: Unit;
    transporter: Unit;
  }

  function base(bed: TipTestbed): Scene {
    const builder = bed.own(ItemTypeId.BUILDER, 0, -5);
    const dockyard = bed.own(ItemTypeId.DOCKYARD, 12, 0);
    const transporter = bed.own(ItemTypeId.TRANSPORTER, 12, -7);
    bed.lookAt(0, 0);
    return {builder, dockyard, transporter};
  }

  /** The state quest 485 leaves behind, without playing it. */
  function loaded(scene: Scene): void {
    scene.builder.containedIn = scene.transporter.id;
    scene.transporter.cargo.push(scene.builder.id);
  }

  tipCase('TRN-01 the whole of quest 485: select the builder, tap the transporter', bed => {
    const {builder, transporter} = base(bed);
    bed.activateQuest(485);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', builder.id), '"Click to select" on the builder');

    bed.click(builder);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to load', transporter.id), '"Click to load" on the transporter');

    bed.click(transporter);
    bed.run(300);
    bed.check(bed.view().prompts.length === 0, 'quiet while the builder walks to the transporter');
    bed.runUntil(() => bed.questPassed, 20000, 'quest 485 passing');
    bed.check(builder.containedIn === transporter.id, 'the builder is inside');
  });

  tipCase('TRN-02 quest 485, the transporter off screen: the arrow points at it', bed => {
    const {builder, transporter} = base(bed);
    transporter.x = 50;
    transporter.y = 0;
    bed.click(builder);
    bed.activateQuest(485);
    bed.run(1500);

    bed.check(bed.arrowPointsAt(50, 0), 'arrow to the transporter');
    bed.check(bed.view().prompts.length === 0, 'no prompt anywhere');
    bed.lookAt(40, 0);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to load', transporter.id), '"Click to load" once it is on screen');
  });

  tipCase('TRN-03 quest 485, the transporter was sunk: build another first', bed => {
    const {dockyard, transporter} = base(bed);
    bed.world.kill(transporter.id);
    bed.activateQuest(485);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', dockyard.id), '"Click to select" on the dockyard');

    bed.click(dockyard);
    bed.run(1500);
    bed.check(bed.view().cockpitHintTypeId === ItemTypeId.TRANSPORTER, 'hint on the transporter button');
    bed.clickBuildButton(ItemTypeId.TRANSPORTER);
    bed.runUntil(() => bed.world.ownCount(ItemTypeId.TRANSPORTER) === 1, 20000, 'transporter built');
    bed.run(1500);
    bed.check(bed.view().prompts.some(prompt => prompt.text === 'Click to select' && prompt.typeId === ItemTypeId.BUILDER),
      'back to the builder');
  });

  /*
   * The first phone player to reach level 13 (2026-09-28) sailed too close past the naval bot at
   * quest 486, and it sank the transporter with the builder aboard. The tip went silent
   * (ACTOR_NOT_FOUND) and he built vipers and a transporter, never the builder the quest needs.
   */
  tipCase('TRN-08 quest 486, the transporter sunk with the builder aboard: a new builder first', bed => {
    const scene = base(bed);
    loaded(scene);
    const factory = bed.own(ItemTypeId.FACTORY, -12, 0);
    bed.world.kill(scene.transporter.id);
    bed.world.kill(scene.builder.id);
    bed.activateQuest(486);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', factory.id), '"Click to select" on the factory, not silence');

    bed.click(factory);
    bed.run(1500);
    bed.check(bed.view().cockpitHintTypeId === ItemTypeId.BUILDER, 'hint on the builder button');
    bed.clickBuildButton(ItemTypeId.BUILDER);
    bed.runUntil(() => bed.world.ownCount(ItemTypeId.BUILDER) === 1, 20000, 'builder built');
    bed.run(1500);
    bed.check(bed.view().prompts.some(prompt => prompt.text === 'Click to select' && prompt.typeId === ItemTypeId.DOCKYARD),
      'then on to a new transporter');
  });

  tipCase('TRN-04 the whole of quest 486: select the transporter, follow the arrow, tap the marked water', bed => {
    const scene = base(bed);
    loaded(scene);
    bed.activateQuest(486);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', scene.transporter.id), '"Click to select" on the transporter');

    bed.click(scene.transporter);
    bed.run(1500);
    bed.check(bed.view().arrowAngle !== null && !bed.view().placeMarker, 'arrow to the coast');

    bed.lookAt(72, 32);
    bed.run(1500);
    bed.check(bed.view().placeMarker, 'the water off the coast is marked');

    bed.clickTerrain(72, 32);
    bed.run(1000);
    bed.check(!bed.view().placeMarker && bed.view().arrowAngle === null, 'quiet while sailing');
    bed.runUntil(() => bed.questPassed, 60000, 'quest 486 passing');
  });

  tipCase('TRN-05 quest 486 with the builder not aboard: load it first', bed => {
    const {builder, transporter} = base(bed);
    bed.activateQuest(486);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', builder.id), '"Click to select" on the builder, not on the transporter');

    bed.click(builder);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to load', transporter.id), '"Click to load" on the transporter');
  });

  tipCase('TRN-06 the whole of quest 392: select the transporter, press Unload, place on the coast', bed => {
    const scene = base(bed);
    loaded(scene);
    scene.transporter.x = 72;
    scene.transporter.y = 32;
    bed.lookAt(72, 32);
    bed.activateQuest(392);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', scene.transporter.id), '"Click to select" on the transporter');

    bed.click(scene.transporter);
    bed.run(1500);
    bed.check(bed.view().unloadHint, 'hint on the Unload button');

    bed.clickUnload();
    bed.run(1500);
    bed.check(!bed.view().unloadHint && bed.view().placeMarker, 'the region is marked while placing');

    bed.place(82, 42);
    bed.runUntil(() => bed.questPassed, 5000, 'quest 392 passing');
    bed.check(scene.builder.containedIn === null, 'the builder is out');
  });

  tipCase('TRN-07 quest 392 with the transporter still at home: sail first, the Unload button later', bed => {
    const scene = base(bed);
    loaded(scene);
    bed.click(scene.transporter);
    bed.activateQuest(392);
    bed.run(1500);

    bed.check(!bed.view().unloadHint, 'no Unload hint out of reach of the coast');
    bed.check(bed.view().arrowAngle !== null, 'arrow to the coast');
    bed.lookAt(90, 50);
    bed.run(1500);
    bed.check(bed.view().placeMarker, 'the coast is marked to sail to');
    bed.clickTerrain(78, 38);
    bed.runUntil(() => bed.view().unloadHint, 60000, 'the Unload hint once the coast is in reach');
    bed.check(REGION_PHASE2.length === 4, 'region');
  });

  /*
   * Level 15 (Heron-33, 2026-12-11): the Badger went into the transporter left from level 8, the
   * nearest one, on the sea off the noob island. That sea has no way to the island's lake, and the
   * sailing quest after the load could never pass. 498 names the lake; only a container on it counts.
   */
  function lakeDockyard(bed: TipTestbed): Unit {
    return bed.own(ItemTypeId.DOCKYARD, 60, -40);
  }

  tipCase('TRN-09 quest 498, the old transporter on the wrong water: a new one from the dockyard at the lake', bed => {
    const {builder, transporter} = base(bed);
    const dockyard = lakeDockyard(bed);
    bed.activateQuest(498);
    bed.run(1500);
    bed.check(!bed.view().prompts.some(prompt => prompt.itemId === transporter.id), 'nothing on the old transporter');
    bed.check(bed.arrowPointsAt(60, -40), 'arrow to the dockyard at the lake');

    bed.lookAt(60, -40);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', dockyard.id), '"Click to select" on the dockyard at the lake');
    bed.click(dockyard);
    bed.run(1500);
    bed.check(bed.view().cockpitHintTypeId === ItemTypeId.TRANSPORTER, 'hint on the transporter button');
    bed.clickBuildButton(ItemTypeId.TRANSPORTER);
    bed.runUntil(() => bed.world.ownCount(ItemTypeId.TRANSPORTER) === 2, 20000, 'transporter built on the lake');
    const onTheLake = [...bed.world.units.values()]
      .find(unit => unit.spec.id === ItemTypeId.TRANSPORTER && unit.id !== transporter.id)!;

    bed.lookAt(0, 0);
    bed.click(builder);
    bed.run(1500);
    bed.check(!bed.view().prompts.some(prompt => prompt.itemId === transporter.id), 'still nothing on the old transporter');
    bed.lookAt(60, -45);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to load', onTheLake.id), '"Click to load" on the transporter on the lake');
    bed.click(onTheLake);
    bed.runUntil(() => bed.questPassed, 60000, 'quest 498 passing');
    bed.check(builder.containedIn === onTheLake.id, 'aboard the one on the lake');
  });

  tipCase('TRN-12 quest 498, the one transporter the level allows on the wrong water: sell it first', bed => {
    const {transporter} = base(bed);
    const dockyard = lakeDockyard(bed);
    bed.world.itemLimits.set(ItemTypeId.TRANSPORTER, 1);
    bed.activateQuest(498);
    bed.lookAt(transporter.x, transporter.y);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', transporter.id), '"Click to select" on the old transporter');
    bed.check(bed.view().cockpitHintTypeId !== ItemTypeId.TRANSPORTER, 'no hint on a greyed transporter button');

    bed.click(transporter);
    bed.run(1500);
    bed.check(bed.view().sellHint, 'the hint on the sell button');
    bed.clickSell();
    bed.run(500);
    bed.clickSell();
    bed.run(1500);
    bed.check(bed.world.ownCount(ItemTypeId.TRANSPORTER) === 0, 'the old transporter is sold');

    bed.lookAt(60, -40);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', dockyard.id), 'then "Click to select" on the dockyard at the lake');
    bed.click(dockyard);
    bed.run(1500);
    bed.check(bed.view().cockpitHintTypeId === ItemTypeId.TRANSPORTER, 'and the hint on its transporter button');
  });

  tipCase('TRN-10 quest 498 with the unit aboard the transporter on the wrong water: unload it first', bed => {
    const scene = base(bed);
    loaded(scene);
    lakeDockyard(bed);
    bed.activateQuest(498);
    bed.run(1500);
    bed.check(!bed.questPassed, 'aboard on the wrong water does not count');
    bed.check(bed.showsOnly('Click to select', scene.transporter.id), '"Click to select" on the transporter it is in');

    bed.click(scene.transporter);
    bed.run(1500);
    bed.check(bed.view().unloadHint, 'hint on the Unload button');
    bed.clickUnload();
    bed.run(1500);
    bed.check(!bed.view().unloadHint, 'no hint while placing');
    bed.place(5, -8);
    bed.runUntil(() => scene.builder.containedIn === null, 5000, 'the unit is out');
    bed.run(1500);
    bed.check(!bed.questPassed, 'not passed by coming out');
    bed.check(!bed.view().prompts.some(prompt => prompt.itemId === scene.transporter.id),
      'no way back into the old transporter');
  });

  /*
   * Until 2026-12-13 the tip stayed quiet here. Of the players who passed quest 435 (the hydras of
   * level 14) on PROD all but one had their dockyard on the northern sea, so this is where nearly
   * everybody arrives: the builder puts one up at the lake.
   */
  tipCase('TRN-11 quest 498 with no dockyard at the lake: the builder puts one up there, never the old transporter', bed => {
    const {builder, transporter} = base(bed);
    bed.click(builder);
    bed.activateQuest(498);
    bed.run(1500);
    bed.check(!bed.view().prompts.some(prompt => prompt.itemId === transporter.id), 'not "Click to load" on the old one');
    bed.check(bed.view().cockpitHintTypeId === ItemTypeId.DOCKYARD, 'hint on the dockyard button of the builder');
    bed.clickBuildButton(ItemTypeId.DOCKYARD);
    bed.run(1500);
    bed.check(bed.world.renderer.lastFlight !== null, 'the camera travelled to the lake');
    bed.check(bed.view().placeMarker, 'place marker on the lake');
  });

  /*
   * Quests 445/446, level 15: the Teslas stand on the island. On PROD the players who were stuck
   * there had their one Badger on the mainland (09.12.2026); there was no tip at all.
   */
  tipCase('ISL-01 quest 445, the Badger on the island: select it and attack, nothing about ships', bed => {
    base(bed);
    const badger = bed.own(ItemTypeId.BADGER, 84, 44);
    const tesla = bed.bot(ItemTypeId.BOT_TESLA, 100, 55);
    bed.lookAt(92, 50);
    bed.activateQuest(445);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', badger.id), '"Click to select" on the Badger');

    bed.click(badger);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to attack', tesla.id), '"Click to attack" on the Tesla');
    bed.click(tesla);
    bed.runUntil(() => bed.questPassed, 30000, 'quest 445 passing');
  });

  tipCase('ISL-02 quest 445, the Badger on the mainland: load, sail, unload, attack', bed => {
    const {transporter} = base(bed);
    const badger = bed.own(ItemTypeId.BADGER, 3, -3);
    const tesla = bed.bot(ItemTypeId.BOT_TESLA, 105, 60);
    bed.activateQuest(445);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', badger.id), '"Click to select" on the Badger');
    bed.click(badger);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to load', transporter.id), '"Click to load", not the arrow to the Tesla');

    bed.click(transporter);
    bed.runUntil(() => badger.containedIn === transporter.id, 20000, 'the Badger aboard');
    bed.deselect(); // the game drops a unit that went aboard from the selection (disposeItem)
    bed.lookAtUnit(transporter);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', transporter.id), '"Click to select" on the transporter');
    bed.click(transporter);
    bed.run(1500);
    bed.check(bed.view().arrowAngle !== null, 'arrow to the island');

    bed.lookAt(72, 32);
    bed.run(1500);
    bed.check(bed.view().placeMarker, 'the water off the island is marked');
    const marked = bed.world.renderer.placeMarkerCenter()!;
    bed.check(marked.x < 80 || marked.y < 40, `the mark lies off the island: ${marked.x}/${marked.y}`);
    bed.clickTerrain(marked.x, marked.y);
    bed.runUntil(() => bed.view().unloadHint, 60000, 'the Unload hint once the shore is in reach');

    bed.clickUnload();
    bed.run(1500);
    bed.check(bed.view().placeMarker, 'the shore is marked while placing');
    bed.place(82, 42);
    bed.runUntil(() => badger.containedIn === null, 5000, 'the Badger ashore');
    bed.lookAtUnit(badger);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', badger.id), '"Click to select" on the Badger ashore');
    bed.click(badger);
    bed.lookAtUnit(tesla);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to attack', tesla.id), 'and on to the Tesla');
  });

  tipCase('ISL-03 quest 445, the Badger was lost: build the next one', bed => {
    base(bed);
    const factory = bed.own(ItemTypeId.FACTORY, -12, 0);
    bed.bot(ItemTypeId.BOT_TESLA, 105, 60);
    bed.activateQuest(445);
    bed.run(1500);
    bed.check(bed.showsOnly('Click to select', factory.id), '"Click to select" on the factory');
    bed.click(factory);
    bed.run(1500);
    bed.check(bed.view().cockpitHintTypeId === ItemTypeId.BADGER, 'hint on the Badger button');
  });
});
