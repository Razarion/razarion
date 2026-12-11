/**
 * Names and reasons reported when a quest tip stops making progress.
 *
 * Both are plain strings, not class names or enum members: they end up in the tracking database
 * and are compared across releases, and the production build minifies class names away.
 */

/**
 * One per step of the tip (named after the task classes of the old chain, which the guide replaced).
 * Must stay stable - the tracking data is read by this name.
 */
export const TipTaskName = {
  SELECT: 'SELECT',
  /** Asks for more than one unit at once. Nothing else in the chain ever does. */
  SELECT_GROUP: 'SELECT_GROUP',
  START_BUILD_PLACER: 'START_BUILD_PLACER',
  SEND_BUILD_COMMAND: 'SEND_BUILD_COMMAND',
  SEND_FABRICATE_COMMAND: 'SEND_FABRICATE_COMMAND',
  SEND_HARVEST_COMMAND: 'SEND_HARVEST_COMMAND',
  SEND_ATTACK_COMMAND: 'SEND_ATTACK_COMMAND',
  /** Crossing the water: put the unit into the container, sail it, press Unload, place. */
  SEND_LOAD_COMMAND: 'SEND_LOAD_COMMAND',
  SEND_MOVE_COMMAND: 'SEND_MOVE_COMMAND',
  START_UNLOAD_PLACER: 'START_UNLOAD_PLACER',
  SEND_UNLOAD_COMMAND: 'SEND_UNLOAD_COMMAND',
  /** Selling a building (level 9 moves the base): select it, then the two taps on the sell button. */
  SEND_SELL_COMMAND: 'SEND_SELL_COMMAND',
  /** Unlocking units with crystals (405): the unlock button, on a phone behind the menu. */
  SEND_UNLOCK_COMMAND: 'SEND_UNLOCK_COMMAND',
  /** Picking up a box (404): select a unit, then tap the box. */
  SEND_PICK_BOX_COMMAND: 'SEND_PICK_BOX_COMMAND',
  IDLE_ITEM: 'IDLE_ITEM'
} as const;

/**
 * What a task is waiting for. A task sets its reason whenever it enters a waiting state; the
 * watchdog reads the current one when it fires.
 *
 * The distinction that matters when reading the data: reasons of the AWAIT_ family mean the tip
 * is up and doing its job and the player did not act, everything else means the tip itself could
 * not point at anything.
 */
