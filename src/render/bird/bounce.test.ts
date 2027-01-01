import { describe, expect, it } from 'vitest';
import { createBeat, MAX_HEIGHT, MIN_HEIGHT, readBounce, type Beat } from './bounce';

const at = (bounces: number) => readBounce(bounces, createBeat());

describe('readBounce', () => {
  it('stays within its limits and uses most of them', () => {
    const heights = Array.from({ length: 20000 }, (_, i) => at(i / 200).height);
    expect(Math.max(...heights)).toBeLessThanOrEqual(MAX_HEIGHT);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(MIN_HEIGHT);
    expect(Math.max(...heights)).toBeGreaterThan(MAX_HEIGHT * 0.9);
  });

  it('moves the body without a jump, also from one bounce to the next', () => {
    const step = 1e-4;
    let before = at(0);
    let furthest = 0;
    let turned = 0;
    for (let bounces = step; bounces < 12; bounces += step) {
      const now = at(bounces);
      for (const key of ['height', 'rise', 'tuck', 'whim', 'paddle', 'fright'] as (keyof Beat)[]) {
        furthest = Math.max(furthest, Math.abs(now[key] - before[key]));
      }
      // Whole turns of the stroke look the same.
      turned = Math.max(turned, 1 - Math.cos(now.stroke - before.stroke));
      before = now;
    }
    expect(furthest).toBeLessThan(0.01);
    expect(turned).toBeLessThan(1e-4);
  });

  it('is never quite the same twice, but always the same for the same moment', () => {
    const tops = Array.from({ length: 8 }, (_, bounce) =>
      Math.max(...Array.from({ length: 50 }, (_, i) => at(bounce + i / 50).height)).toFixed(3),
    );
    expect(new Set(tops).size).toBeGreaterThan(5);
    expect(at(7.3)).toEqual(at(7.3));
  });
});
