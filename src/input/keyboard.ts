import type { PlayerIntent } from '../sim/flight';

const TAKE_OFF = 'Space';

export function createKeyboard(target: Window): () => PlayerIntent {
  const held = new Set<string>();
  /** Remembered until the next read, so that a tap between two steps still counts. */
  let takeOffPressed = false;
  target.addEventListener('keydown', (event) => {
    held.add(event.code);
    if (event.code === TAKE_OFF && !event.repeat) takeOffPressed = true;
  });
  target.addEventListener('keyup', (event) => held.delete(event.code));
  target.addEventListener('blur', () => {
    held.clear();
    takeOffPressed = false;
  });

  const axis = (positive: string, negative: string) => Number(held.has(positive)) - Number(held.has(negative));
  return () => {
    const takeOff = takeOffPressed;
    takeOffPressed = false;
    return { turn: axis('KeyD', 'KeyA'), climb: axis('KeyW', 'KeyS'), takeOff };
  };
}
