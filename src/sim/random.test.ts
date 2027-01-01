import { describe, expect, it } from 'vitest';
import { nextRandom } from './random';

const draw = (seed: number, count: number) => {
  const state = { seed };
  return Array.from({ length: count }, () => nextRandom(state));
};

describe('nextRandom', () => {
  it('repeats the sequence of a seed and differs between seeds', () => {
    expect(draw(7, 20)).toEqual(draw(7, 20));
    expect(draw(7, 20)).not.toEqual(draw(8, 20));
  });

  it('continues from a saved state', () => {
    const state = { seed: 7 };
    nextRandom(state);
    const saved = JSON.parse(JSON.stringify(state)) as typeof state;
    expect(nextRandom(saved)).toBe(nextRandom(state));
  });

  it.each([0, 1, 2 ** 32 - 1])('spreads evenly over [0, 1) from seed %i', (seed) => {
    const values = draw(seed, 10_000);
    const tenths = Array.from({ length: 10 }, () => 0);
    for (const value of values) tenths[Math.floor(value * 10)]! += 1;
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    for (const count of tenths) expect(Math.abs(count - 1000)).toBeLessThan(150);
  });
});
