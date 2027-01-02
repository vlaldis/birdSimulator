import type { FlightIntent, PlayerIntent } from '../sim/flight';
import type { LookIntent } from '../sim/look';
import { createGamepad, createGamepadLook } from './gamepad';
import { createKeyboard } from './keyboard';
import { createMouse } from './mouse';

export interface PlayerInput {
  /** Call once per simulation step. */
  read(dt: number): PlayerIntent;
  /** Call once per drawn frame. */
  readLook(frameSeconds: number): LookIntent;
  /**
   * Pass false while a menu is open: then nothing steers or captures the mouse. What is held or was pressed before a
   * change does not count after it, such as the button that closed the menu.
   */
  setActive(active: boolean): void;
  readonly mouseCaptured: boolean;
}

const clamp = (value: number) => Math.min(1, Math.max(-1, value));

/** All devices steer together: opposite inputs cancel, and the sum never exceeds full deflection. */
export function combineIntents(...intents: readonly FlightIntent[]): FlightIntent {
  return {
    turn: clamp(intents.reduce((sum, intent) => sum + intent.turn, 0)),
    climb: clamp(intents.reduce((sum, intent) => sum + intent.climb, 0)),
  };
}

export function createPlayerInput(target: Window, surface: HTMLElement): PlayerInput {
  let active = true;
  const isActive = () => active;
  const readKeyboard = createKeyboard(target, isActive);
  const readGamepad = createGamepad(target);
  const readGamepadLook = createGamepadLook(target);
  const mouse = createMouse(target, surface, isActive);
  const input: PlayerInput = {
    read(dt) {
      const keyboard = readKeyboard();
      const gamepad = readGamepad();
      // Read every time, so that no press is left for later.
      const mouseAttack = mouse.readAttack();
      return {
        ...combineIntents(keyboard, gamepad, mouse.read(dt)),
        takeOff: keyboard.takeOff || gamepad.takeOff,
        drop: keyboard.drop || gamepad.drop,
        attack: keyboard.attack || gamepad.attack || mouseAttack,
      };
    },
    readLook(frameSeconds) {
      const gamepad = readGamepadLook(frameSeconds);
      const drag = mouse.readLook();
      return {
        yaw: gamepad.yaw + drag.yaw,
        pitch: gamepad.pitch + drag.pitch,
        active: gamepad.active || drag.active,
      };
    },
    setActive(now) {
      active = now;
      if (active) mouse.ignoreDoubleClick();
      else mouse.release();
      input.read(0);
      input.readLook(0);
    },
    get mouseCaptured() {
      return mouse.captured;
    },
  };
  return input;
}
