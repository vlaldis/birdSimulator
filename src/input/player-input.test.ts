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
    const pad = { connected: true, axes: [0, 0], buttons: [{ pressed: false }], mapping: 'standard' };
    const target = Object.assign(new EventTarget(), { document, navigator: { getGamepads: () => [pad] } });
    const send = (type: string, values: object = {}) => target.dispatchEvent(Object.assign(new Event(type), values));
    const input = createPlayerInput(target as unknown as Window, surface as unknown as HTMLElement);
    const pressMouse = (button: number) =>
      surface.dispatchEvent(Object.assign(new Event('mousedown'), { button }));
    return { input, pad, send, pressMouse, pressRight: () => pressMouse(2) };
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

  it('adds up looking with the mouse and the right stick, apart from steering', () => {
    const { input, pad, send, pressRight } = setUp();
    expect(input.readLook(0.1)).toEqual({ yaw: 0, pitch: 0, active: false });
    pad.axes = [-1, 0, 1, 0];
    pressRight();
    send('mousemove', { movementX: 50, movementY: 50, buttons: 2 });
    const look = input.readLook(0.1);
    expect(look.yaw).toBeCloseTo(0.25 + 0.3);
    expect(look.pitch).toBeCloseTo(-0.3);
    expect(look.active).toBe(true);
    expect(input.read(STEP)).toMatchObject({ turn: -1, climb: 0 });
  });

  it('keeps the view active while only one of the devices is used', () => {
    const { input, pad, pressRight } = setUp();
    pad.axes = [0, 0, 0, -1];
    expect(input.readLook(0.1).active).toBe(true);
    pad.axes = [0, 0, 0, 0];
    pressRight();
    expect(input.readLook(0.1).active).toBe(true);
  });

  it('ignores every device while it is not active, and what was held before', () => {
    const { input, pad, send, pressMouse } = setUp();
    send('keydown', { code: 'KeyW' });
    send('keydown', { code: 'KeyE' });
    send('mousemove', { movementX: 100, movementY: 0 });
    input.setActive(false);
    send('keydown', { code: 'KeyD' });
    send('keydown', { code: 'Space' });
    pressMouse(0);
    pressMouse(2);
    // The button that closes the menu is still held when the game goes on.
    pad.buttons = [{ pressed: true }, { pressed: true }];
    input.setActive(true);
    expect(input.read(STEP)).toEqual({ turn: 0, climb: 0, takeOff: false, drop: false, attack: false });
    expect(input.readLook(STEP).active).toBe(false);

    pad.buttons = [{ pressed: false }, { pressed: false }];
    input.read(STEP);
    pad.buttons = [{ pressed: true }, { pressed: false }];
    send('keydown', { code: 'KeyW' });
    expect(input.read(STEP)).toMatchObject({ climb: 1, takeOff: true });
  });

  it('does not count a key held since the menu until it is pressed again', () => {
    const { input, send } = setUp();
    input.setActive(false);
    send('keydown', { code: 'KeyD' });
    input.setActive(true);
    const repeat = () => send('keydown', { code: 'KeyD', repeat: true });
    repeat();
    expect(input.read(STEP).turn).toBe(0);
    // Another key does not change that.
    send('keydown', { code: 'KeyW' });
    repeat();
    expect(input.read(STEP)).toMatchObject({ turn: 0, climb: 1 });
    send('keyup', { code: 'KeyD' });
    send('keydown', { code: 'KeyD' });
    expect(input.read(STEP).turn).toBe(1);
  });

  it('does not count a key held since the menu though the window lost the focus meanwhile', () => {
    const { input, send } = setUp();
    input.setActive(false);
    send('keydown', { code: 'KeyD' });
    send('blur');
    input.setActive(true);
    send('keydown', { code: 'KeyD', repeat: true });
    expect(input.read(STEP).turn).toBe(0);
  });

  it('goes on with a held key when the window gets the focus back, also after a menu', () => {
    const { input, send } = setUp();
    input.setActive(false);
    input.setActive(true);
    send('keydown', { code: 'KeyD' });
    send('blur');
    expect(input.read(STEP).turn).toBe(0);
    send('keydown', { code: 'KeyD', repeat: true });
    expect(input.read(STEP).turn).toBe(1);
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

  it('drops once per press of E or X, without taking off', () => {
    const { input, pad, send } = setUp();
    const devices = [
      () => send('keydown', { code: 'KeyE' }),
      () => (pad.buttons = [{ pressed: false }, { pressed: false }, { pressed: true }]),
    ];
    for (const press of devices) {
      expect(input.read(STEP).drop).toBe(false);
      press();
      expect(input.read(STEP)).toMatchObject({ drop: true, takeOff: false });
    }
    send('keydown', { code: 'KeyE', repeat: true });
    expect(input.read(STEP).drop).toBe(false);
  });

  it('drops only once when several devices press at the same time', () => {
    const { input, pad, send } = setUp();
    send('keydown', { code: 'KeyE' });
    pad.buttons = [{ pressed: false }, { pressed: false }, { pressed: true }];
    expect(input.read(STEP).drop).toBe(true);
    expect(input.read(STEP).drop).toBe(false);
  });

  it('does not drop with any mouse button', () => {
    const { input, pressMouse } = setUp();
    for (const button of [0, 1, 2]) pressMouse(button);
    expect(input.read(STEP)).toMatchObject({ drop: false, takeOff: false });
  });

  it('attacks once per press of F, B or the left button of the captured mouse, without dropping', () => {
    const { input, pad, send, pressMouse } = setUp();
    const devices = [
      () => send('keydown', { code: 'KeyF' }),
      () => (pad.buttons = [{ pressed: false }, { pressed: true }]),
      () => pressMouse(0),
    ];
    for (const press of devices) {
      expect(input.read(STEP).attack).toBe(false);
      press();
      expect(input.read(STEP)).toMatchObject({ attack: true, drop: false, takeOff: false });
    }
    send('keydown', { code: 'KeyF', repeat: true });
    expect(input.read(STEP).attack).toBe(false);
  });

  it('attacks only once when several devices press at the same time', () => {
    const { input, send, pressMouse } = setUp();
    send('keydown', { code: 'KeyF' });
    pressMouse(0);
    expect(input.read(STEP).attack).toBe(true);
    expect(input.read(STEP).attack).toBe(false);
  });

  it('takes off with the gamepad too', () => {
    const { input, pad } = setUp();
    pad.buttons = [{ pressed: true }];
    expect(input.read(STEP).takeOff).toBe(true);
    expect(input.read(STEP).takeOff).toBe(false);
  });
});
