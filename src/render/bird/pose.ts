import type { BirdMode } from '../../sim/flight';
import { BOUNCE_HZ, createBeat, MAX_HEIGHT, readBounce } from './bounce';

/** The part of the bird's state that shapes its pose. */
export interface BirdMotion {
  mode: BirdMode;
  /** Radians, positive nose up. */
  pitch: number;
  /** Metres per second, negative when walking backwards. */
  speed: number;
  /** Radians per second, positive right. */
  turnRate: number;
  /** Seconds until a falling bird lands, otherwise 0. */
  landsIn: number;
}

/** What the motion alone does not tell: how far the repeating movements have got. */
export interface BirdClock {
  /** Radians: 0 = wings up, half a turn = wings down. */
  flap: number;
  /** Bounces in flight; see `readBounce`. */
  bounces: number;
  /** Walking cycles; the right foot leads, the left follows half a cycle later. */
  stride: number;
  /** Seconds since the mode changed. */
  time: number;
  /** Seconds that the current or the last fall takes in all; 0 after a landing on the feet. */
  fall: number;
  /** Somersaults in that fall. */
  turns: number;
}

/** Radians, unless stated otherwise. Wing angles: positive raises the tip; mirrored for the left wing. */
export interface BirdPose {
  pitch: number;
  /** Turns the body in the same way as the pitch, but over several full turns. */
  spin: number;
  /** Positive = right wing down. */
  bank: number;
  /** Metres that the body is raised above its usual place. The feet stay where they are. */
  bodyLift: number;
  innerWing: number;
  /** Raises the right wing and lowers the left one. */
  wingSkew: number;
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
  /** How much longer the head and the neck are, as a share of their usual length. */
  headStretch: number;
  /** 0 = shut, 1 = wide open. */
  beakOpen: number;
  /** Metres that the whole body is in front of its usual place. The feet stay where they are. */
  lunge: number;
  /** 0 = tucked under the tail, 1 = feet at standing height. */
  legExtend: number;
  /** 0 = extended feet turn with the body, 1 = they stand on the ground. */
  planted: number;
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
const CLIMB_FLAP_HZ = 10;
const TAKE_OFF_FLAP_HZ = 9;
const LANDING_FLAP_HZ = 7;
const STEEP_CLIMB = 0.75;
/** Flapping fades out between these two pitches. */
const GLIDE_STARTS = -0.1;
const GLIDE_FULL = -0.42;
const CRUISE_SPEED = 14;
const TOP_SPEED = 22;
/** Usual height of a bounce in level flight, in metres. Together with the dip, the drawn bird stays inside the collision sphere below. */
export const FLIGHT_BOUNCE = 0.14;
/** Raises the bounce in the steepest lean by this many metres, because one wing then reaches far down. */
const LEAN_LIFT = 0.035;
/** The most that the bounce raises a bird of bounciness 1, in metres. */
export const HIGHEST_BOUNCE = FLIGHT_BOUNCE * MAX_HEIGHT + LEAN_LIFT;

/** How far the body is raised while the bird brakes to land. */
const LANDING_PITCH = 0.65;

/** Shortest falls with a somersault, in seconds: about 1.5 m after a hit, and 3 m after a step off an edge. */
const HIT_FALL = 0.33;
const STEP_FALL = 0.5;
/** Seconds for each somersault. */
const TURN_TIME = 0.6;
/** 1 = turns evenly; more = starts faster and slows down towards the landing. */
const SPIN_SLOWING = 1.5;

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
/** Of the bounce after a hard landing, in metres. */
const BOUNCE_HEIGHT = 0.07;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** 0 at `from`, 1 at `to`, eased at both ends. */
function ease(value: number, from: number, to: number): number {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;

export const createClock = (): BirdClock => ({ flap: 0, bounces: 0, stride: 0, time: 0, fall: 0, turns: 0 });

export function createPose(): BirdPose {
  return {
    pitch: 0,
    spin: 0,
    bank: 0,
    bodyLift: 0,
    innerWing: 0,
    wingSkew: 0,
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
    headStretch: 0,
    beakOpen: 0,
    lunge: 0,
    legExtend: 0,
    planted: 0,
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

/** Call when the mode has changed; `from` is the previous one. */
export function restartClock(clock: BirdClock, motion: BirdMotion, from: BirdMode | undefined): void {
  clock.time = 0;
  if (motion.mode === 'falling') {
    clock.fall = motion.landsIn;
    clock.turns = somersaults(clock.fall, from);
  }
  if (motion.mode === 'landing') clock.fall = clock.turns = 0;
  // A take-off begins with a full downstroke.
  if (motion.mode === 'takingOff') clock.flap = 0;
  // Flight begins with the strokes that throw the bird up.
  if (motion.mode === 'flying') clock.bounces = Math.floor(clock.bounces) + 1.1;
}

export function advanceClock(clock: BirdClock, motion: BirdMotion, dt: number): void {
  clock.time += dt;
  if (motion.mode === 'walking') clock.stride += stepsPerSecond(motion.speed) * dt;
  else if (motion.mode === 'takingOff') clock.flap += TAU * TAKE_OFF_FLAP_HZ * dt;
  else if (motion.mode === 'landing') clock.flap += TAU * LANDING_FLAP_HZ * dt;
  else {
    const climb = ease(motion.pitch, 0, STEEP_CLIMB);
    clock.flap += TAU * (LEVEL_FLAP_HZ + (CLIMB_FLAP_HZ - LEVEL_FLAP_HZ) * climb) * dt;
    if (motion.mode === 'flying') clock.bounces += BOUNCE_HZ * dt;
  }
}

/** Depends only on its arguments; `bounciness` is that of the species. Writes into `out`, so that nothing is allocated. */
export function poseBird(clock: BirdClock, motion: BirdMotion, out: BirdPose, bounciness = 1): BirdPose {
  switch (motion.mode) {
    case 'flying':
      return poseFlight(clock, motion, bounciness, out);
    case 'landing':
      return poseLanding(clock.flap, motion, out);
    case 'falling':
      return poseFall(clock, motion, out);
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
  out.wingSkew = 0;
  out.wingFold = 0;
}

function resetGround(out: BirdPose): void {
  out.spin = 0;
  out.planted = 1;
  out.bodyLift = 0;
  out.headPitch = 0;
  out.headForward = 0;
  out.legExtend = 0;
  out.rightFootForward = 0;
  out.rightFootUp = 0;
  out.leftFootForward = 0;
  out.leftFootUp = 0;
}

function poseFlight({ flap: phase, bounces }: BirdClock, motion: BirdMotion, bounciness: number, out: BirdPose): BirdPose {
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

  // Climbing is hard work without a pause, and a diving bird holds still.
  const level = 1 - ease(motion.pitch, GLIDE_STARTS, GLIDE_FULL);
  addBounce(bounces, bounciness * level, 1 - climb, out);
  return out;
}

/** Reused, so that nothing is allocated. */
const beat = createBeat();

/**
 * Adds the bounce to a pose in the air. `weight` fades all of it; `rest` is how much the bird can afford to rest
 * between its bursts of flapping, from 0 to 1.
 */
function addBounce(bounces: number, weight: number, rest: number, out: BirdPose): void {
  readBounce(bounces, beat);
  const { height, rise, stroke, tuck, whim, paddle, fright } = beat;
  const calm = Math.min(weight, 1) * rest;
  // A leaning bird has less time for nonsense.
  const lean = Math.min(Math.abs(out.bank) / MAX_BANK, 1);
  const play = weight * (1 - 0.75 * lean);

  // Bursts of strokes instead of an even beat.
  const { innerWing, outerWing, wingSweep } = out;
  poseWings(stroke, 1.25, out);
  const tucked = 0.85 * tuck * calm;
  out.innerWing = mix(mix(innerWing, out.innerWing, calm), -0.8, tucked);
  out.outerWing = mix(mix(outerWing, out.outerWing, calm), 0, tucked);
  out.wingSweep = mix(wingSweep, out.wingSweep + Math.max(0, wingSweep - 0.5), calm);
  out.wingFold = tucked;
  out.wingSkew = 0.16 * play * (1 - tuck) * Math.sin(stroke / 2) * Math.sign(whim || 1);

  // Nose up while it is thrown up, nose down in the drop.
  const thrown = rise * (0.55 + 0.45 * rest);
  out.bodyLift = weight * (FLIGHT_BOUNCE * height * (0.45 + 0.55 * rest) + LEAN_LIFT * lean);
  out.pitch += 0.38 * play * thrown;
  out.bank += play * rest * (0.3 * whim + 0.14 * paddle);
  // The head tries to stay level, looks around while the bird hangs, and stretches out in the drop.
  out.headPitch -= 0.5 * play * thrown;
  out.headRoll -= play * rest * (0.3 * whim + 0.14 * paddle);
  out.headYaw += 0.8 * play * rest * whim;
  out.headForward = 0.02 * play * (Math.max(0, -rise) - 0.5 * Math.max(0, rise));
  // The tail follows late and brakes the fall.
  out.tailPitch -= 0.45 * play * thrown;
  out.tailYaw += play * rest * (0.3 * whim - 0.3 * paddle);
  out.tailSpread += 0.8 * play * fright;
  // The feet kick with the strokes, and run on in the air while the bird hangs there.
  const run = play * ((1 - tuck) * Math.sin(stroke) + rest * paddle);
  out.legExtend = Math.min(1, play * (0.8 + 0.2 * fright));
  out.planted = 0;
  out.rightFootForward = 0.045 * run;
  out.leftFootForward = -0.045 * run;
  out.rightFootUp = play * (0.005 - 0.02 * rise);
  out.leftFootUp = play * (0.005 - 0.02 * rise);
}

/** Brakes with raised body, spread wings and tail, and reaches for the ground with its feet. */
function poseLanding(phase: number, motion: BirdMotion, out: BirdPose): BirdPose {
  resetGround(out);
  poseWings(phase, 0.75, out);
  out.innerWing += 0.3;
  // The wings push forward against the air.
  out.wingSweep -= 0.2;
  out.pitch = LANDING_PITCH;
  out.bank = clamp(0.2 * motion.turnRate, -MAX_BANK, MAX_BANK);
  out.tailYaw = 0.54 * out.bank;
  // Not down, where it would reach the ground before the feet.
  out.tailPitch = 0.35;
  out.tailSpread = 1.8;
  // The eyes stay on the landing place.
  out.headPitch = -LANDING_PITCH - 0.1;
  out.headRoll = -0.65 * out.bank;
  out.headYaw = 0.39 * out.bank;
  out.legExtend = 1;
  out.rightFootForward = 0.03;
  out.leftFootForward = 0.022;
  return out;
}

/** Full turns in a fall of this length after this mode. A short one is only a stumble, such as a step off a chimney. */
export function somersaults(fall: number, from: BirdMode | undefined): number {
  const shortest = from === 'flying' || from === 'landing' ? HIT_FALL : STEP_FALL;
  return fall < shortest ? 0 : Math.max(1, Math.round(fall / TURN_TIME));
}

/**
 * A harmless tumble: backward somersaults with flailing wings and kicking feet. The turning follows the time that is
 * left, so the bird is upright again exactly when it lands. A short fall is only a stumble.
 */
function poseFall({ time, fall, turns }: BirdClock, motion: BirdMotion, out: BirdPose): BirdPose {
  const left = fall > 0 ? clamp(motion.landsIn / fall, 0, 1) : 0;
  const loose = ease(time, 0, 0.2);
  // Just above the ground the bird notices it: wings up, feet out.
  const brace = 1 - ease(motion.landsIn, 0.03, turns > 0 ? Math.min(0.22, 0.35 * fall) : 0.22);
  const wild = loose * (1 - brace);
  out.spin = TAU * turns * (1 - left ** SPIN_SLOWING);
  out.planted = 0;
  out.pitch = motion.pitch - (turns > 0 ? 0 : 0.35 * wild) + 0.25 * brace;
  out.bank = 0.45 * wild * Math.sin(time * 8.5);
  out.bodyLift = 0;
  out.innerWing = 0.45 + 0.5 * wild * Math.sin(time * 31) + 0.45 * brace;
  out.wingSkew = 0.45 * wild * Math.sin(time * 23);
  out.outerWing = 0.1 - 0.4 * wild * Math.cos(time * 31);
  out.wingSweep = 0.2;
  out.wingFold = 0;
  out.tailYaw = 0.35 * wild * Math.sin(time * 8.5 - 1);
  out.tailPitch = 0.25;
  out.tailSpread = 1.7;
  out.headPitch = 0.3 * wild - 0.25 * brace;
  // The head lags behind the body, as if it did not know what happened.
  out.headRoll = -0.6 * wild * Math.sin(time * 8.5 - 0.9);
  out.headYaw = 0.45 * wild * Math.sin(time * 11);
  out.headForward = 0;
  out.legExtend = 1;
  const kick = Math.sin(time * 27);
  out.rightFootForward = 0.03 * wild * kick + 0.015 * brace;
  out.leftFootForward = -0.03 * wild * kick + 0.015 * brace;
  out.rightFootUp = wild * (0.012 + 0.01 * Math.cos(time * 27));
  out.leftFootUp = wild * (0.012 - 0.01 * Math.cos(time * 27));
  return out;
}

/** Height of a hop between two moments as a share of its top. */
function hop(time: number, from: number, to: number): number {
  const part = clamp((time - from) / (to - from), 0, 1);
  return 4 * part * (1 - part);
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

function poseWalk({ stride, time, fall, turns }: BirdClock, motion: BirdMotion, out: BirdPose): BirdPose {
  const { speed, turnRate } = motion;
  // Turning on the spot also moves the feet, in opposite directions.
  const turning = turnRate * FOOT_SPREAD;
  const moving = ease(Math.abs(speed) + 4 * Math.abs(turning), 0, 0.12);
  // Half a step is as long as the ground moves under a standing foot, so that the foot does not slide.
  const halfStep = STANCE / (2 * stepsPerSecond(speed));
  const right = stride;
  const left = stride + 0.5;
  out.spin = 0;
  out.planted = 1;
  out.legExtend = 1;
  out.rightFootForward = (speed - turning) * halfStep * footForward(right);
  out.leftFootForward = (speed + turning) * halfStep * footForward(left);
  out.rightFootUp = STEP_HEIGHT * moving * footUp(right);
  out.leftFootUp = STEP_HEIGHT * moving * footUp(left);

  // Just after a fall: a squashed landing, a swaying head and an indignant shake of the feathers.
  const squash = Math.exp(-time * 9) * Math.cos(time * 16);
  const impact = fall > 0 ? (turns > 0 ? 0.5 : 0.25) + 0.5 * ease(fall, 0.3, 0.8) : 0;
  const dazed = (fall > 0 ? 0.5 + 0.5 * impact : 0) * (1 - ease(time, 0.5, 1.5)) * (1 - 0.6 * moving);
  const shake = ease(time, 1.4, 1.55) * (1 - ease(time, 1.75, 2)) * Math.sin(time * 62);
  const resting = (1 - moving) * ease(time, 2, 2.6);

  // The landing throws the bird up again, head over, and then once more a little. After a short fall it only trips.
  const thrown = impact * hop(time, 0.07, 0.36);
  const bounceUp = BOUNCE_HEIGHT * (thrown + 0.25 * impact * hop(time, 0.36, 0.52));
  out.rightFootUp += bounceUp;
  out.leftFootUp += bounceUp;

  // The weight rests on the standing foot.
  const sway = Math.sin(stride * TAU);
  const bounce = Math.cos(stride * 2 * TAU);
  const breath = Math.sin(time * 2.6);
  const hurry = clamp(speed, 0, 1);
  out.pitch = motion.pitch + STAND_PITCH - 0.12 * hurry + 0.02 * resting * breath - 0.55 * thrown;
  out.bank = WADDLE * moving * sway + 0.1 * shake + 0.35 * thrown;
  out.bodyLift = bounceUp - 0.016 * squash - 0.0025 * moving * bounce + 0.0008 * resting * breath;
  out.innerWing = -0.95 + 0.22 * Math.abs(shake) + 0.25 * squash + 1.3 * thrown;
  out.wingSkew = 0;
  out.outerWing = 0;
  out.wingSweep = 0;
  out.wingFold = 1 - 0.1 * Math.abs(shake) - 0.7 * thrown;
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
