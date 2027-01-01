import { describe, expect, it } from 'vitest';
import { createAttack } from '../../sim/attack';
import type { Attack } from '../../sim/street-life';
import { createAimVeil } from './aim-veil';

const STEP = 1 / 60;

/** The veil in every picture of these phases, each with its length in seconds. */
function play(...phases: [Attack['phase'], number][]): number[] {
  const veilAim = createAimVeil();
  return phases.flatMap(([phase, seconds]) =>
    Array.from({ length: Math.round(seconds / STEP) }, () => veilAim({ ...createAttack(), phase }, STEP)),
  );
}

describe('aim veil', () => {
  it('hides the aim once during a swoop and its peck, and shows it once after them', () => {
    const veil = play(['idle', 0.5], ['swoop', 0.5], ['peck', 0.3], ['idle', 1]);
    expect(veil[29]).toBe(0);
    expect(veil.slice(37, 78).every((share) => share === 1)).toBe(true);
    expect(veil.at(-1)).toBe(0);
    // Up, then down: nothing flashes in between.
    const top = veil.indexOf(1);
    for (let i = 1; i < veil.length; i++) {
      const change = veil[i]! - veil[i - 1]!;
      if (i <= top) expect(change).toBeGreaterThanOrEqual(0);
      else expect(change).toBeLessThanOrEqual(0);
      expect(Math.abs(change)).toBeLessThan(0.2);
    }
  });

  it('ignores a beak that snaps without a swoop', () => {
    expect(Math.max(...play(['idle', 0.2], ['peck', 0.3], ['idle', 0.2]))).toBe(0);
  });
});
