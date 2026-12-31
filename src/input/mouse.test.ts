import { describe, expect, it, vi } from 'vitest';
import { centreStick, createMouse, pushStick } from './mouse';

const CENTRED = { turn: 0, climb: 0 };

describe('pushStick', () => {
  it('turns right when moved right and climbs when moved up', () => {
    const stick = pushStick(CENTRED, 100, -50);
    expect(stick.turn).toBeCloseTo(0.45);
    expect(stick.climb).toBeCloseTo(0.225);
  });

  it('stops at full deflection and responds at once in the other direction', () => {
    const full = pushStick(CENTRED, 5000, -5000);
    expect(full).toEqual({ turn: 1, climb: 1 });
    expect(pushStick(CENTRED, -5000, 5000)).toEqual({ turn: -1, climb: -1 });
    expect(pushStick(full, -100, 0).turn).toBeCloseTo(0.55);
  });
});

describe('centreStick', () => {
  it('returns to the centre, climbing more slowly than turning', () => {
    const later = centreStick({ turn: 1, climb: -1 }, 0.35);
    expect(later.turn).toBeCloseTo(Math.exp(-1));
    expect(later.climb).toBeLessThan(-0.6);
    const rested = centreStick({ turn: 1, climb: -1 }, 5);
    expect(rested.turn).toBeCloseTo(0);
    expect(rested.climb).toBeCloseTo(0, 2);
  });

  it('decays equally with shorter steps', () => {
    const halves = centreStick(centreStick({ turn: 1, climb: 1 }, 0.05), 0.05);
    const whole = centreStick({ turn: 1, climb: 1 }, 0.1);
    expect(halves.turn).toBeCloseTo(whole.turn);
    expect(halves.climb).toBeCloseTo(whole.climb);
  });
});

/** Just enough of a browser: an exit is granted at once, a request when `grant` allows it. */
function setUp(grant = true) {
  const surface = Object.assign(new EventTarget(), {
    requestPointerLock: vi.fn(async () => {
      if (!grant) throw new Error('refused');
      setLock(surface);
    }),
  });
  const document = Object.assign(new EventTarget(), {
    pointerLockElement: null as EventTarget | null,
    exitPointerLock: vi.fn(() => setLock(null)),
  });
  const setLock = (element: EventTarget | null) => {
    if (document.pointerLockElement === element) return;
    document.pointerLockElement = element;
    document.dispatchEvent(new Event('pointerlockchange'));
  };
  const target = Object.assign(new EventTarget(), { document });
  const mouse = createMouse(target as unknown as Window, surface as unknown as HTMLElement);
  return {
    mouse,
    surface,
    click: () => surface.dispatchEvent(new Event('click')),
    move: (movementX: number, movementY: number) =>
      target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX, movementY })),
    escape: () => target.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Escape' })),
    blur: () => target.dispatchEvent(new Event('blur')),
  };
}

describe('createMouse', () => {
  it('does not steer before a click', () => {
    const { mouse, move } = setUp();
    move(100, -100);
    expect(mouse.captured).toBe(false);
    expect(mouse.read(0.1)).toEqual(CENTRED);
  });

  it('steers after a click and centres itself while read', () => {
    const { mouse, click, move } = setUp();
    click();
    expect(mouse.captured).toBe(true);
    move(100, -100);
    const first = mouse.read(0.1);
    expect(first.turn).toBeCloseTo(0.45);
    expect(first.climb).toBeCloseTo(0.45);
    expect(mouse.read(0.1).turn).toBeLessThan(first.turn);
  });

  it.each(['escape', 'blur'] as const)('stops steering on %s and can be captured again', (event) => {
    const game = setUp();
    game.click();
    game.move(100, 0);
    game[event]();
    expect(game.mouse.captured).toBe(false);
    game.move(100, 0);
    expect(game.mouse.read(0.1)).toEqual(CENTRED);
    game.click();
    expect(game.mouse.captured).toBe(true);
  });

  it('asks only once while captured', () => {
    const { surface, click } = setUp();
    click();
    click();
    expect(surface.requestPointerLock).toHaveBeenCalledTimes(1);
  });

  it('survives a refused capture', async () => {
    const { mouse, click, move } = setUp(false);
    click();
    // An unhandled rejection would fail the test run.
    await new Promise((resolve) => setTimeout(resolve));
    move(100, 0);
    expect(mouse.captured).toBe(false);
    expect(mouse.read(0.1)).toEqual(CENTRED);
  });
});
