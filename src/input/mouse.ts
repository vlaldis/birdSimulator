import type { FlightIntent } from '../sim/flight';
import type { LookIntent } from '../sim/look';

/** Stick deflection per pixel of mouse movement. */
const SENSITIVITY = 0.0045;
/** Seconds in which a resting mouse loses about two thirds of its deflection. */
const TURN_DECAY = 0.35;
const CLIMB_DECAY = 0.8;

/** Radians of view per pixel while dragging: about 520 px for half a turn. */
const LOOK_SENSITIVITY = 0.006;
/**
 * For this long after a menu no click captures the mouse, and for the longer time none that the system counts as part of
 * a double click. In milliseconds. Later every click counts, so that impatient clicking works.
 */
const NO_CLICK_TIME = 500;
const DOUBLE_CLICK_TIME = 1000;
const LEFT_BUTTON = 0;
/** The right button as `event.button`, and as its bit in `event.buttons`. */
const RIGHT_BUTTON = 2;
const RIGHT_BUTTON_BIT = 2;

const clamp = (value: number) => Math.min(1, Math.max(-1, value));

/** Adds a mouse movement to the virtual stick. Moving right turns right, moving up climbs. */
export function pushStick(stick: FlightIntent, movementX: number, movementY: number): FlightIntent {
  return {
    turn: clamp(stick.turn + movementX * SENSITIVITY),
    climb: clamp(stick.climb - movementY * SENSITIVITY),
  };
}

/** Lets the virtual stick return towards the centre. */
export function centreStick(stick: FlightIntent, dt: number): FlightIntent {
  return {
    turn: stick.turn * Math.exp(-dt / TURN_DECAY),
    climb: stick.climb * Math.exp(-dt / CLIMB_DECAY),
  };
}

export interface Mouse {
  read(dt: number): FlightIntent;
  /** Whether the left button was pressed since the last call, while the pointer was captured. */
  readAttack(): boolean;
  /** The view turned by dragging since the last call. */
  readLook(): LookIntent;
  /** Ends everything that the mouse does and gives it back. */
  release(): void;
  /** Call it when a click may just have closed a menu: the rest of a double click does not capture the mouse. */
  ignoreDoubleClick(): void;
  readonly captured: boolean;
}

/**
 * Steers with the mouse while the pointer is captured, and attacks with the left button; a click on the surface captures
 * it. Dragging with the right button turns the view instead of steering, captured or not. While it is not active, it
 * ignores all buttons.
 */
export function createMouse(target: Window, surface: HTMLElement, isActive = () => true): Mouse {
  const { document } = target;
  let stick: FlightIntent = { turn: 0, climb: 0 };
  const isCaptured = () => document.pointerLockElement === surface;
  let dragging = false;
  let attacks = false;
  /** When the last menu was closed. */
  let menuClosed = -Infinity;
  let lookYaw = 0;
  let lookPitch = 0;
  /** Ends steering and dragging. */
  const stop = () => {
    stick = { turn: 0, climb: 0 };
    dragging = false;
  };
  /** Ends everything that the mouse does. */
  const reset = () => {
    stop();
    attacks = false;
  };
  const release = () => {
    reset();
    document.exitPointerLock?.();
  };

  surface.addEventListener('mousedown', (event) => {
    if (!isActive()) return;
    // The press of the click that captures the pointer comes before the capture, so it does nothing else.
    if (event.button === LEFT_BUTTON && isCaptured()) attacks = true;
    if (event.button !== RIGHT_BUTTON) return;
    stop();
    dragging = true;
  });
  target.addEventListener('mouseup', (event) => {
    if (event.button === RIGHT_BUTTON) dragging = false;
  });
  target.addEventListener('contextmenu', (event) => event.preventDefault());
  surface.addEventListener('click', (event) => {
    // Chromium also reports a click of the right button when it is released while the pointer is captured.
    if (!isActive() || isCaptured() || dragging || event.button === RIGHT_BUTTON) return;
    if (event.timeStamp - menuClosed < (event.detail > 1 ? DOUBLE_CLICK_TIME : NO_CLICK_TIME)) return;
    // Chromium refuses for about a second after Escape. The player can simply click again.
    // Browsers on phones may not have it at all.
    Promise.resolve(surface.requestPointerLock?.()).catch(() => {});
  });
  target.addEventListener('mousemove', (event) => {
    // The button can be released outside the window, where the game does not hear of it.
    if (!(event.buttons & RIGHT_BUTTON_BIT)) dragging = false;
    if (dragging) {
      lookYaw += event.movementX * LOOK_SENSITIVITY;
      lookPitch -= event.movementY * LOOK_SENSITIVITY;
    } else if (isCaptured()) {
      stick = pushStick(stick, event.movementX, event.movementY);
    }
  });
  target.addEventListener('keydown', (event) => {
    if (event.code === 'Escape') release();
  });
  target.addEventListener('blur', release);
  document.addEventListener('pointerlockchange', () => {
    // The news of a capture comes a frame late, when the player may already be dragging. Only a loss ends anything.
    if (!isCaptured()) reset();
    else if (!isActive()) release();
  });

  return {
    release,
    ignoreDoubleClick() {
      menuClosed = performance.now();
    },
    read(dt) {
      const current = stick;
      stick = centreStick(stick, dt);
      return current;
    },
    readAttack() {
      const pressed = attacks;
      attacks = false;
      return pressed;
    },
    readLook() {
      const look = { yaw: lookYaw, pitch: lookPitch, active: dragging || lookYaw !== 0 || lookPitch !== 0 };
      lookYaw = 0;
      lookPitch = 0;
      return look;
    },
    get captured() {
      return isCaptured();
    },
  };
}
