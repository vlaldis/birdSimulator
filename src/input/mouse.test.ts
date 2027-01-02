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
function setUp(grant = true, isActive?: () => boolean) {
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
  const mouse = createMouse(target as unknown as Window, surface as unknown as HTMLElement, isActive);
  return {
    mouse,
    surface,
    click: (button = 0, detail = 1) => surface.dispatchEvent(Object.assign(new Event('click'), { button, detail })),
    announceLock: () => document.dispatchEvent(new Event('pointerlockchange')),
    move: (movementX: number, movementY: number, buttons = 0) =>
      target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX, movementY, buttons })),
    press: (button = 2) => surface.dispatchEvent(Object.assign(new Event('mousedown'), { button })),
    release: (button = 2) => target.dispatchEvent(Object.assign(new Event('mouseup'), { button })),
    setLock,
    losePointer: () => setLock(null),
    openMenu: () => {
      const event = new Event('contextmenu', { cancelable: true });
      target.dispatchEvent(event);
      return event;
    },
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

  it('cannot be captured while it is not active, also when the capture was asked for before', () => {
    let active = false;
    const { mouse, surface, click, setLock } = setUp(true, () => active);
    click();
    expect(surface.requestPointerLock).not.toHaveBeenCalled();
    setLock(surface);
    expect(mouse.captured).toBe(false);
    active = true;
    click();
    expect(mouse.captured).toBe(true);
    mouse.release();
    expect(mouse.captured).toBe(false);
  });

  it('ignores the rest of a double click that closed a menu, and nothing later', () => {
    const now = vi.spyOn(performance, 'now');
    const { mouse, surface, click } = setUp();
    const at = (time: number) => now.mockReturnValue(time);
    at(-10_000);
    mouse.ignoreDoubleClick();
    // Slower than most, but still of the same series.
    click(0, 2);
    expect(mouse.captured).toBe(false);
    at(1e9);
    mouse.ignoreDoubleClick();
    click();
    expect(surface.requestPointerLock).not.toHaveBeenCalled();
    at(-10_000);
    mouse.ignoreDoubleClick();
    click();
    expect(mouse.captured).toBe(true);
    now.mockRestore();
  });

  it('takes a quick second click when a browser refused the first', async () => {
    const { mouse, surface, click } = setUp(false);
    click(0, 1);
    click(0, 2);
    expect(surface.requestPointerLock).toHaveBeenCalledTimes(2);
    await new Promise((resolve) => setTimeout(resolve));
    expect(mouse.captured).toBe(false);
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

describe('attacking with the left button', () => {
  it('attacks once per press, but not with the click that captures the mouse', () => {
    const { mouse, click, press, release } = setUp();
    press(0);
    release(0);
    click();
    expect(mouse.captured).toBe(true);
    expect(mouse.readAttack()).toBe(false);
    press(0);
    // At once, not only when the button is released.
    expect(mouse.readAttack()).toBe(true);
    expect(mouse.readAttack()).toBe(false);
    release(0);
    click();
    expect(mouse.readAttack()).toBe(false);
  });

  it('does not attack with another button, nor while the mouse is free', () => {
    const { mouse, click, press } = setUp();
    press(0);
    expect(mouse.readAttack()).toBe(false);
    click();
    press(1);
    press(2);
    expect(mouse.readAttack()).toBe(false);
  });

  it('works while looking around, which goes on', () => {
    const { mouse, click, press, release, move } = setUp();
    click();
    press(2);
    press(0);
    move(100, 0, 3);
    expect(mouse.readAttack()).toBe(true);
    release(0);
    click();
    move(100, 0, 2);
    expect(mouse.readLook()).toMatchObject({ yaw: expect.closeTo(1.2), active: true });
    // A press is not lost when looking around begins right after it.
    release(2);
    press(0);
    press(2);
    expect(mouse.readAttack()).toBe(true);
  });

  it.each(['escape', 'blur', 'losePointer'] as const)('forgets a press before %s', (event) => {
    const game = setUp();
    game.click();
    game.press(0);
    game[event]();
    expect(game.mouse.readAttack()).toBe(false);
  });
});

describe('looking around with the right button', () => {
  const STILL = { yaw: 0, pitch: 0, active: false };
  const HELD = 2;

  it.each([true, false])('turns the view instead of steering, pointer captured: %s', (captured) => {
    const { mouse, click, press, move } = setUp();
    if (captured) click();
    press();
    move(100, -50, HELD);
    move(100, 0, HELD);
    const look = mouse.readLook();
    expect(look.yaw).toBeCloseTo(1.2);
    expect(look.pitch).toBeCloseTo(0.3);
    expect(look.active).toBe(true);
    expect(mouse.read(0.1)).toEqual(CENTRED);
    expect(mouse.captured).toBe(captured);
  });

  it('reports each movement once, and stays active while the button is held still', () => {
    const { mouse, press, move } = setUp();
    press();
    move(100, 0, HELD);
    mouse.readLook();
    expect(mouse.readLook()).toEqual({ yaw: 0, pitch: 0, active: true });
  });

  it('keeps a quick drag that ends before the next read', () => {
    const { mouse, press, move, release } = setUp();
    press();
    move(100, 0, HELD);
    release();
    expect(mouse.readLook()).toMatchObject({ active: true });
    expect(mouse.readLook()).toEqual(STILL);
  });

  it('straightens the bird when a drag starts and steers again after it', () => {
    const { mouse, click, press, move, release } = setUp();
    click();
    move(100, 0);
    press();
    expect(mouse.read(0.1)).toEqual(CENTRED);
    move(100, 0, HELD);
    release();
    mouse.readLook();
    move(100, 0);
    expect(mouse.read(0.1).turn).toBeCloseTo(0.45);
    expect(mouse.readLook()).toEqual(STILL);
  });

  it.each(['release', 'escape', 'blur', 'losePointer'] as const)('ends on %s until the next press', (event) => {
    const game = setUp();
    game.click();
    game.press();
    game[event]();
    game.move(100, 0, HELD);
    expect(game.mouse.readLook()).toEqual(STILL);
    game.press();
    game.move(100, 0, HELD);
    expect(game.mouse.readLook().yaw).toBeCloseTo(0.6);
  });

  it('goes on when the news of the capture arrives after the drag has started', () => {
    const { mouse, click, press, move, announceLock } = setUp();
    click();
    press();
    announceLock();
    move(100, 0, HELD);
    expect(mouse.readLook().yaw).toBeCloseTo(0.6);
  });

  it('ends when the button was released outside the window', () => {
    const { mouse, press, move } = setUp();
    press();
    move(100, 0);
    move(100, 0, HELD);
    expect(mouse.readLook()).toEqual(STILL);
  });

  it('is not started or ended by other buttons', () => {
    const { mouse, press, move, release } = setUp();
    press(0);
    move(100, 0, HELD);
    expect(mouse.readLook()).toEqual(STILL);
    press();
    release(0);
    expect(mouse.readLook().active).toBe(true);
  });

  it('does not capture the pointer, not even with a left click during the drag', () => {
    const { mouse, surface, click, press, release } = setUp();
    press();
    click();
    expect(surface.requestPointerLock).not.toHaveBeenCalled();
    release();
    click(2);
    expect(surface.requestPointerLock).not.toHaveBeenCalled();
    click();
    expect(mouse.captured).toBe(true);
  });

  it('never opens the context menu', () => {
    const { openMenu, press } = setUp();
    expect(openMenu().defaultPrevented).toBe(true);
    press();
    expect(openMenu().defaultPrevented).toBe(true);
  });
});

describe('a browser without pointer lock', () => {
  it('ignores a click, Escape and blur', () => {
    const surface = new EventTarget();
    const document = new EventTarget();
    // An event target only reports what a listener throws, so call the listeners directly.
    const listeners: Record<string, (event: object) => void> = {};
    const listen = (type: string, listener: unknown) => (listeners[type] = listener as (event: object) => void);
    surface.addEventListener = listen;
    const target = { document, addEventListener: listen };
    const mouse = createMouse(target as unknown as Window, surface as unknown as HTMLElement);
    expect(() => {
      listeners['click']!({ button: 0 });
      listeners['keydown']!({ code: 'Escape' });
      listeners['blur']!({});
    }).not.toThrow();
    expect(mouse.captured).toBe(false);
  });
});
