import { describe, expect, it } from 'vitest';
import { combineIntents, createPlayerInput } from './player-input';

describe('combineIntents', () => {
  it('adds devices together', () => {
    const { turn, climb } = combineIntents({ turn: 0.25, climb: 0 }, { turn: 0.5, climb: -0.5 });
    expect(turn).toBeCloseTo(0.75);
    expect(climb).toBeCloseTo(-0.5);
  });

  it('cancels opposite inputs', () => {
    expect(combineIntents({ turn: 1, climb: -1 }, { turn: -1, climb: 1 })).toEqual({ turn: 0, climb: 0 });
  });

  it('never exceeds full deflection', () => {
    const full = { turn: 1, climb: -1 };
    expect(combineIntents(full, full, full)).toEqual(full);
  });

  it('limits the sum, not the single steps towards it', () => {
    expect(combineIntents({ turn: 1, climb: 0 }, { turn: 1, climb: 0 }, { turn: -1, climb: 0 }).turn).toBe(1);
  });
});

describe('createPlayerInput', () => {
  const STEP = 1 / 60;

  /** A captured mouse and one gamepad. */
  function setUp() {
    const surface = new EventTarget();
    const document = Object.assign(new EventTarget(), { pointerLockElement: surface, exitPointerLock: () => {} });
    const pad = { connected: true, axes: [0, 0], buttons: [{ pressed: false }] };
    const target = Object.assign(new EventTarget(), { document, navigator: { getGamepads: () => [pad] } });
    const send = (type: string, values: object = {}) => target.dispatchEvent(Object.assign(new Event(type), values));
    const input = createPlayerInput(target as unknown as Window, surface as unknown as HTMLElement);
    return { input, pad, send };
  }

  it('reads the keyboard, gamepad and captured mouse at the same time', () => {
    const { input, pad, send } = setUp();
    pad.axes = [0, -1];
    send('keydown', { code: 'KeyA' });
    send('mousemove', { movementX: 100, movementY: 0 });
    const { turn, climb } = input.read(STEP);
    expect(turn).toBeCloseTo(-0.55);
    expect(climb).toBe(1);
    expect(input.mouseCaptured).toBe(true);
  });

  it('takes off once per press of Space, however long it is held', () => {
    const { input, send } = setUp();
    expect(input.read(STEP).takeOff).toBe(false);
    send('keydown', { code: 'Space' });
    expect(input.read(STEP).takeOff).toBe(true);
    send('keydown', { code: 'Space', repeat: true });
    expect(input.read(STEP).takeOff).toBe(false);
    send('keyup', { code: 'Space' });
    send('keydown', { code: 'Space' });
    expect(input.read(STEP).takeOff).toBe(true);
  });

  it('notices a tap between two reads, but not one before losing focus', () => {
    const { input, send } = setUp();
    send('keydown', { code: 'Space' });
    send('keyup', { code: 'Space' });
    expect(input.read(STEP).takeOff).toBe(true);
    send('keydown', { code: 'Space' });
    send('blur');
    expect(input.read(STEP).takeOff).toBe(false);
  });

  it('takes off with the gamepad too', () => {
    const { input, pad } = setUp();
    pad.buttons = [{ pressed: true }];
    expect(input.read(STEP).takeOff).toBe(true);
    expect(input.read(STEP).takeOff).toBe(false);
  });
});
