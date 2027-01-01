import { describe, expect, it } from 'vitest';
import { stepBird } from '../../sim/bird';
import type { Building } from '../../sim/city';
import { STAND_HEIGHT, START, type BirdMode, type BirdState } from '../../sim/flight';
import { advanceClock, createClock, createPose, MAX_BANK, poseBird, restartClock, somersaults, type BirdMotion, type BirdPose } from './pose';

const LEVEL: BirdMotion = { mode: 'flying', pitch: 0, speed: 14, turnRate: 0, landsIn: 0 };
const CLIMB: BirdMotion = { ...LEVEL, pitch: 0.75, speed: 11 };
const DIVE: BirdMotion = { ...LEVEL, pitch: -0.7, speed: 21 };

const STANDING: BirdMotion = { mode: 'walking', pitch: 0, speed: 0, turnRate: 0, landsIn: 0 };

const pose = (flap: number, motion: BirdMotion) => poseBird({ ...createClock(), flap }, motion, createPose());

/** Flap phase after flying like this for `dt`, in `steps` frames. */
function flapAfter(motion: BirdMotion, dt: number, steps = 1): number {
  const clock = createClock();
  for (let i = 0; i < steps; i++) advanceClock(clock, motion, dt / steps);
  return clock.flap;
}

/** How often the wings swing down through the middle in ten seconds. */
function strokes(motion: BirdMotion): number {
  const clock = createClock();
  const now = createPose();
  let count = 0;
  for (let i = 0; i < 2400; i++) {
    const before = poseBird(clock, motion, now).innerWing;
    advanceClock(clock, motion, 1 / 240);
    if (before > 0.1 && poseBird(clock, motion, now).innerWing <= 0.1) count++;
  }
  return count;
}

describe('flapping', () => {
  it('is frantic in a climb, comes in bursts in level flight and stops in a dive', () => {
    expect(flapAfter(CLIMB, 0.01)).toBeGreaterThan(flapAfter(LEVEL, 0.01) * 1.3);
    expect(strokes(CLIMB)).toBeGreaterThan(strokes(LEVEL) * 1.5);
    expect(strokes(LEVEL)).toBeGreaterThan(30);
    expect(strokes(DIVE)).toBe(0);
  });

  it('does not depend on the frame rate', () => {
    expect(flapAfter(LEVEL, 0.1, 10)).toBeCloseTo(flapAfter(LEVEL, 0.1), 9);
  });

  it('folds the hand on the upstroke and extends it on the downstroke', () => {
    const down = pose(Math.PI / 2, CLIMB);
    const up = pose((Math.PI * 3) / 2, CLIMB);
    expect(down.outerWing).toBeGreaterThan(up.outerWing + 0.4);
    expect(up.wingSweep).toBeGreaterThan(down.wingSweep + 0.2);
  });

  it('stops in a steep descent, with the wings swept back', () => {
    expect(pose(0, DIVE)).toEqual(pose(2, DIVE));
    expect(pose(0, DIVE).wingSweep).toBeGreaterThan(pose(Math.PI / 2, LEVEL).wingSweep);
  });

  it('fades into the glide without jumps', () => {
    const jumps: string[] = [];
    for (let bounces = 0; bounces < 3; bounces += 0.13) {
      const at = (pitch: number) => poseBird({ ...createClock(), bounces }, { ...LEVEL, pitch }, createPose());
      for (let pitch = 0.8; pitch > -0.8; pitch -= 0.01) {
        const a = at(pitch);
        const b = at(pitch - 0.01);
        for (const key of Object.keys(a) as (keyof BirdPose)[]) {
          if (!(Math.abs(a[key] - b[key]) < 0.05)) jumps.push(`${key} at ${bounces}, ${pitch}: from ${a[key]} to ${b[key]}`);
        }
      }
    }
    expect(jumps).toEqual([]);
  });
});

