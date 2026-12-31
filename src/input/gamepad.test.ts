import { describe, expect, it } from 'vitest';
import { createGamepad, readPads, type Pad } from './gamepad';

const pad = (x: number, y: number, connected = true): Pad => ({ connected, axes: [x, y, 0, 0] });
const CENTRED = { turn: 0, climb: 0 };

describe('readPads', () => {
  it('ignores a stick inside the dead zone', () => {
    expect(readPads([pad(0, 0)])).toEqual(CENTRED);
    expect(readPads([pad(0.15, 0)])).toEqual(CENTRED);
    // Each axis alone counts for less than the distance from the centre.
    expect(readPads([pad(0.1, -0.1)])).toEqual(CENTRED);
  });

  it('starts from zero at the edge of the dead zone', () => {
    const { turn } = readPads([pad(0.16, 0)]);
    expect(turn).toBeGreaterThan(0);
    expect(turn).toBeLessThan(0.001);
  });

  it('is gentler than linear halfway', () => {
    expect(readPads([pad(0.575, 0)]).turn).toBeCloseTo(0.25);
  });

  it('reaches full deflection in every direction', () => {
    expect(readPads([pad(1, 0)])).toEqual({ turn: 1, climb: 0 });
    expect(readPads([pad(-1, 0)])).toEqual({ turn: -1, climb: 0 });
    expect(readPads([pad(0, -1)])).toEqual({ turn: 0, climb: 1 });
    expect(readPads([pad(0, 1)])).toEqual({ turn: 0, climb: -1 });
  });

  it('never exceeds full deflection in the corners', () => {
    const { turn, climb } = readPads([pad(1, -1)]);
    expect(Math.hypot(turn, climb)).toBeCloseTo(1);
    expect(turn).toBeCloseTo(climb);
  });

  it('skips empty slots, disconnected pads and missing axes', () => {
    expect(readPads([])).toEqual(CENTRED);
    expect(readPads([null, pad(1, 0, false), { connected: true, axes: [] }])).toEqual(CENTRED);
    expect(readPads([null, pad(1, 0, false), pad(-1, 0)]).turn).toBe(-1);
  });

  it('uses the most deflected pad whatever the order', () => {
    expect(readPads([pad(0.1, 0), pad(-1, 0)]).turn).toBe(-1);
    expect(readPads([pad(-1, 0), pad(0.1, 0)]).turn).toBe(-1);
  });
});

describe('createGamepad', () => {
  it('notices pads that are plugged in and unplugged during play', () => {
    const navigator = { getGamepads: (): (Pad | null)[] => [] };
    const read = createGamepad({ navigator } as unknown as Window);
    expect(read()).toEqual(CENTRED);
    navigator.getGamepads = () => [pad(1, 0)];
    expect(read().turn).toBe(1);
    navigator.getGamepads = () => [null];
    expect(read()).toEqual(CENTRED);
  });
});
