import type { BirdMode } from '../../sim/flight';

/** The part of the bird's state that shapes its pose. */
export interface BirdMotion {
  mode: BirdMode;
  /** Radians, positive nose up. */
  pitch: number;
  /** Metres per second, negative when walking backwards. */
  speed: number;
  /** Radians per second, positive right. */
  turnRate: number;
}

/** What the motion alone does not tell: how far the repeating movements have got. */
export interface BirdClock {
  /** Radians: 0 = wings up, half a turn = wings down. */
  flap: number;
  /** Walking cycles; the right foot leads, the left follows half a cycle later. */
  stride: number;
  /** Seconds since the mode changed. */
  time: number;
}

/** Radians, unless stated otherwise. Wing angles: positive raises the tip; mirrored for the left wing. */
export interface BirdPose {
  pitch: number;
  /** Positive = right wing down. */
  bank: number;
  /** Metres that the body is raised above its usual place. The feet stay where they are. */
  bodyLift: number;
  innerWing: number;
  /** Relative to the inner wing. */
  outerWing: number;
  /** Positive moves the wing back. */
  wingSweep: number;
  /** 0 = spread, 1 = folded along the back. */
  wingFold: number;
  /** Positive = tail tip to the right. */
  tailYaw: number;
  /** Positive = tail tip up. */
  tailPitch: number;
  /** Width scale, 1 = normal. */
  tailSpread: number;
  /** Relative to the body, positive = nose up. */
  headPitch: number;
  /** Relative to the body, positive = right side down. */
  headRoll: number;
  /** Positive = looking right. */
  headYaw: number;
  /** Metres that the head is pushed forward. */
  headForward: number;
  /** 0 = tucked under the tail, 1 = feet at standing height. */
  legExtend: number;
  /** Metres from the place where the foot stands: forward and up. */
  rightFootForward: number;
  rightFootUp: number;
  leftFootForward: number;
  leftFootUp: number;
}

export const MAX_BANK = 0.7;
/** From the middle of the body to a standing foot, in metres. */
export const FOOT_SPREAD = 0.026;

const TAU = Math.PI * 2;
const LEVEL_FLAP_HZ = 5;
const CLIMB_FLAP_HZ = 8;
const TAKE_OFF_FLAP_HZ = 9;
const STEEP_CLIMB = 0.75;
/** Flapping fades out between these two pitches. */
const GLIDE_STARTS = -0.1;
const GLIDE_FULL = -0.35;
const CRUISE_SPEED = 14;
const TOP_SPEED = 22;