describe('bouncing', () => {
  const at = (bounces: number, motion: BirdMotion, bounciness?: number) => poseBird({ ...createClock(), bounces }, motion, createPose(), bounciness);
  const moments = Array.from({ length: 2000 }, (_, i) => i / 100);
  const lifts = (motion: BirdMotion, bounciness?: number) => moments.map((bounces) => at(bounces, motion, bounciness).bodyLift);

  it('throws the bird up in level flight and hardly lets it dip', () => {
    expect(Math.max(...lifts(LEVEL))).toBeGreaterThan(0.12);
    expect(Math.max(...lifts(LEVEL))).toBeLessThan(0.17);
    expect(Math.min(...lifts(LEVEL))).toBeGreaterThan(-0.05);
  });

  it('is smaller in a climb, without tucked wings, and absent in a dive', () => {
    expect(Math.max(...lifts(CLIMB))).toBeLessThan(Math.max(...lifts(LEVEL)) * 0.6);
    expect(Math.max(...moments.map((bounces) => at(bounces, LEVEL).wingFold))).toBeGreaterThan(0.8);
    expect(Math.max(...moments.map((bounces) => at(bounces, CLIMB).wingFold))).toBeLessThan(0.1);
    for (const bounces of moments) {
      expect(at(bounces, DIVE).bodyLift).toBeCloseTo(0, 9);
      expect(at(bounces, DIVE).legExtend).toBeCloseTo(0, 9);
    }
  });

  it('keeps leaning into a turn', () => {
    for (const bounces of moments) expect(at(bounces, { ...LEVEL, turnRate: 1.2 }).bank).toBeGreaterThan(0.15);
  });

  it('follows the bounciness of the species', () => {
    for (const lift of lifts(LEVEL, 0)) expect(lift).toBeCloseTo(0, 9);
    expect(Math.max(...lifts(LEVEL, 0.5))).toBeCloseTo(Math.max(...lifts(LEVEL)) / 2, 9);
  });
});

describe('turning', () => {
  const right = pose(1, { ...LEVEL, turnRate: 1.2 });
  const left = pose(1, { ...LEVEL, turnRate: -1.2 });

  it('leans and steers into the turn, mirrored for left and right', () => {
    expect(right.bank).toBeGreaterThan(0.3);
    expect(right.tailYaw).toBeGreaterThan(0);
    for (const key of ['bank', 'tailYaw', 'headRoll', 'headYaw'] as const) {
      expect(left[key]).toBeCloseTo(-right[key], 9);
    }
  });

  it('keeps the head closer to level than the body', () => {
    expect(Math.abs(right.bank + right.headRoll)).toBeLessThan(right.bank * 0.5);
  });

  it('limits the bank', () => {
    expect(pose(0, { ...LEVEL, turnRate: 50 }).bank).toBe(MAX_BANK);
    expect(pose(0, { ...LEVEL, turnRate: -50 }).bank).toBe(-MAX_BANK);
  });
});

describe('falling in the game', () => {
  const house: Building = { x: 0, z: 0, width: 10, depth: 10, height: 10 };
  const chimney: Building = { x: 0, z: 0, width: 1, depth: 1, height: 12.2 };
  /** Somersaults in the first fall of a bird that starts like this. */
  function firstFall(from: Partial<BirdState>, climb = 0): number {
    let bird: BirdState = { ...START, x: 0, ...from };
    for (let i = 0; i < 600; i++) {
      const { mode } = bird;
      bird = stepBird(bird, { turn: 0, climb, takeOff: false }, 1 / 60, [house, chimney]);
      if (bird.mode === 'falling') return somersaults(bird.landsIn, mode);
    }
    throw new Error('The bird did not fall.');
  }

  it('has a somersault after a hit low over the street', () => {
    for (const y of [1.5, 2, 3]) expect(firstFall({ y, z: 8 })).toBe(1);
  });

  it('is a stumble after touching a roof or the top of a chimney and after a step off a chimney', () => {
    expect(firstFall({ y: 10.3, z: 4.5, pitch: -0.75, speed: 22 }, -1)).toBe(0);
    expect(firstFall({ y: 12.5, z: 0.3, pitch: -0.75, speed: 22 }, -1)).toBe(0);
    expect(firstFall({ mode: 'walking', speed: 0, y: chimney.height + STAND_HEIGHT, z: 0 }, 1)).toBe(0);
  });
});

describe('falling', () => {
  const FULL_TURN = Math.PI * 2;
  const spinAt = (fall: number, landsIn: number) =>
    poseBird({ ...createClock(), fall, turns: somersaults(fall, 'flying'), time: fall - landsIn }, { ...LEVEL, mode: 'falling', speed: 0, landsIn }, createPose()).spin;

  it('turns more often in a longer fall, and not at all in a very short one', () => {
    const turns = (seconds: number[], from: BirdMode) => seconds.map((fall) => somersaults(fall, from));
    expect(turns([0.1, 0.3, 0.4, 0.8, 1.35, 1.8], 'flying')).toEqual([0, 0, 1, 1, 2, 3]);
    expect(turns([0.1, 0.3, 0.4, 0.8, 1.35, 1.8], 'walking')).toEqual([0, 0, 0, 1, 2, 3]);
    expect(spinAt(0.3, 0.1)).toBe(0);
  });

  it('starts to turn at once, never turns back and ends upright after a fall of any length', () => {
    for (let fall = 0.34; fall < 5; fall += 0.07) {
      expect(spinAt(fall, fall)).toBeCloseTo(0);
      expect(spinAt(fall, fall - 0.15)).toBeGreaterThan(FULL_TURN / 8);
      for (let left = fall; left > 0.01; left -= 0.01) expect(spinAt(fall, left - 0.01)).toBeGreaterThan(spinAt(fall, left));
      // In the last step before the landing only a few degrees are missing.
      expect(spinAt(fall, 1 / 60)).toBeGreaterThan(somersaults(fall, 'flying') * FULL_TURN - 0.08);
      expect(spinAt(fall, 0)).toBeCloseTo(somersaults(fall, 'flying') * FULL_TURN);
    }
  });
});

