import type { MenuAction } from '../profiles/screen';
import { ATTACK_BUTTON, isHeld, isStandardHeld, LEFT_STICK, listPads, TAKE_OFF_BUTTON, type Pad } from './gamepad';

const PAD_UP = 12;
const PAD_DOWN = 13;
/** The stick has to come back this far before it counts again, so that it does not waver between two players. */
const STICK_ON = 0.6;
const STICK_OFF = 0.35;

/** Whether any stick is pushed up (-1) or down (1) this far. */
const isPushed = (pads: readonly (Pad | null)[], direction: -1 | 1, far: number) =>
  pads.some((pad) => pad?.connected && (pad.axes[LEFT_STICK + 1] ?? 0) * direction >= far);

/**
 * Reads the gamepad in a menu: one action per press of the D-pad, `A` or `B`, or per push of the left stick. What is
 * held when the menu opens does not count.
 */
export function createMenuPad(target: Window): () => MenuAction | null {
  const held: Record<MenuAction, boolean> = { confirm: false, back: false, up: false, down: false };
  const read = (): MenuAction | null => {
    const pads = listPads(target);
    const stick = (action: 'up' | 'down', direction: -1 | 1) =>
      isPushed(pads, direction, held[action] ? STICK_OFF : STICK_ON);
    const now: [MenuAction, boolean][] = [
      ['confirm', isHeld(pads, TAKE_OFF_BUTTON)],
      ['back', isHeld(pads, ATTACK_BUTTON)],
      ['up', isStandardHeld(pads, PAD_UP) || stick('up', -1)],
      ['down', isStandardHeld(pads, PAD_DOWN) || stick('down', 1)],
    ];
    let pressed: MenuAction | null = null;
    for (const [action, isDown] of now) {
      if (isDown && !held[action]) pressed ??= action;
      held[action] = isDown;
    }
    return pressed;
  };
  read();
  return read;
}
