import { describe, expect, it } from 'vitest';
import { createGamepad, readLookPads, readPads, type Pad } from './gamepad';

const pad = (x: number, y: number, connected = true, pressed = false): Pad => ({
  connected,
  axes: [x, y, 0, 0],
  buttons: [{ pressed }, { pressed: false }],
});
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
    expect(readPads([null, pad(1, 0, false), { connected: true, axes: [], buttons: [] }])).toEqual(CENTRED);
    expect(readPads([null, pad(1, 0, false), pad(-1, 0)]).turn).toBe(-1);
  });

  it('uses the most deflected pad whatever the order', () => {
    expect(readPads([pad(0.1, 0), pad(-1, 0)]).turn).toBe(-1);
    expect(readPads([pad(-1, 0), pad(0.1, 0)]).turn).toBe(-1);
  });
});

describe('readLookPads', () => {
  const lookPad = (x: number, y: number, mapping = 'standard', connected = true): Pad => ({
    connected,
    axes: [0, 0, x, y],
    buttons: [],
    mapping,
  });
  const STILL = { yaw: 0, pitch: 0, active: false };

  it('turns the view right and up at 2.5 rad/s with full deflection', () => {
    expect(readLookPads([lookPad(1, 0)], 0.1)).toEqual({ yaw: 0.25, pitch: 0, active: true });
    expect(readLookPads([lookPad(-1, 0)], 0.1)).toEqual({ yaw: -0.25, pitch: 0, active: true });
    expect(readLookPads([lookPad(0, -1)], 0.1)).toEqual({ yaw: 0, pitch: 0.25, active: true });
    expect(readLookPads([lookPad(0, 1)], 0.1)).toEqual({ yaw: 0, pitch: -0.25, active: true });
  });

  it('has the same dead zone and response as the left stick', () => {
    expect(readLookPads([lookPad(0.15, 0)], 1)).toEqual(STILL);
    expect(readLookPads([lookPad(0.16, 0)], 1).active).toBe(true);
    expect(readLookPads([lookPad(0.575, 0)], 1).yaw).toBeCloseTo(2.5 * 0.25);
  });

  it('ignores pads with an unknown order of axes, disconnected pads and empty slots', () => {
    const others = [null, lookPad(-1, -1, ''), lookPad(1, 0, 'standard', false), pad(0, 0)];
    expect(readLookPads(others, 1)).toEqual(STILL);
    expect(readLookPads([...others, lookPad(1, 0)], 1).yaw).toBe(2.5);
  });

  it('is independent of the left stick, also when they are on different pads', () => {
    const steering: Pad = { connected: true, axes: [1, 0, 0, 0], buttons: [], mapping: 'standard' };
    const looking = lookPad(-0.9, 0);
    for (const pads of [[steering, looking], [looking, steering]]) {
      expect(readPads(pads)).toEqual({ turn: 1, climb: 0 });
      expect(readLookPads(pads, 1).yaw).toBeLessThan(-1);
    }
  });
});

describe('createGamepad', () => {
  const RESTING = { ...CENTRED, takeOff: false, drop: false, attack: false };
  const released = pad(0, 0);
  const holdingA = pad(0, 0, true, true);

  function setUp() {
    let pads: (Pad | null)[] = [];
    const read = createGamepad({ navigator: { getGamepads: () => pads } } as unknown as Window);
    return (...now: (Pad | null)[]) => {
      pads = now;
      return read();
    };
  }

  it('notices pads that are plugged in and unplugged during play', () => {
    const readWith = setUp();
    expect(readWith()).toEqual(RESTING);
    expect(readWith(pad(1, 0)).turn).toBe(1);
    expect(readWith(null)).toEqual(RESTING);
  });

  it('takes off once per press of A', () => {
    const readWith = setUp();
    const presses = [released, holdingA, holdingA, released, holdingA].map((now) => readWith(now).takeOff);
    expect(presses).toEqual([false, true, false, false, true]);
  });

  it('counts the press that reveals a pad, in any slot', () => {
    expect(setUp()(null, holdingA).takeOff).toBe(true);
  });

  it('forgets a held button when the pad is unplugged', () => {
    const readWith = setUp();
    readWith(holdingA);
    expect(readWith(null).takeOff).toBe(false);
    expect(readWith(holdingA).takeOff).toBe(true);
  });

  /** A pad with these buttons held. */
  const holding = (mapping: string, ...held: number[]): Pad => ({
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i) })),
    mapping,
  });

  it.each([
    ['X', 2],
    ['the right trigger', 7],
  ])('drops once per press of %s', (_, button) => {
    const readWith = setUp();
    const [free, held] = [holding('standard'), holding('standard', button)];
    const presses = [free, held, held, free, held].map((now) => readWith(now));
    expect(presses.map(({ drop }) => drop)).toEqual([false, true, false, false, true]);
    expect(presses.some(({ takeOff }) => takeOff)).toBe(false);
  });

  it('counts X and the trigger apart, also while the other is held', () => {
    const readWith = setUp();
    const held = [[2], [2, 7], [2, 7], [7], [2, 7], []];
    expect(held.map((buttons) => readWith(holding('standard', ...buttons)).drop)).toEqual([true, true, false, false, true, false]);
    expect(readWith(holding('standard', 2, 7)).drop).toBe(true);
  });

  it('takes the trigger only from a pad with the standard mapping', () => {
    const readWith = setUp();
    expect(readWith(holding('', 7)).drop).toBe(false);
    expect(readWith(holding('', 7), holding('standard', 7)).drop).toBe(true);
    expect(setUp()(holding('', 2)).drop).toBe(true);
  });

  it.each([
    ['B', 1],
    ['the right bumper', 5],
  ])('attacks once per press of %s, without anything else', (_, button) => {
    const readWith = setUp();
    const [free, held] = [holding('standard'), holding('standard', button)];
    const presses = [free, held, held, free, held].map((now) => readWith(now));
    expect(presses.map(({ attack }) => attack)).toEqual([false, true, false, false, true]);
    expect(presses.some(({ takeOff, drop }) => takeOff || drop)).toBe(false);
  });

  it('counts B and the bumper apart, also while the other is held', () => {
    const readWith = setUp();
    const held = [[1], [1, 5], [1, 5], [5], [1, 5]];
    expect(held.map((buttons) => readWith(holding('standard', ...buttons)).attack)).toEqual([true, true, false, false, true]);
  });

  it('takes the bumper only from a pad with the standard mapping, B from any that is connected', () => {
    expect(setUp()(holding('', 5)).attack).toBe(false);
    expect(setUp()(holding('', 1)).attack).toBe(true);
    expect(setUp()({ ...holding('standard', 1, 5), connected: false }).attack).toBe(false);
  });

  it('does not attack with any other button', () => {
    const others = [0, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    expect(setUp()(holding('standard', ...others)).attack).toBe(false);
  });

  it('does not drop with A or another button, nor from a disconnected pad', () => {
    const readWith = setUp();
    expect(readWith(holding('standard', 0, 1, 3, 4, 5, 6))).toMatchObject({ takeOff: true, drop: false });
    expect(readWith({ ...holding('standard', 2, 7), connected: false }).drop).toBe(false);
  });

  it('ignores A on a disconnected pad and other buttons', () => {
    const readWith = setUp();
    expect(readWith(pad(0, 0, false, true)).takeOff).toBe(false);
    expect(readWith({ ...released, buttons: [{ pressed: false }, { pressed: true }] }).takeOff).toBe(false);
  });
});
