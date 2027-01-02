import { describe, expect, it } from 'vitest';
import type { Pad } from './gamepad';
import { createMenuPad } from './menu';

const pad = ({ buttons = [] as number[], y = 0, mapping = 'standard', connected = true } = {}): Pad => ({
  connected,
  axes: [0, y],
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i) })),
  mapping,
});

function setUp(...start: (Pad | null)[]) {
  let pads = start;
  const read = createMenuPad({ navigator: { getGamepads: () => pads } } as unknown as Window);
  return (...now: (Pad | null)[]) => {
    pads = now;
    return read();
  };
}

describe('createMenuPad', () => {
  it.each([
    ['confirm', 0],
    ['back', 1],
    ['up', 12],
    ['down', 13],
  ])('reports %s once per press', (action, button) => {
    const readWith = setUp();
    const held = pad({ buttons: [button] });
    expect([pad(), held, held, pad(), held].map((now) => readWith(now))).toEqual([null, action, null, null, action]);
  });

  it('reports each push of the stick once, also when it trembles', () => {
    const readWith = setUp();
    const actions = [0, -0.5, -0.7, -0.5, -0.7, 0, 0.7, 1, -1].map((y) => readWith(pad({ y })));
    expect(actions).toEqual([null, null, 'up', null, null, null, 'down', null, 'up']);
  });

  it('ignores what is held when the menu opens', () => {
    const held = pad({ buttons: [0], y: 1 });
    const readWith = setUp(held);
    expect(readWith(held)).toBeNull();
    expect(readWith(pad())).toBeNull();
    expect(readWith(pad({ buttons: [0] }))).toBe('confirm');
  });

  it('counts the press that reveals a pad', () => {
    expect(setUp()(null, pad({ buttons: [0] }))).toBe('confirm');
  });

  it('takes the D-pad only from a pad with the standard mapping, and nothing from one that is gone', () => {
    expect(setUp()(pad({ buttons: [12], mapping: '' }))).toBeNull();
    expect(setUp()(pad({ buttons: [0], mapping: '' }))).toBe('confirm');
    expect(setUp()(pad({ buttons: [0], y: 1, connected: false }))).toBeNull();
  });
});