export const TipStallReason = {
  /** Default before a task names anything more specific. */
  WAITING: 'WAITING',
  /**
   * Not a waiting state at all: the chain keeps failing and restarting. Reported by the tracker
   * itself, because a restart loop resets the watchdog and would otherwise report nothing ever.
   */
  CHAIN_THRASHING: 'CHAIN_THRASHING',
  /**
   * The chain threw. Everything in it runs on timers and renderer callbacks, so the exception
   * only reached the console while the player sat in front of a tip that was never coming back.
   */
  CHAIN_ERROR: 'CHAIN_ERROR',
  /**
   * The tip was waiting for a click while its actor was off screen. Beats every AWAIT_ reason:
   * a prompt nobody can see says nothing about whether the player wanted to act on it.
   */
  ACTOR_OUT_OF_VIEW: 'ACTOR_OUT_OF_VIEW',
  /** The item the tip wants selected does not exist in the renderer (yet). */
  ACTOR_NOT_FOUND: 'ACTOR_NOT_FOUND',
  AWAIT_SELECTION: 'AWAIT_SELECTION',
  /** Item cockpit not rendered yet - normal for a moment after selecting, a defect if it lasts. */
  COCKPIT_NOT_READY: 'COCKPIT_NOT_READY',
  /** The quest asks for something this actor cannot build at all. */
  NOT_BUILDABLE: 'NOT_BUILDABLE',
  /** Button is there but greyed out, for a reason none of the three below names. */
  BUTTON_DISABLED: 'BUTTON_DISABLED',
  /** Build button greyed out: too little Razarion. Split from BUTTON_DISABLED on 2026-09-25. */
  NO_MONEY: 'NO_MONEY',
  /** Build button greyed out: the level's limit for the type is full. */
  ITEM_LIMIT: 'ITEM_LIMIT',
  /** Build button greyed out: no house space left. */
  HOUSE_SPACE_FULL: 'HOUSE_SPACE_FULL',
  FACTORY_QUEUE_FULL: 'FACTORY_QUEUE_FULL',
  /** In the cockpit model but no DOM element carries it - carousel page not materialised. */
  BUTTON_NOT_RENDERED: 'BUTTON_NOT_RENDERED',
  /**
   * Compact layout only: the button is there and clickable, but the item panel is collapsed, so
   * nobody can see it. The tip points at the icon that opens the panel instead of at the button.
   */
  ITEM_PANEL_CLOSED: 'ITEM_PANEL_CLOSED',
  AWAIT_PLACER: 'AWAIT_PLACER',
  AWAIT_PLACEMENT: 'AWAIT_PLACEMENT',
  /** Placed, waiting for the server to put the construction site into the world. */
  AWAIT_BUILD_SITE: 'AWAIT_BUILD_SITE',
  AWAIT_BUILD_FINALIZE: 'AWAIT_BUILD_FINALIZE',
  /** The construction site the tip points at is off screen. */
  TARGET_OUT_OF_VIEW: 'TARGET_OUT_OF_VIEW',
  /** Site stands, buildup frozen: the builder left and the player has not sent it back. */
  BUILD_NOT_PROGRESSING: 'BUILD_NOT_PROGRESSING',
  AWAIT_FABRICATE_CLICK: 'AWAIT_FABRICATE_CLICK',
  /** No resource anywhere - neither on screen nor reported by the engine. */
  NO_RESOURCE: 'NO_RESOURCE',
  RESOURCE_OUT_OF_VIEW: 'RESOURCE_OUT_OF_VIEW',
  AWAIT_HARVEST_CLICK: 'AWAIT_HARVEST_CLICK',
  NO_ENEMY: 'NO_ENEMY',
  ENEMY_OUT_OF_VIEW: 'ENEMY_OUT_OF_VIEW',
  AWAIT_ATTACK_CLICK: 'AWAIT_ATTACK_CLICK',
  AWAIT_IDLE: 'AWAIT_IDLE',
  /** The unit is selected and the prompt stands on the container; the player has not tapped it. */
  AWAIT_LOAD_CLICK: 'AWAIT_LOAD_CLICK',
  /** The load was ordered and the unit is on its way to the container. */
  AWAIT_LOAD: 'AWAIT_LOAD',
  /**
   * A load that needs a container on certain water (498): there is none on it, and no own factory
   * that could make one stands at that water - only ones elsewhere, whose containers cannot get there.
   */
  NO_FACTORY_AT_REGION: 'NO_FACTORY_AT_REGION',
  /** The container the unit should go into is off screen. */
  CONTAINER_OUT_OF_VIEW: 'CONTAINER_OUT_OF_VIEW',
  /** The loaded container is selected and the region is on screen; no move ordered. */
  AWAIT_MOVE_CLICK: 'AWAIT_MOVE_CLICK',
  /** The container is sailing. */
  AWAIT_ARRIVAL: 'AWAIT_ARRIVAL',
  /** The Unload button is pointed at and not pressed. */
  AWAIT_UNLOAD_CLICK: 'AWAIT_UNLOAD_CLICK',
  /** Unload placed, waiting for the unit to come out. */
  AWAIT_UNLOAD: 'AWAIT_UNLOAD',
  /** The building is selected and the hint stands on the sell button; not pressed (or not twice). */
  AWAIT_SELL_CLICK: 'AWAIT_SELL_CLICK',
  /** The hint stands on the unlock button (or the menu, or the dialog's Unlock); not pressed. */
  AWAIT_UNLOCK_CLICK: 'AWAIT_UNLOCK_CLICK',
  /** No box anywhere on the planet: they drop now and then, the tip waits for the next one. */
  NO_BOX: 'NO_BOX',
  BOX_OUT_OF_VIEW: 'BOX_OUT_OF_VIEW',
  /** A unit is selected and the prompt stands on the box; the player has not tapped it. */
  AWAIT_PICK_BOX_CLICK: 'AWAIT_PICK_BOX_CLICK',
  /** The group tip is up and the player has not put a second unit into the selection yet. */
  AWAIT_GROUP: 'AWAIT_GROUP',
  /**
   * Asking for a group of one. The player owns fewer units of the type than a group needs, so
   * there is nothing to teach and nothing to wait for - told apart from AWAIT_GROUP because one
   * is a player who has not understood and the other is a quest that cannot be demonstrated.
   */
  TOO_FEW_TO_GROUP: 'TOO_FEW_TO_GROUP'
} as const;

/**
 * What the stall watchdog needs from the running tip step. Kept apart from the guide so the tracker
 * does not import the tip code that owns the tracker.
 */
export interface TipStallSource {
  getTaskName(): string;

  /**
   * Whether the tip is asking the player for something right now. False while it stays quiet
   * because a unit is doing what the quest needs - a player waiting for it is not absent.
   * Missing means asking.
   */
  asksPlayer?(): boolean;

  getStallReason(): string;
}
