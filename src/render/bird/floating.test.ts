import { describe, expect, it } from 'vitest';
import { STAND_HEIGHT, START, type BirdState } from '../../sim/flight';
import { createFloating } from './floating';

const pond = { x: 0, z: 0, width: 10, depth: 10, height: -3, water: true as const };
const deck = { x: 0, z: 0, width: 4, depth: 10, height: 0, base: -0.5 };
const at = (x: number, height: number, mode: BirdState['mode'] = 'walking'): BirdState => ({ ...START, mode, x, y: height + STAND_HEIGHT, z: 0 });

describe('createFloating', () => {
  const after = (seconds: number, bird: BirdState, update = createFloating([pond, deck])) => {
    let lowest = Infinity;
    let highest = -Infinity;
    for (let time = 0; time < seconds; time += 1 / 60) {
      const { lift } = update(bird, 1 / 60);
      if (time < 1) continue;
      lowest = Math.min(lowest, lift);
      highest = Math.max(highest, lift);
    }
    return { lowest, highest };
  };

  it('lets a bird bob on the water, always partly in it', () => {
    const { lowest, highest } = after(6, at(4, -3));
    expect(highest).toBeLessThan(-0.02);
    expect(lowest).toBeGreaterThan(-STAND_HEIGHT);
    expect(highest - lowest).toBeGreaterThan(0.01);
    expect(after(6, at(0, -3)).highest).toBeLessThan(-0.02);
  });

  it('leaves a bird alone that stands on land or on a bridge, or flies', () => {
    for (const bird of [at(20, 0), at(0, 0), at(4, -3, 'flying'), at(4, -2)]) {
      const { lowest, highest } = after(3, bird);
      expect([lowest, highest].map(Math.abs)).toEqual([0, 0]);
    }
  });
});
