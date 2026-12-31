import { describe, expect, it } from 'vitest';
import { blendBird, MAX_TURN_RATE, START, stepFlight, type BirdState, type FlightIntent } from './flight';

const STEP = 1 / 60;
const start: BirdState = { ...START, x: 0, y: 20, z: 0 };
const high: BirdState = { ...start, y: 100 };

const LEVEL: FlightIntent = { turn: 0, climb: 0 };
const RIGHT: FlightIntent = { turn: 1, climb: 0 };
const CLIMB: FlightIntent = { turn: 0, climb: 1 };
const DIVE: FlightIntent = { turn: 0, climb: -1 };

/** Every state after each step, so that a test can check the whole flight. */
function fly(from: BirdState, intent: FlightIntent, seconds: number, dt = STEP): BirdState[] {
  const states: BirdState[] = [];
  let bird = from;
  for (let i = 0; i < Math.round(seconds / dt); i++) states.push((bird = stepFlight(bird, intent, dt)));
  return states;
}
const flyTo = (...args: Parameters<typeof fly>) => fly(...args).at(-1)!;

describe('stepFlight', () => {
  it('flies forward without input', () => {
    const bird = stepFlight(start, LEVEL, 1);
    expect(bird.z).toBeLessThan(0);
    expect(bird.x).toBeCloseTo(0);
    expect(bird.y).toBe(20);
  });

  it('cruises level at 14 m/s without input', () => {
    const bird = flyTo(start, LEVEL, 10);
    expect(bird.z).toBeCloseTo(-140);
    expect(bird.y).toBe(20);
    expect(bird.speed).toBeCloseTo(14);
  });

  it('turns right towards +X and left towards -X', () => {
    expect(stepFlight(start, RIGHT, 0.5).x).toBeGreaterThan(0);
    expect(stepFlight(start, { turn: -1, climb: 0 }, 0.5).x).toBeLessThan(0);
  });

  it('eases into a turn within a few tenths of a second', () => {
    expect(stepFlight(start, RIGHT, STEP).turnRate).toBeLessThan(0.2 * MAX_TURN_RATE);
    expect(flyTo(start, RIGHT, 0.5).turnRate).toBeGreaterThan(0.9 * MAX_TURN_RATE);
    expect(flyTo(start, RIGHT, 5).turnRate).toBeLessThanOrEqual(MAX_TURN_RATE);
  });

  it('straightens and levels out after release', () => {
    const steered = flyTo(high, { turn: 1, climb: 1 }, 1);
    expect(steered.pitch).toBeGreaterThan(0.5);
    const released = flyTo(steered, LEVEL, 2);
    expect(released.turnRate).toBeCloseTo(0, 3);
    expect(released.pitch).toBeCloseTo(0, 3);
  });

  it('keeps yaw unwrapped over several turns', () => {
    expect(flyTo(start, RIGHT, 10).yaw).toBeGreaterThan(4 * Math.PI);
  });

  it('gains speed in a dive and loses it in a climb', () => {
    expect(flyTo(high, DIVE, 2).speed).toBeGreaterThan(18);
    expect(flyTo(high, CLIMB, 2).speed).toBeLessThan(12);
  });

  it('stays between 10 and 22 m/s', () => {
    const speeds = [
      ...fly({ ...start, y: 149 }, DIVE, 20),
      ...fly({ ...start, y: 1 }, CLIMB, 60),
    ].map((bird) => bird.speed);
    expect(Math.max(...speeds)).toBeLessThanOrEqual(22);
    expect(Math.max(...speeds)).toBeGreaterThan(21);
    expect(Math.min(...speeds)).toBeGreaterThanOrEqual(10);
    expect(Math.min(...speeds)).toBeLessThan(11);
  });

  it('returns gradually to the cruise speed from below the usual minimum', () => {
    const slow = { ...start, speed: 5 };
    expect(stepFlight(slow, LEVEL, STEP).speed).toBeLessThan(6);
    expect(flyTo(slow, LEVEL, 8).speed).toBeCloseTo(14, 1);
  });

  it('never sinks below the ground', () => {
    expect(stepFlight(start, DIVE, 100).y).toBeGreaterThan(0);
  });

  it('flares out above the ground', () => {
    const states = fly(high, DIVE, 20);
    const last = states.at(-1)!;
    // Reaching exactly 1 m would mean that the safety clamp stopped the bird, not the flare.
    expect(Math.min(...states.map((bird) => bird.y))).toBeGreaterThan(1);
    expect(last.y).toBeLessThan(1.1);
    expect(last.pitch).toBeCloseTo(0, 1);
  });

  it('levels out below the ceiling', () => {
    const states = fly(high, CLIMB, 60);
    const last = states.at(-1)!;
    expect(Math.max(...states.map((bird) => bird.y))).toBeLessThan(150);
    expect(last.y).toBeGreaterThan(149);
    expect(last.pitch).toBeCloseTo(0, 1);
  });

  it('can leave the ground and the ceiling', () => {
    expect(flyTo({ ...start, y: 1 }, CLIMB, 2).y).toBeGreaterThan(5);
    expect(flyTo({ ...start, y: 150 }, DIVE, 2).y).toBeLessThan(145);
  });

  it('limits out-of-range input', () => {
    expect(stepFlight(start, { turn: 0, climb: 9 }, 1)).toEqual(stepFlight(start, CLIMB, 1));
    expect(stepFlight(start, { turn: -9, climb: 0 }, 1)).toEqual(stepFlight(start, { turn: -1, climb: 0 }, 1));
  });

  it('flies nearly the same path with shorter steps', () => {
    const intent = { turn: 1, climb: 1 };
    const coarse = flyTo(start, intent, 1, 1 / 60);
    const fine = flyTo(start, intent, 1, 1 / 120);
    expect(Math.hypot(coarse.x - fine.x, coarse.y - fine.y, coarse.z - fine.z)).toBeLessThan(0.2);
    expect(Math.abs(coarse.yaw - fine.yaw)).toBeLessThan(0.02);
    expect(Math.abs(coarse.speed - fine.speed)).toBeLessThan(0.05);
  });

  it('does not change the state it is given', () => {
    const before = { ...start };
    stepFlight(start, { turn: 1, climb: 1 }, STEP);
    expect(start).toEqual(before);
  });
});

describe('blendBird', () => {
  const from: BirdState = { x: 0, y: 10, z: -4, yaw: 6, pitch: -0.5, speed: 10, turnRate: -2 };
  const to: BirdState = { x: 2, y: 20, z: -8, yaw: 7, pitch: 0.5, speed: 20, turnRate: 2 };

  it('returns the ends exactly', () => {
    expect(blendBird(from, to, 0, { ...START })).toEqual(from);
    expect(blendBird(from, to, 1, { ...START })).toEqual(to);
  });

  it('mixes every value halfway into the given object', () => {
    const out = { ...START };
    expect(blendBird(from, to, 0.5, out)).toBe(out);
    expect(out).toEqual({ x: 1, y: 15, z: -6, yaw: 6.5, pitch: 0, speed: 15, turnRate: 0 });
  });
});
