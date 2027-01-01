import type { FlightIntent, PlayerIntent } from '../sim/flight';
import { createGamepad } from './gamepad';
import { createKeyboard } from './keyboard';
import { createMouse } from './mouse';

export interface PlayerInput {
  /** Call once per simulation step. */
  read(dt: number): PlayerIntent;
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
  const mouse = createMouse(target, surface);
  return {
    read(dt) {
      const keyboard = readKeyboard();
      const gamepad = readGamepad();
      return {
        ...combineIntents(keyboard, gamepad, mouse.read(dt)),
        takeOff: keyboard.takeOff || gamepad.takeOff,
      };
    },
    get mouseCaptured() {
      return mouse.captured;
    },
  };
}
