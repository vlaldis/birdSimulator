/**
 * The comic bounce of a flying bird. It flies in bursts: hasty strokes throw it up, it tucks its wings and hangs there
 * for a moment, drops, and remembers to flap just in time. Only drawn; the game knows nothing about it.
 */

/** One moment of the bounce. Everything that moves the body is 0 at the seam between two bounces. */
export interface Beat {
  /** Height above the calm path as a share of a usual bounce. Mostly above it, so that the bird does not dip into a roof. */
  height: number;
  /** How fast the bird rises: 1 when thrown up, -1 at the end of the drop. */
  rise: number;
  /** Phase of the wing stroke in radians, 0 = wings up. */
  stroke: number;
  /** 0 = flapping, 1 = wings tucked. */
  tuck: number;
  /** 0 to 1 and back while the bird hangs in the air, with a different sign and size in each bounce. */
  whim: number;
  /** Swings between -1 and 1 while the bird hangs in the air and paddles, otherwise 0. */
  paddle: number;
  /** 1 when the bird catches itself at the bottom, otherwise 0. */
  fright: number;
}

/** Bounces per second. */
export const BOUNCE_HZ = 1.35;

// Moments of a bounce as shares of it. Rise and drop take equally long, so that the speed fits at both ends of the dip.
const DIP_END = 0.14;
const TOP = 0.46;
const DROP = 0.68;
const SWING = TOP - DIP_END;
/** Makes the dip start as fast as the drop ends. */
const DIP_DEPTH = (2 * DIP_END) / (SWING * Math.PI);
const WAKE = 0.86;
/** Steps in the air while it hangs. */
const PADDLES = 2.5;

/** Highest and lowest `height`. */
export const MAX_HEIGHT = 1.15;
export const MIN_HEIGHT = -DIP_DEPTH * MAX_HEIGHT;

const TAU = Math.PI * 2;

function smooth(value: number, from: number, to: number): number {
  const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
}

/** A number in [-1, 1] that looks random but is always the same for this bounce. */
function vary(bounce: number, kind: number): number {
  const wave = Math.sin(bounce * 12.9898 + kind * 78.233) * 43758.5453;
  return 2 * (wave - Math.floor(wave)) - 1;
}

export const createBeat = (): Beat => ({ height: 0, rise: 0, stroke: 0, tuck: 0, whim: 0, paddle: 0, fright: 0 });

/** Writes the moment after this many bounces into `out`. */
export function readBounce(bounces: number, out: Beat): Beat {
  // Uneven lengths, but never backwards.
  const uneven = bounces + 0.1 * Math.sin(bounces * 2.4);
  const index = Math.floor(uneven);
  const at = uneven - index;
  const size = 0.95 + 0.2 * vary(index, 1);

  if (at < DIP_END) {
    const part = (Math.PI * at) / DIP_END;
    out.height = -size * DIP_DEPTH * Math.sin(part);
    out.rise = -Math.cos(part);
  } else if (at < TOP) {
    const left = (TOP - at) / SWING;
    out.height = size * (1 - left * left);
    out.rise = left;
  } else if (at < DROP) {
    out.height = size;
    out.rise = 0;
  } else {
    const part = (at - DROP) / (1 - DROP);
    out.height = size * (1 - part * part);
    out.rise = -part;
  }

  const strokes = vary(index, 2) > 0.3 ? 4 : 3;
  out.stroke = TAU * strokes * Math.min(at / TOP, 1);
  out.tuck = smooth(at, TOP - 0.03, TOP + 0.07) * (1 - smooth(at, WAKE, 0.98));
  const whim = vary(index, 3);
  const hanging = smooth(at, TOP, TOP + 0.1) * (1 - smooth(at, DROP, WAKE));
  out.whim = Math.sign(whim) * (0.5 + 0.5 * Math.abs(whim)) * hanging;
  out.paddle = hanging * Math.sin((TAU * PADDLES * (at - TOP)) / (WAKE - TOP));
  out.fright = at < 0.5 ? 1 - smooth(at, 0.08, 0.3) : smooth(at, WAKE, 1);
  return out;
}