describe('landing', () => {
  const LANDING: BirdMotion = { ...STANDING, mode: 'landing', pitch: -0.4, speed: 4 };

  it('raises the body, spreads the wings and puts the feet forward', () => {
    for (let flap = 0; flap < 2 * Math.PI; flap += 0.3) {
      const landing = pose(flap, LANDING);
      expect(landing.pitch).toBeGreaterThan(0.5);
      expect(landing.wingFold).toBe(0);
      expect(landing.legExtend).toBe(1);
      expect(Math.min(landing.rightFootForward, landing.leftFootForward)).toBeGreaterThan(0.01);
    }
  });

  it('leaves the bird steady on its feet, also after an earlier fall', () => {
    const clock = { ...createClock(), fall: 1.2, turns: 2 };
    restartClock(clock, LANDING, 'flying');
    restartClock(clock, STANDING, 'landing');
    const highest = (fall: number) => {
      let most = 0;
      for (let time = 0; time < 1.3; time += 0.02) {
        most = Math.max(most, Math.abs(poseBird({ ...clock, fall: fall || clock.fall, time }, STANDING, createPose()).headRoll));
      }
      return most;
    };
    expect(highest(0)).toBeCloseTo(0);
    expect(highest(1.2)).toBeGreaterThan(0.2);
  });
});

describe('walking', () => {
  const FRAME = 1 / 240;
  /** Follows both feet for two seconds and reports how a standing foot moves over the ground, in m/s. */
  function slide(motion: BirdMotion): number {
    const clock = { ...createClock(), time: 5 };
    const now = createPose();
    const before = poseBird(clock, motion, createPose());
    let worst = 0;
    for (let i = 0; i < 480; i++) {
      advanceClock(clock, motion, FRAME);
      poseBird(clock, motion, now);
      for (const side of ['right', 'left'] as const) {
        if (now[`${side}FootUp`] > 0 || before[`${side}FootUp`] > 0) continue;
        const forward = now[`${side}FootForward`] - before[`${side}FootForward`];
        // Skips the single frame in which a foot has both landed and started to slide back.
        if (Math.sign(forward) === Math.sign(motion.speed)) continue;
        worst = Math.max(worst, Math.abs(forward / FRAME + motion.speed));
      }
      Object.assign(before, now);
    }
    return worst;
  }

  it('keeps a standing foot in its place, forward and back', () => {
    expect(slide({ ...STANDING, speed: 1 })).toBeLessThan(0.01);
    expect(slide({ ...STANDING, speed: -0.4 })).toBeLessThan(0.01);
  });

  it('lifts the feet in turn, also when turning on the spot, and rests when standing', () => {
    const lifts = (motion: BirdMotion) => {
      const right = poseBird({ ...createClock(), stride: 0.75, time: 5 }, motion, createPose());
      const left = poseBird({ ...createClock(), stride: 0.25, time: 5 }, motion, createPose());
      return [right.rightFootUp, right.leftFootUp, left.rightFootUp, left.leftFootUp].map((up) => up > 0.005);
    };
    expect(lifts({ ...STANDING, speed: 1 })).toEqual([true, false, false, true]);
    expect(lifts({ ...STANDING, turnRate: 2.5 })).toEqual([true, false, false, true]);
    expect(lifts(STANDING)).toEqual([false, false, false, false]);
  });

  it('waddles but does not lean into a turn', () => {
    const lean = (turnRate: number) => poseBird({ ...createClock(), time: 5 }, { ...STANDING, turnRate }, createPose()).bank;
    expect(lean(2.5)).toBeCloseTo(0, 6);
    const waddle = (stride: number) => poseBird({ ...createClock(), stride, time: 5 }, { ...STANDING, speed: 1 }, createPose());
    expect(waddle(0.25).bank).toBeCloseTo(-waddle(0.75).bank, 6);
    expect(waddle(0.25).bank).toBeGreaterThan(0.1);
  });
});