/** How far a standing bird holds its chest up. */
const STAND_PITCH = 0.38;
/** Walking cycles per second at a crawl, and how many more at 1 m/s. */
const SLOW_STEPS = 3;
const MORE_STEPS = 4;
/** Share of the cycle that a foot stands on the ground. */
const STANCE = 0.5;
const STEP_HEIGHT = 0.013;
/** How far the body rolls from side to side while walking. */
const WADDLE = 0.24;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** 0 at `from`, 1 at `to`, eased at both ends. */
function ease(value: number, from: number, to: number): number {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

export const createClock = (): BirdClock => ({ flap: 0, stride: 0, time: 0 });

export function createPose(): BirdPose {
  return {
    pitch: 0,
    bank: 0,
    bodyLift: 0,
    innerWing: 0,
    outerWing: 0,
    wingSweep: 0,
    wingFold: 0,
    tailYaw: 0,
    tailPitch: 0,
    tailSpread: 1,
    headPitch: 0,
    headRoll: 0,
    headYaw: 0,
    headForward: 0,
    legExtend: 0,
    rightFootForward: 0,
    rightFootUp: 0,
    leftFootForward: 0,
    leftFootUp: 0,
  };
}

const POSE_KEYS = Object.keys(createPose()) as (keyof BirdPose)[];

/** Writes the pose between `from` (at 0) and `to` (at 1) into `out`, which may be one of them. */
export function blendPose(from: BirdPose, to: BirdPose, amount: number, out: BirdPose): BirdPose {
  for (const key of POSE_KEYS) out[key] = from[key] + (to[key] - from[key]) * amount;
  return out;
}

const stepsPerSecond = (speed: number) => SLOW_STEPS + MORE_STEPS * Math.min(Math.abs(speed), 1);

export function advanceClock(clock: BirdClock, motion: BirdMotion, dt: number): void {
  clock.time += dt;
  if (motion.mode === 'walking') clock.stride += stepsPerSecond(motion.speed) * dt;
  else if (motion.mode === 'takingOff') clock.flap += TAU * TAKE_OFF_FLAP_HZ * dt;
  else {
    const climb = ease(motion.pitch, 0, STEEP_CLIMB);
    clock.flap += TAU * (LEVEL_FLAP_HZ + (CLIMB_FLAP_HZ - LEVEL_FLAP_HZ) * climb) * dt;
  }
}

/** Depends only on its arguments. Writes into `out`, so that nothing is allocated. */
export function poseBird(clock: BirdClock, motion: BirdMotion, out: BirdPose): BirdPose {
  switch (motion.mode) {
    case 'flying':
      return poseFlight(clock.flap, motion, out);
    case 'falling':
      return poseFall(clock.time, motion, out);
    case 'walking':
      return poseWalk(clock, motion, out);
    case 'takingOff':
      return poseTakeOff(clock, motion, out);
  }
}

function poseWings(phase: number, strength: number, out: BirdPose): void {
  // The hand trails the arm by a quarter cycle: straight while pushing down, drooping and folded on the way up.
  const push = Math.sin(phase);
  const recovery = ((1 - push) / 2) ** 2;
  out.innerWing = 0.1 + strength * (0.05 + 0.6 * Math.cos(phase));
  out.outerWing = -0.05 + strength * (0.38 * push - 0.17);
  out.wingSweep = 0.06 + strength * 0.42 * recovery;
  out.wingFold = 0;
}

function resetGround(out: BirdPose): void {
  out.bodyLift = 0;
  out.headPitch = 0;
  out.headForward = 0;
  out.legExtend = 0;
  out.rightFootForward = 0;
  out.rightFootUp = 0;
  out.leftFootForward = 0;
  out.leftFootUp = 0;
}

function poseFlight(phase: number, motion: BirdMotion, out: BirdPose): BirdPose {
  const climb = ease(motion.pitch, 0, STEEP_CLIMB);
  const flap = (1 - ease(motion.pitch, GLIDE_STARTS, GLIDE_FULL)) * (1 + 0.35 * climb);
  const fast = ease(motion.speed, CRUISE_SPEED, TOP_SPEED);
  resetGround(out);
  poseWings(phase, flap, out);
  out.wingSweep += 0.45 * fast;

  out.pitch = motion.pitch;
  out.bank = clamp(0.35 * motion.turnRate, -MAX_BANK, MAX_BANK);

  out.tailYaw = 0.54 * out.bank;
  out.tailPitch = 0.14 * climb - 0.03 * flap * Math.cos(phase);
  out.tailSpread = 1 + 0.45 * climb + 0.64 * Math.abs(out.bank) - 0.2 * fast;

  out.headRoll = -0.65 * out.bank;
  out.headYaw = 0.39 * out.bank;
  return out;
}

/** A dazed, harmless tumble: rocking from side to side with loose wings and paddling feet. */
function poseFall(time: number, motion: BirdMotion, out: BirdPose): BirdPose {
  const loose = ease(time, 0, 0.35);
  const rock = Math.sin(time * 8.5);
  const flutter = Math.sin(time * 19);
  out.pitch = motion.pitch - 0.45 * loose + 0.15 * Math.sin(time * 6);
  out.bank = 0.6 * loose * rock;
  out.bodyLift = 0;
  out.innerWing = 0.75 + 0.14 * flutter;
  out.outerWing = 0.25 - 0.22 * Math.cos(time * 19);
  out.wingSweep = 0.35;
  out.wingFold = 0;
  out.tailYaw = 0.35 * loose * Math.sin(time * 8.5 - 1);
  out.tailPitch = 0.25;
  out.tailSpread = 1.7;
  out.headPitch = 0.3 * loose;
  // The head lags behind the body, as if it did not know what happened.
  out.headRoll = -0.6 * loose * Math.sin(time * 8.5 - 0.9);
  out.headYaw = 0.45 * loose * Math.sin(time * 5.3);
  out.headForward = 0;
  out.legExtend = 1;
  out.rightFootForward = 0.02 * Math.sin(time * 15);
  out.leftFootForward = -out.rightFootForward;
  out.rightFootUp = 0.012 + 0.008 * Math.cos(time * 15);
  out.leftFootUp = 0.012 - 0.008 * Math.cos(time * 15);
  return out;
}

/** Forward position of a foot in units of half its step: slides back evenly on the ground, then swings forward. */
function footForward(cycle: number): number {
  const part = cycle - Math.floor(cycle);
  return part < STANCE ? 1 - (2 * part) / STANCE : -Math.cos((Math.PI * (part - STANCE)) / (1 - STANCE));
}

function footUp(cycle: number): number {
  const part = cycle - Math.floor(cycle);
  return part < STANCE ? 0 : Math.sin((Math.PI * (part - STANCE)) / (1 - STANCE));
}

function poseWalk({ stride, time }: BirdClock, motion: BirdMotion, out: BirdPose): BirdPose {
  const { speed, turnRate } = motion;
  // Turning on the spot also moves the feet, in opposite directions.
  const turning = turnRate * FOOT_SPREAD;
  const moving = ease(Math.abs(speed) + 4 * Math.abs(turning), 0, 0.12);
  // Half a step is as long as the ground moves under a standing foot, so that the foot does not slide.
  const halfStep = STANCE / (2 * stepsPerSecond(speed));
  const right = stride;
  const left = stride + 0.5;
  out.legExtend = 1;
  out.rightFootForward = (speed - turning) * halfStep * footForward(right);
  out.leftFootForward = (speed + turning) * halfStep * footForward(left);
  out.rightFootUp = STEP_HEIGHT * moving * footUp(right);
  out.leftFootUp = STEP_HEIGHT * moving * footUp(left);

  // Just after a fall: a squashed landing, a swaying head and an indignant shake of the feathers.
  const squash = Math.exp(-time * 9) * Math.cos(time * 16);
  const dazed = (1 - ease(time, 0.5, 1.5)) * (1 - 0.6 * moving);
  const shake = ease(time, 1.4, 1.55) * (1 - ease(time, 1.75, 2)) * Math.sin(time * 62);
  const resting = (1 - moving) * ease(time, 2, 2.6);

  // The weight rests on the standing foot.
  const sway = Math.sin(stride * TAU);
  const bounce = Math.cos(stride * 2 * TAU);
  const breath = Math.sin(time * 2.6);
  const hurry = clamp(speed, 0, 1);
  out.pitch = motion.pitch + STAND_PITCH - 0.12 * hurry + 0.02 * resting * breath;
  out.bank = WADDLE * moving * sway + 0.1 * shake;
  out.bodyLift = -0.016 * squash - 0.0025 * moving * bounce + 0.0008 * resting * breath;
  out.innerWing = -0.95 + 0.22 * Math.abs(shake) + 0.25 * squash;
  out.outerWing = 0;
  out.wingSweep = 0;
  out.wingFold = 1 - 0.1 * Math.abs(shake);
  out.tailYaw = -0.13 * moving * sway + 0.2 * shake;
  out.tailPitch = 0.2 + 0.03 * moving * bounce;
  out.tailSpread = 0.8 + 0.5 * Math.abs(shake);

  // The head stays level and nods with every step. A resting bird looks around in quick turns.
  const nod = Math.sin(stride * 2 * TAU);
  const look = Math.sin(time * 0.9) + Math.sin(time * 1.7);
  out.headPitch = -out.pitch + 0.1 * moving * nod - 0.12 * dazed;
  out.headForward = 0.008 * moving * nod;
  out.headRoll = -out.bank + 0.42 * dazed * Math.sin(time * 9) + 0.22 * resting * ease(look, 1.1, 1.5);
  out.headYaw =
    0.16 * clamp(turnRate, -2.5, 2.5) +
    0.45 * dazed * Math.sin(time * 9 + 1.2) +
    0.4 * shake +
    0.7 * resting * (ease(look, 0.3, 0.6) - ease(-look, 0.3, 0.6));
  return out;
}

/** An indignant hop: chest up, the strongest flapping and dangling feet. */
function poseTakeOff({ flap, time }: BirdClock, motion: BirdMotion, out: BirdPose): BirdPose {
  resetGround(out);
  poseWings(flap, 1.55, out);
  out.pitch = motion.pitch + 0.3;
  out.bank = 0;
  out.tailYaw = 0;
  out.tailPitch = 0.1 - 0.1 * Math.cos(flap);
  out.tailSpread = 1.8;
  out.headPitch = -0.6 * out.pitch;
  out.headRoll = 0;
  out.headYaw = 0.3 * Math.sin(time * 24);
  out.legExtend = 1;
  const kick = Math.sin(time * 20);
  out.rightFootForward = -0.012 + 0.012 * kick;
  out.leftFootForward = -0.012 - 0.012 * kick;
  out.rightFootUp = 0.006 + 0.006 * kick;
  out.leftFootUp = 0.006 - 0.006 * kick;
  return out;
}
