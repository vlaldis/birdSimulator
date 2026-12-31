/** The part of the flight state that shapes the bird. */
export interface BirdMotion {
  /** Radians, positive nose up. */
  pitch: number;
  /** Metres per second. */
  speed: number;
  /** Radians per second, positive right. */
  turnRate: number;
}

/** Radians. Wing angles: positive raises the tip; mirrored for the left wing. */
export interface BirdPose {
  pitch: number;
  /** Positive = right wing down. */
  bank: number;
  innerWing: number;
  /** Relative to the inner wing. */
  outerWing: number;
  /** Positive folds the wing back. */
  wingSweep: number;
  /** Positive = tail tip to the right. */
  tailYaw: number;
  /** Positive = tail tip up. */
  tailPitch: number;
  /** Width scale, 1 = normal. */
  tailSpread: number;
  /** Relative to the body, positive = right side down. */
  headRoll: number;
  /** Positive = looking right. */
  headYaw: number;
}

export const MAX_BANK = 0.9;

const TAU = Math.PI * 2;
const LEVEL_FLAP_HZ = 5;
const CLIMB_FLAP_HZ = 8;
const STEEP_CLIMB = 0.75;
/** Flapping fades out between these two pitches. */
const GLIDE_STARTS = -0.1;
const GLIDE_FULL = -0.35;
const CRUISE_SPEED = 14;
const TOP_SPEED = 22;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** 0 at `from`, 1 at `to`, eased at both ends. */
function ease(value: number, from: number, to: number): number {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

export function createPose(): BirdPose {
  return {
    pitch: 0,
    bank: 0,
    innerWing: 0,
    outerWing: 0,
    wingSweep: 0,
    tailYaw: 0,
    tailPitch: 0,
    tailSpread: 1,
    headRoll: 0,
    headYaw: 0,
  };
}

/** Flap phase in radians: 0 = wings up, half a turn = wings down. */
export function advanceFlap(phase: number, motion: BirdMotion, dt: number): number {
  const climb = ease(motion.pitch, 0, STEEP_CLIMB);
  return phase + TAU * (LEVEL_FLAP_HZ + (CLIMB_FLAP_HZ - LEVEL_FLAP_HZ) * climb) * dt;
}

export function poseBird(phase: number, motion: BirdMotion, out: BirdPose): BirdPose {
  const climb = ease(motion.pitch, 0, STEEP_CLIMB);
  const flap = (1 - ease(motion.pitch, GLIDE_STARTS, GLIDE_FULL)) * (1 + 0.35 * climb);
  const fast = ease(motion.speed, CRUISE_SPEED, TOP_SPEED);

  out.pitch = motion.pitch;
  out.bank = clamp(0.45 * motion.turnRate, -MAX_BANK, MAX_BANK);

  // The hand trails the arm by a quarter cycle: straight while pushing down, drooping and folded on the way up.
  const push = Math.sin(phase);
  const recovery = ((1 - push) / 2) ** 2;
  out.innerWing = 0.1 + flap * (0.05 + 0.6 * Math.cos(phase));
  out.outerWing = -0.05 + flap * (0.38 * push - 0.17);
  out.wingSweep = 0.06 + 0.45 * fast + flap * 0.42 * recovery;

  out.tailYaw = 0.42 * out.bank;
  out.tailPitch = 0.14 * climb - 0.03 * flap * Math.cos(phase);
  out.tailSpread = 1 + 0.45 * climb + 0.5 * Math.abs(out.bank) - 0.2 * fast;

  out.headRoll = -0.65 * out.bank;
  out.headYaw = 0.3 * out.bank;
  return out;
}
