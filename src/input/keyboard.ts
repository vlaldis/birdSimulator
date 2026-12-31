import type { FlightIntent } from '../sim/flight';

export function createKeyboard(target: Window): () => FlightIntent {
  const held = new Set<string>();
  target.addEventListener('keydown', (event) => held.add(event.code));
  target.addEventListener('keyup', (event) => held.delete(event.code));
  target.addEventListener('blur', () => held.clear());

  const axis = (positive: string, negative: string) => Number(held.has(positive)) - Number(held.has(negative));
  return () => ({ turn: axis('KeyD', 'KeyA'), climb: axis('KeyW', 'KeyS') });
}
