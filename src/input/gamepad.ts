import type { FlightIntent, PlayerIntent } from '../sim/flight';
import type { LookIntent } from '../sim/look';

/** The part of a browser `Gamepad` that the game needs. */
export interface Pad extends Pick<Gamepad, 'connected' | 'axes'> {
  readonly buttons: readonly Pick<GamepadButton, 'pressed'>[];
  /** Without the standard mapping the order of the axes and of most buttons is unknown. */
  readonly mapping?: string;
}

/** The bottom face button, A on most pads. */
export const TAKE_OFF_BUTTON = 0;
/** The right face button, B on most pads. */
export const ATTACK_BUTTON = 1;
/** The left face button, X on most pads. */
const DROP_BUTTON = 2;
const RIGHT_BUMPER = 5;
const RIGHT_TRIGGER = 7;

/** A resting stick is rarely exactly centred. */
const DEAD_ZONE = 0.15;
/** How fast a fully deflected right stick turns the view, in rad/s. */
const LOOK_SPEED = 2.5;

/** Index of the horizontal axis; the vertical one follows it. */
export const LEFT_STICK = 0;
const RIGHT_STICK = 2;

/** Browsers may offer gamepads only on pages loaded over HTTPS or from this computer. */
export const listPads = ({ navigator }: Window): readonly (Pad | null)[] => navigator.getGamepads?.() ?? [];

/** Reads one stick of the pad that deflects it most. Each value is in [-1, 1]; right and up are positive. */
function readStick(pads: readonly (Pad | null)[], axis: number): { right: number; up: number } {
  let x = 0;
  let y = 0;
  let deflection = 0;
  for (const pad of pads) {
    if (!pad?.connected) continue;
    const padX = pad.axes[axis] ?? 0;
    const padY = pad.axes[axis + 1] ?? 0;
    const padDeflection = Math.hypot(padX, padY);
    if (padDeflection <= deflection) continue;
    x = padX;
    y = padY;
    deflection = padDeflection;
  }
  if (deflection <= DEAD_ZONE) return { right: 0, up: 0 };

  // Starts at 0 at the edge of the dead zone; squared for finer control near the centre.
  const strength = Math.min(1, (deflection - DEAD_ZONE) / (1 - DEAD_ZONE)) ** 2;
  return { right: (x / deflection) * strength, up: 0 - (y / deflection) * strength };
}

/** Steers with the left stick. Pushing it up climbs. */
export function readPads(pads: readonly (Pad | null)[]): FlightIntent {
  const { right, up } = readStick(pads, LEFT_STICK);
  return { turn: right, climb: up };
}

/** Turns the view with the right stick, at a speed given by its deflection. */
export function readLookPads(pads: readonly (Pad | null)[], dt: number): LookIntent {
  // On other pads these axes may be a trigger, which rests at -1 and would turn the view for ever.
  const standard = pads.filter((pad) => pad?.mapping === 'standard');
  const { right, up } = readStick(standard, RIGHT_STICK);
  return { yaw: right * LOOK_SPEED * dt, pitch: up * LOOK_SPEED * dt, active: right !== 0 || up !== 0 };
}

export const isHeld = (pads: readonly (Pad | null)[], button: number) =>
  pads.some((pad) => pad?.connected && pad.buttons[button]?.pressed);

/** On other pads any button but the face buttons may be anything, even something that counts as pressed at rest. */
export const isStandardHeld = (pads: readonly (Pad | null)[], button: number) =>
  isHeld(pads.filter((pad) => pad?.mapping === 'standard'), button);

/** Turns a held button into one press. Starts released, because a browser reveals a pad by its first press. */
function createPress(): (held: boolean) => boolean {
  let wasHeld = false;
  return (held) => {
    const pressed = held && !wasHeld;
    wasHeld = held;
    return pressed;
  };
}

export function createGamepad(target: Window): () => PlayerIntent {
  const pressTakeOff = createPress();
  const pressDrop = createPress();
  const pullTrigger = createPress();
  const pressAttack = createPress();
  const pressBumper = createPress();
  return () => {
    // Asked afresh every time: browsers return snapshots, and pads come and go during play.
    const pads = listPads(target);
    // Apart from each other, so that each counts while the other is held.
    const dropPressed = pressDrop(isHeld(pads, DROP_BUTTON));
    const triggerPulled = pullTrigger(isStandardHeld(pads, RIGHT_TRIGGER));
    const attackPressed = pressAttack(isHeld(pads, ATTACK_BUTTON));
    const bumperPressed = pressBumper(isStandardHeld(pads, RIGHT_BUMPER));
    return {
      ...readPads(pads),
      takeOff: pressTakeOff(isHeld(pads, TAKE_OFF_BUTTON)),
      drop: dropPressed || triggerPulled,
      attack: attackPressed || bumperPressed,
    };
  };
}

export function createGamepadLook(target: Window): (dt: number) => LookIntent {
  return (dt) => readLookPads(listPads(target), dt);
}
