import type { FlightIntent } from '../sim/flight';

/** Stick deflection per pixel of mouse movement. */
const SENSITIVITY = 0.0045;
/** Seconds in which a resting mouse loses about two thirds of its deflection. */
const TURN_DECAY = 0.35;
const CLIMB_DECAY = 0.8;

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
  readonly captured: boolean;
}

/** Steers with the mouse while the pointer is captured; a click on the surface captures it. */
export function createMouse(target: Window, surface: HTMLElement): Mouse {
  const { document } = target;
  let stick: FlightIntent = { turn: 0, climb: 0 };
  const isCaptured = () => document.pointerLockElement === surface;
  const centre = () => {
    stick = { turn: 0, climb: 0 };
  };
  const release = () => {
    centre();
    document.exitPointerLock();
  };

  surface.addEventListener('click', () => {
    if (isCaptured()) return;
    // Chromium refuses for about a second after Escape. The player can simply click again.
    Promise.resolve(surface.requestPointerLock()).catch(() => {});
  });
  target.addEventListener('mousemove', (event) => {
    if (isCaptured()) stick = pushStick(stick, event.movementX, event.movementY);
  });
  target.addEventListener('keydown', (event) => {
    if (event.code === 'Escape') release();
  });
  target.addEventListener('blur', release);
  document.addEventListener('pointerlockchange', centre);

  return {
    read(dt) {
      const current = stick;
      stick = centreStick(stick, dt);
      return current;
    },
    get captured() {
      return isCaptured();
    },
  };
}
