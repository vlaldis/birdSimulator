import { listPads } from './gamepad';

/** A mouse or a touchpad. Devices with one are taken to have a keyboard as well, which a browser does not tell. */
const MOUSE = '(any-pointer: fine)';

/**
 * Calls back at once when the player has neither a mouse nor a gamepad, such as on a phone. The callback returns what
 * to do as soon as a gamepad, a keyboard or a mouse turns up after all.
 */
export function onMissingDevice(target: Window, missing: () => () => void): void {
  const mouse = target.matchMedia(MOUSE);
  if (mouse.matches || listPads(target).some((pad) => pad?.connected)) return;
  const found = missing();
  target.addEventListener('gamepadconnected', found, { once: true });
  // The game has no text fields that open a keyboard on the screen, so this is a real one.
  target.addEventListener('keydown', found, { once: true });
  mouse.addEventListener('change', found, { once: true });
}
