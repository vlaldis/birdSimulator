import { describe, expect, it } from 'vitest';
import { stepFlight } from './flight';

const start = { x: 0, y: 20, z: 0, yaw: 0 };

describe('stepFlight', () => {
  it('flies forward without input', () => {
    const bird = stepFlight(start, { turn: 0, climb: 0 }, 1);
    expect(bird.z).toBeLessThan(0);
    expect(bird.x).toBeCloseTo(0);
    expect(bird.y).toBe(20);
  });

  it('turns right towards +X', () => {
    expect(stepFlight(start, { turn: 1, climb: 0 }, 0.5).x).toBeGreaterThan(0);
  });

  it('never sinks below the ground', () => {
    expect(stepFlight(start, { turn: 0, climb: -1 }, 100).y).toBeGreaterThan(0);
  });

  it('limits out-of-range input', () => {
    expect(stepFlight(start, { turn: 0, climb: 9 }, 1)).toEqual(stepFlight(start, { turn: 0, climb: 1 }, 1));
  });
});
