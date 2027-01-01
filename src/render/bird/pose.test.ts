import { describe, expect, it } from 'vitest';
import { advanceClock, createClock, createPose, MAX_BANK, poseBird, somersaults, type BirdMotion, type BirdPose } from './pose';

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

function strokeDepth(motion: BirdMotion): number {
  const angles = Array.from({ length: 32 }, (_, i) => pose((i / 32) * Math.PI * 2, motion).innerWing);
  return Math.max(...angles) - Math.min(...angles);
}

describe('flapping', () => {
  it('is faster and deeper in a climb than in level flight', () => {
    expect(flapAfter(CLIMB, 0.01)).toBeGreaterThan(flapAfter(LEVEL, 0.01) * 1.3);
    expect(strokeDepth(CLIMB)).toBeGreaterThan(strokeDepth(LEVEL) * 1.2);
  });

  it('does not depend on the frame rate', () => {
    expect(flapAfter(LEVEL, 0.1, 10)).toBeCloseTo(flapAfter(LEVEL, 0.1), 9);
  });

  it('folds the hand on the upstroke and extends it on the downstroke', () => {
    const down = pose(Math.PI / 2, LEVEL);
    const up = pose((Math.PI * 3) / 2, LEVEL);
    expect(down.outerWing).toBeGreaterThan(up.outerWing + 0.4);
    expect(up.wingSweep).toBeGreaterThan(down.wingSweep + 0.2);
  });

  it('stops in a steep descent, with the wings swept back', () => {
    expect(pose(0, DIVE)).toEqual(pose(2, DIVE));
    expect(pose(0, DIVE).wingSweep).toBeGreaterThan(pose(Math.PI / 2, LEVEL).wingSweep);
  });

  it('fades into the glide without jumps', () => {
    for (let pitch = 0.8; pitch > -0.8; pitch -= 0.01) {
      const a = pose(0, { ...LEVEL, pitch });
      const b = pose(0, { ...LEVEL, pitch: pitch - 0.01 });
      for (const key of Object.keys(a) as (keyof BirdPose)[]) {
        expect(Math.abs(a[key] - b[key])).toBeLessThan(0.05);
      }
    }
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

describe('falling', () => {
  const FULL_TURN = Math.PI * 2;
  const spinAt = (fall: number, landsIn: number) =>
    poseBird({ ...createClock(), fall, time: fall - landsIn }, { ...LEVEL, mode: 'falling', speed: 0, landsIn }, createPose()).spin;

  it('turns more often in a longer fall, and not at all in a very short one', () => {
    expect([0.1, 0.35, 0.49].map(somersaults)).toEqual([0, 0, 0]);
    expect([0.5, 0.8, 1.35, 1.8].map(somersaults)).toEqual([1, 1, 2, 3]);
    expect(spinAt(0.3, 0.1)).toBe(0);
  });

  it('starts to turn at once, never turns back and ends upright after a fall of any length', () => {
    for (let fall = 0.5; fall < 5; fall += 0.07) {
      expect(spinAt(fall, fall)).toBeCloseTo(0);
      expect(spinAt(fall, fall - 0.15)).toBeGreaterThan(FULL_TURN / 8);
      for (let left = fall; left > 0.01; left -= 0.01) expect(spinAt(fall, left - 0.01)).toBeGreaterThan(spinAt(fall, left));
      // In the last step before the landing only a few degrees are missing.
      expect(spinAt(fall, 1 / 60)).toBeGreaterThan(somersaults(fall) * FULL_TURN - 0.06);
      expect(spinAt(fall, 0)).toBeCloseTo(somersaults(fall) * FULL_TURN);
    }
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
