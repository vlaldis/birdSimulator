import { describe, expect, it } from 'vitest';
import { START, type BirdState } from '../sim/flight';
import type { LookIntent } from '../sim/look';
import { createLookAround, type LookAngles } from './look-around';

const STILL: LookIntent = { yaw: 0, pitch: 0, active: false };
const HELD: LookIntent = { ...STILL, active: true };
const walking: BirdState = { ...START, mode: 'walking', speed: 0, turnRate: 0 };

const degrees = (radians: number) => (radians * 180) / Math.PI;
/** Smallest angle between two headings. */
const between = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** A player who looks around, and every angle shown on the way. */
function setUp(fps = 60) {
  const lookAround = createLookAround();
  const shown: LookAngles[] = [{ yaw: 0, pitch: 0 }];
  const frame = (look: LookIntent, bird: BirdState) => shown.push({ ...lookAround(look, bird, 1 / fps) });
  const last = () => shown.at(-1)!;
  return {
    shown,
    last,
    /** Turns the view at a steady speed in rad/s. */
    turn(seconds: number, yaw: number, pitch = 0, bird: BirdState = START) {
      for (let i = 0; i < Math.round(seconds * fps); i++) frame({ yaw: yaw / fps, pitch: pitch / fps, active: true }, bird);
      return last();
    },
    /** Moves the view at once, like a flick of the mouse. */
    flick(yaw: number, pitch = 0, bird: BirdState = START) {
      frame({ yaw, pitch, active: true }, bird);
      return last();
    },
    wait(seconds: number, bird: BirdState = START, look = STILL) {
      for (let i = 0; i < Math.round(seconds * fps); i++) frame(look, bird);
      return last();
    },
  };
}

describe('createLookAround', () => {
  it('stays at exactly zero without input', () => {
    const { shown, wait } = setUp();
    wait(5);
    expect(shown.every(({ yaw, pitch }) => yaw === 0 && pitch === 0)).toBe(true);
  });

  it('follows the input and reaches the front in about 1.3 s with a full stick', () => {
    const { turn, last } = setUp();
    turn(1.3, 2.5, 0);
    expect(Math.abs(last().yaw)).toBeGreaterThan(3);
    const left = setUp().turn(0.5, -2.5);
    expect(left.yaw).toBeLessThan(-1);
  });

  it('limits the pitch and leaves the limit at once', () => {
    const { turn, last } = setUp();
    expect(degrees(turn(2, 0, 2.5).pitch)).toBeCloseTo(10);
    expect(degrees(turn(3, 0, -2.5).pitch)).toBeCloseTo(-50);
    turn(0.2, 0, 2.5);
    expect(degrees(last().pitch)).toBeGreaterThan(-40);
  });

  it('turns without limit in one direction', () => {
    const { shown, turn } = setUp();
    turn(10, 2.5);
    let total = 0;
    for (let i = 1; i < shown.length; i++) total += between(shown[i]!.yaw, shown[i - 1]!.yaw);
    expect(total).toBeGreaterThan(3.8 * 2 * Math.PI);
    expect(Math.max(...shown.map(({ yaw }) => Math.abs(yaw)))).toBeLessThanOrEqual(Math.PI);
  });

  it('goes around the bird no faster than 4.5 rad/s after a flick', () => {
    for (const yaw of [3, -3, 20]) {
      const { shown, flick, wait } = setUp();
      flick(yaw);
      wait(1);
      for (let i = 1; i < shown.length; i++) {
        expect(between(shown[i]!.yaw, shown[i - 1]!.yaw)).toBeLessThanOrEqual(4.5 / 60 + 1e-9);
      }
      // Never the other way round.
      expect(Math.sign(shown[5]!.yaw)).toBe(Math.sign(yaw));
    }
  });

  it('looks the same at 30 and 144 frames per second', () => {
    const play = (fps: number) => {
      const { turn, wait } = setUp(fps);
      const turned = turn(1, 1.5, -0.5);
      return [turned, wait(1), wait(1)];
    };
    const slow = play(30);
    play(144).forEach((angles, i) => {
      expect(Math.abs(angles.yaw - slow[i]!.yaw)).toBeLessThan(0.05);
      expect(Math.abs(angles.pitch - slow[i]!.pitch)).toBeLessThan(0.05);
    });
  });

  it('starts back 1.5 s after the last input and ends at exactly zero', () => {
    const { turn, wait } = setUp();
    turn(1, 1, -0.5);
    const settled = wait(1.4);
    expect(settled.yaw).toBeCloseTo(1, 3);
    expect(wait(0.4).yaw).toBeLessThan(0.9);
    expect(wait(5)).toEqual({ yaw: 0, pitch: 0 });
  });

  it('keeps the view while the button is held still', () => {
    const { turn, wait } = setUp();
    turn(1, 1);
    expect(wait(10, START, HELD).yaw).toBeCloseTo(1, 3);
  });

  it.each(['flying', 'falling', 'takingOff'] as const)('returns while the bird is %s', (mode) => {
    const { turn, wait } = setUp();
    // Without speed too, as at the start of a fall.
    const bird: BirdState = { ...START, mode, speed: 0 };
    turn(1, 1, 0, bird);
    expect(wait(6, bird).yaw).toBe(0);
  });

  it('stays while the bird stands and returns once it has walked or turned for 1.5 s', () => {
    for (const moving of [{ speed: 1 }, { speed: -0.4 }, { turnRate: -2.5 }]) {
      const { turn, wait } = setUp();
      turn(1, 1, 0, walking);
      expect(wait(60, walking).yaw).toBeCloseTo(1, 3);
      expect(wait(1.4, { ...walking, ...moving }).yaw).toBeCloseTo(1, 3);
      expect(wait(0.5, { ...walking, ...moving }).yaw).toBeLessThan(0.9);
      // A return that has begun is not left halfway.
      expect(wait(5, walking).yaw).toBe(0);
    }
  });

  it('returns the short way after several turns and from just past the front', () => {
    for (const total of [3 * 2 * Math.PI + 0.5, Math.PI + 0.3, -Math.PI - 0.3]) {
      const { shown, turn, wait } = setUp();
      turn(Math.abs(total) / 2, 2 * Math.sign(total));
      wait(1.4);
      const from = shown.length;
      const remaining = between(shown.at(-1)!.yaw, 0);
      wait(5);
      let travelled = 0;
      for (let i = from; i < shown.length; i++) travelled += between(shown[i]!.yaw, shown[i - 1]!.yaw);
      expect(travelled).toBeCloseTo(remaining, 2);
      expect(shown.at(-1)).toEqual({ yaw: 0, pitch: 0 });
    }
  });

  it('continues from the visible angle when the player takes over a returning view', () => {
    const { turn, wait, last } = setUp();
    turn(1.2, 2.5);
    wait(1.5 + 0.3);
    const seen = last().yaw;
    expect(seen).toBeGreaterThan(0.5);
    expect(wait(0.5, START, HELD).yaw).toBeCloseTo(seen);
  });
});
