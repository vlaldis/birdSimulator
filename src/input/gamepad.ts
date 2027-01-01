import type { FlightIntent, PlayerIntent } from '../sim/flight';

/** The part of a browser `Gamepad` that the game needs. */
export interface Pad extends Pick<Gamepad, 'connected' | 'axes'> {
  readonly buttons: readonly Pick<GamepadButton, 'pressed'>[];
}

/** The bottom face button, A on most pads. */
const TAKE_OFF_BUTTON = 0;

/** A resting stick is rarely exactly centred. */
const DEAD_ZONE = 0.15;

/** Reads the left stick of the most deflected pad. Pushing the stick up climbs. */
export function readPads(pads: readonly (Pad | null)[]): FlightIntent {
  let x = 0;
  let y = 0;
  let deflection = 0;
  for (const pad of pads) {
    if (!pad?.connected) continue;
    const padX = pad.axes[0] ?? 0;
    const padY = pad.axes[1] ?? 0;
    const padDeflection = Math.hypot(padX, padY);
    if (padDeflection <= deflection) continue;
    x = padX;
    y = padY;
    deflection = padDeflection;
  }
  if (deflection <= DEAD_ZONE) return { turn: 0, climb: 0 };

  // Starts at 0 at the edge of the dead zone; squared for finer control near the centre.
  const strength = Math.min(1, (deflection - DEAD_ZONE) / (1 - DEAD_ZONE)) ** 2;
  return { turn: (x / deflection) * strength, climb: 0 - (y / deflection) * strength };
}

const isTakeOffHeld = (pads: readonly (Pad | null)[]) =>
  pads.some((pad) => pad?.connected && pad.buttons[TAKE_OFF_BUTTON]?.pressed);

export function createGamepad(target: Window): () => PlayerIntent {
  // Starts released: a browser reveals a pad only when a button is pressed, and that first press counts.
  let wasHeld = false;
  return () => {
    // Asked afresh every time: browsers return snapshots, and pads come and go during play.
    const pads = target.navigator.getGamepads();
    const held = isTakeOffHeld(pads);
    const takeOff = held && !wasHeld;
    wasHeld = held;
    return { ...readPads(pads), takeOff };
  };
}
