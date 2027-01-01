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
  const readKeyboard = createKeyboard(target);
  const readGamepad = createGamepad(target);
  const readGamepadLook = createGamepadLook(target);
  const mouse = createMouse(target, surface);
  return {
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
    get mouseCaptured() {
      return mouse.captured;
    },
  };
}
