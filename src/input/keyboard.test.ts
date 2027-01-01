import { describe, expect, it } from 'vitest';
import { createKeyboard } from './keyboard';

const STILL = { turn: 0, climb: 0, takeOff: false, drop: false };

function setUp() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const target = { addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] = listener) };
  const read = createKeyboard(target as unknown as Window);
  /** Returns whether the game kept the key from the browser. */
  const send = (type: string, code: string, init: object = {}) => {
    let prevented = false;
    listeners[type]!({ target, code, preventDefault: () => (prevented = true), ...init });
    return prevented;
  };
  return {
    read,
    down: (code: string, init?: object) => send('keydown', code, init),
    up: (code: string, init?: object) => send('keyup', code, init),
  };
}

/** The focus is on an element that matches this selector. */
const focusOn = (own: string) => ({ target: { closest: (selector: string) => selector.split(', ').includes(own) || null } });

describe('createKeyboard', () => {
  it('steers while a key is held, and counts a tap between two steps', () => {
    const { read, down, up } = setUp();
    down('KeyD');
    down('KeyW');
    expect(read()).toMatchObject({ turn: 1, climb: 1 });
    up('KeyD');
    up('KeyW');
    down('Space');
    up('Space');
    expect(read()).toMatchObject({ turn: 0, climb: 0, takeOff: true });
    expect(read()).toMatchObject(STILL);
  });

  it.each(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyF', 'Space'])('keeps %s from the browser, also when repeated', (code) => {
    const { down } = setUp();
    expect(down(code)).toBe(true);
    expect(down(code, { repeat: true })).toBe(true);
    expect(down(code, { shiftKey: true })).toBe(true);
  });

  it.each(['Tab', 'F5', 'F12', 'Escape', 'Enter', 'KeyR', 'Slash'])('leaves %s to the browser', (code) => {
    expect(setUp().down(code)).toBe(false);
  });

  it.each(['ctrlKey', 'altKey', 'metaKey'])('leaves a key pressed with %s to the browser', (modifier) => {
    const { read, down, up } = setUp();
    for (const code of ['KeyW', 'KeyD', 'KeyE', 'KeyF', 'Space']) {
      expect(down(code, { [modifier]: true })).toBe(false);
    }
    expect(read()).toMatchObject(STILL);
    // The modifier goes up first.
    up('KeyW');
    expect(read()).toMatchObject(STILL);
  });

  it('goes on steering with a held key while Ctrl is pressed, and ends with its release', () => {
    const { read, down, up } = setUp();
    down('KeyW');
    down('ControlLeft', { ctrlKey: true });
    expect(read().climb).toBe(1);
    up('KeyW', { ctrlKey: true });
    expect(read()).toMatchObject(STILL);
  });

  it('lets go of everything when Cmd is pressed, because macOS hides the release', () => {
    const { read, down } = setUp();
    down('KeyW');
    down('MetaLeft', { metaKey: true });
    expect(read()).toMatchObject(STILL);
  });

  it.each(['input', 'textarea', 'select', '[contenteditable]'])('leaves typing to %s', (field) => {
    const { read, down } = setUp();
    for (const code of ['KeyW', 'KeyE', 'Space']) expect(down(code, focusOn(field))).toBe(false);
    expect(read()).toMatchObject(STILL);
  });

  it('lets Space press a focused button, and steers with the other keys', () => {
    const { read, down } = setUp();
    expect(down('Space', focusOn('button'))).toBe(false);
    expect(down('KeyW', focusOn('button'))).toBe(true);
    expect(read()).toMatchObject({ takeOff: false, climb: 1 });
    expect(down('Space', focusOn('canvas'))).toBe(true);
    expect(read().takeOff).toBe(true);
  });
});
