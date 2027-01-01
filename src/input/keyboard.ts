import type { PlayerIntent } from '../sim/flight';

const TAKE_OFF = 'Space';
const DROP = 'KeyE';
const ATTACK = 'KeyF';

export function createKeyboard(target: Window): () => PlayerIntent {
  const held = new Set<string>();
  /** Keys pressed since the last read, so that a tap between two steps still counts. */
  const pressed = new Set<string>();
  target.addEventListener('keydown', (event) => {
    held.add(event.code);
    if (!event.repeat) pressed.add(event.code);
  });
  target.addEventListener('keyup', (event) => held.delete(event.code));
  target.addEventListener('blur', () => {
    held.clear();
    pressed.clear();
  });

  const axis = (positive: string, negative: string) => Number(held.has(positive)) - Number(held.has(negative));
  return () => {
    const intent = {
      turn: axis('KeyD', 'KeyA'),
      climb: axis('KeyW', 'KeyS'),
      takeOff: pressed.has(TAKE_OFF),
      drop: pressed.has(DROP),
      attack: pressed.has(ATTACK),
    };
    pressed.clear();
    return intent;
  };
}
