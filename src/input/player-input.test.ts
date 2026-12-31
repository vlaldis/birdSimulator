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
  it('reads the keyboard, gamepad and captured mouse at the same time', () => {
    const surface = new EventTarget();
    const document = Object.assign(new EventTarget(), { pointerLockElement: surface });
    const navigator = { getGamepads: () => [{ connected: true, axes: [0, -1] }] };
    const target = Object.assign(new EventTarget(), { document, navigator });
    const input = createPlayerInput(target as unknown as Window, surface as unknown as HTMLElement);

    target.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyA' }));
    target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 100, movementY: 0 }));
    const { turn, climb } = input.read(1 / 60);
    expect(turn).toBeCloseTo(-0.55);
    expect(climb).toBe(1);
    expect(input.mouseCaptured).toBe(true);
  });
});
