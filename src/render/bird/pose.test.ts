import { describe, expect, it } from 'vitest';
import { advanceFlap, createPose, MAX_BANK, poseBird, type BirdMotion, type BirdPose } from './pose';

const LEVEL: BirdMotion = { pitch: 0, speed: 14, turnRate: 0 };
const CLIMB: BirdMotion = { pitch: 0.75, speed: 11, turnRate: 0 };
const DIVE: BirdMotion = { pitch: -0.7, speed: 21, turnRate: 0 };

const pose = (phase: number, motion: BirdMotion) => poseBird(phase, motion, createPose());

function strokeDepth(motion: BirdMotion): number {
  const angles = Array.from({ length: 32 }, (_, i) => pose((i / 32) * Math.PI * 2, motion).innerWing);
  return Math.max(...angles) - Math.min(...angles);
}

describe('flapping', () => {
  it('is faster and deeper in a climb than in level flight', () => {
    expect(advanceFlap(0, CLIMB, 0.01)).toBeGreaterThan(advanceFlap(0, LEVEL, 0.01) * 1.3);
    expect(strokeDepth(CLIMB)).toBeGreaterThan(strokeDepth(LEVEL) * 1.2);
  });

  it('does not depend on the frame rate', () => {
    let phase = 0;
    for (let i = 0; i < 10; i++) phase = advanceFlap(phase, LEVEL, 0.01);
    expect(phase).toBeCloseTo(advanceFlap(0, LEVEL, 0.1), 9);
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
