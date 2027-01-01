import { describe, expect, it, vi } from 'vitest';
import { onMissingDevice } from './devices';

function setUp({ mouse = false, pads = [] as unknown[] | undefined } = {}) {
  const query = Object.assign(new EventTarget(), { matches: mouse });
  const target = Object.assign(new EventTarget(), {
    matchMedia: () => query,
    navigator: { getGamepads: pads && (() => pads) },
  });
  const found = vi.fn();
  const missing = vi.fn(() => found);
  onMissingDevice(target as unknown as Window, missing);
  return { target, query, found, missing };
}

describe('onMissingDevice', () => {
  it('says nothing with a mouse or a gamepad', () => {
    expect(setUp({ mouse: true }).missing).not.toHaveBeenCalled();
    expect(setUp({ pads: [null, { connected: true }] }).missing).not.toHaveBeenCalled();
  });

  it('reports a device without them, also when the browser offers no gamepads at all', () => {
    for (const pads of [[], [null, { connected: false }], undefined]) {
      const { missing, found } = setUp({ pads });
      expect(missing).toHaveBeenCalledTimes(1);
      expect(found).not.toHaveBeenCalled();
    }
  });

  it.each(['gamepadconnected', 'keydown'])('takes it back on %s', (type) => {
    const { target, found } = setUp();
    target.dispatchEvent(new Event(type));
    expect(found).toHaveBeenCalledTimes(1);
  });

  it('takes it back when a mouse is plugged in', () => {
    const { query, found } = setUp();
    query.dispatchEvent(new Event('change'));
    expect(found).toHaveBeenCalledTimes(1);
  });
});
